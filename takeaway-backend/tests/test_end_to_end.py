import csv
import io
import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from openpyxl import load_workbook
from PIL import Image

from app.core import now_local
from app.main import app


@unittest.skipUnless(os.getenv("APP_TEST_DISPOSABLE") == "1", "需要已导入模拟数据的独立测试库")
class BackendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.suffix = uuid4().hex[:8]
        cls.demo_password = "TakeawayDemo11!"
        cls.admin = cls.login("demo_admin", cls.demo_password)
        cls.wang = cls.login("demo_wang", cls.demo_password)

    @classmethod
    def tearDownClass(cls):
        cls.client.close()

    @classmethod
    def login(cls, username, password):
        response = cls.client.post("/api/auth/login", json={"username": username, "password": password})
        if response.status_code != 200:
            raise AssertionError(response.text)
        return {"Authorization": "Bearer " + response.json()["access_token"]}

    def check(self, method, endpoint, expected=200, actor=None, **kwargs):
        response = self.client.request(method, "/api" + endpoint, headers=actor, **kwargs)
        self.assertEqual(response.status_code, expected, f"{method} {endpoint} {response.text[:200]}")
        return response

    def make_student(self):
        username = "e2e_" + self.suffix
        body = {"username": username, "password": "Samplepass123", "nickname": "接口测试员"}
        self.check("POST", "/auth/register", 422, json={**body, "role": 1})
        result = self.check("POST", "/auth/register", 201, json=body).json()
        self.assertEqual(result["role"], 0)
        self.assertNotIn("campus", result)
        self.check("POST", "/auth/register", 409, json=body)
        return result["user_id"], username, self.login(username, body["password"])

    def photo(self, name="photo.png"):
        buffer = io.BytesIO()
        Image.new("RGB", (8, 8), "#556644").save(buffer, "PNG")
        return ("images", (name, buffer.getvalue(), "image/png"))

    def test_a_seed_reads_and_exports(self):
        self.check("GET", "/health")
        self.assertEqual(self.client.get("/openapi.json").status_code, 200)
        self.check("GET", "/foods", 401)
        self.check("POST", "/auth/login", 403,
                   json={"username": "demo_disabled", "password": self.demo_password})
        self.check("POST", "/auth/login", 401,
                   json={"username": "demo_wang", "password": "wrongpass"})
        result = self.check("GET", "/foods?q=汉堡&category_id=1&good_only=true&min_price=18&max_price=30",
                            actor=self.wang).json()
        self.assertEqual([row["food_id"] for row in result["items"]], [1, 3])
        for phrase, target in [("高性价比", 1), ("香辣鸡腿堡", 1), ("汉堡小铺", 3)]:
            result = self.check("GET", "/foods", actor=self.wang, params={"q": phrase, "sort": "reviews"}).json()
            self.assertIn(target, [r["food_id"] for r in result["items"]])
        self.assertEqual(self.check("GET", "/foods?q=%25", actor=self.wang).json()["total"], 0)
        self.check("GET", "/foods?min_price=22&max_price=10", 422, self.wang)
        unrated = self.check("GET", "/foods/10", actor=self.wang).json()
        self.assertIsNone(unrated["average_rating"])
        food = self.check("GET", "/foods/1", actor=self.wang).json()
        self.assertEqual(food["average_unit_price"], 17.7)
        self.assertEqual(food["review_count"], 3)
        ratings = self.check("GET", "/foods/1/reviews?sort=rating", actor=self.wang).json()["items"]
        self.assertEqual([r["rating"] for r in ratings], [10, 9, 8])
        self.assertEqual(ratings[-1]["author_name"], "匿名同学")
        self.assertNotIn("user_id", ratings[-1])
        self.assertNotEqual(ratings[0]["author_name"], "匿名同学")
        self.assertTrue(all("author_campus" not in review for review in ratings))
        response = self.check("GET", ratings[1]["images"][0]["url"].removeprefix("/api"), actor=self.wang)
        self.assertEqual(response.headers["content-type"], "image/png")

        self.assertEqual(self.check("GET", "/stats/top-foods", actor=self.wang).json()["items"][0]["food_id"], 1)
        months = self.check("GET", "/stats/monthly", actor=self.wang).json()["items"]
        self.assertEqual(len(months), 12)
        self.assertEqual(sum(m["order_count"] for m in months), 15)
        self.assertEqual(sum(m["review_count"] for m in months), 13)
        self.assertTrue(any(m["order_count"] == 0 for m in months))
        self.assertEqual(len(self.check("GET", "/stats/merchants", actor=self.wang).json()["items"]), 7)
        platforms = self.check("GET", "/stats/platforms", actor=self.wang).json()["items"]
        self.assertEqual(sum(p["positive_count"] for p in platforms), 7)
        self.assertIsNone(next(p["positive_rate"] for p in platforms if p["platform_id"] == 4))
        rates = self.check("GET", "/stats/ratings?food_id=1", actor=self.wang).json()["items"]
        self.assertEqual(len(rates), 10)
        self.assertEqual(sum(r["review_count"] for r in rates), 3)
        self.check("GET", "/stats/personal", actor=self.wang)
        self.check("GET", "/stats/ratings?start=2026-01-02&end=2026-01-01", 422, self.wang)
        blank = self.check("GET", "/stats/ratings?start=2090-01-01", actor=self.wang).json()["items"]
        self.assertEqual(sum(r["review_count"] for r in blank), 0)
        csv_response = self.check("GET", "/stats/ratings/export?food_id=1&format=csv", actor=self.wang)
        csv_rows = list(csv.DictReader(io.StringIO(csv_response.content.decode("utf-8-sig"))))
        self.assertEqual(sum(int(r["review_count"]) for r in csv_rows), 3)
        xlsx = self.check("GET", "/stats/personal/export?format=xlsx&start=2001-01-01", actor=self.wang)
        book = load_workbook(io.BytesIO(xlsx.content), read_only=True)
        try:
            sheet = list(book.active.values)
            self.assertEqual(sheet[0][0], "order_count")
            self.assertGreater(sheet[1][0], 0)
        finally:
            book.close()
        self.assertIn("filename*=UTF-8", xlsx.headers["content-disposition"])

    def test_b_student_and_moderator_workflow(self):
        student_id, username, student = self.make_student()
        profile = self.check("PATCH", "/users/me", actor=student, json={"nickname": "联调同学"}).json()
        self.assertEqual(profile["nickname"], "联调同学")
        self.assertNotIn("campus", profile)
        self.check("PATCH", "/users/me", 422, student, json={"username": "cannot_change"})
        self.check("GET", "/admin/overview", 403, student)
        self.check("POST", "/admin/platforms", 403, student, json={"platform_name": "无权限"})
        self.check("GET", "/platforms", actor=student)
        self.check("GET", "/merchants?platform_id=1", actor=student)
        self.check("GET", "/categories", actor=student)
        self.check("GET", "/tags", actor=student)

        order_data = {"merchant_id": 1, "order_no": "API-" + self.suffix,
                      "ordered_at": (now_local() - timedelta(days=1)).isoformat(),
                      "delivery_fee": "2.00", "discount": "1.00",
                      "items": [{"food_id": 1, "quantity": 1, "unit_price": "16.90"},
                                {"food_id": 1, "quantity": 2, "unit_price": "16.90"},
                                {"food_id": 2, "quantity": 1, "unit_price": "7.50"}]}
        self.check("POST", "/orders", 403, self.admin, json=order_data)
        self.check("POST", "/orders", 422, student,
                   json={**order_data, "items": [{"food_id": 3, "quantity": 1, "unit_price": "9.99"}]})
        self.check("POST", "/orders", 422, student, json={**order_data, "discount": "999.99"})
        self.check("POST", "/orders", 422, student,
                   json={**order_data, "ordered_at": (now_local()+timedelta(days=1)).isoformat()})
        order = self.check("POST", "/orders", 201, student, json=order_data).json()
        self.check("POST", "/orders", 409, student, json=order_data)
        self.assertEqual(order["paid_amount"], 59.2)
        self.assertEqual(sorted(i["quantity"] for i in order["items"]), [1, 3])
        url = f"/orders/{order['order_id']}"
        self.check("GET", url, 404, self.wang)
        matches = self.check("GET", "/orders?merchant=汉堡", actor=student).json()["items"]
        self.assertEqual(matches[0]["review_status"], "unreviewed")
        item_id = next(i["order_item_id"] for i in order["items"] if i["food_id"] == 1)
        submit = url + f"/items/{item_id}/review"
        self.check("POST", submit, 404, self.wang, data={"rating": "8"})
        self.check("POST", submit, 422, student, data={"rating": "8.4"})
        self.check("POST", submit, 422, student, data={"rating": "8"}, files=[self.photo()] * 4)
        self.check("POST", submit, 422, student, data={"rating": "8"}, files=[self.photo("bad.jpg")])
        self.check("POST", submit, 422, student, data={"rating": "8", "content": "长" * 301})

        def send_review():
            return self.client.post("/api" + submit, headers=student,
                                    data={"rating": "8", "content": "多菜品订单评价"}, files=[self.photo()]*3)

        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(lambda _: send_review(), range(2)))
        self.assertEqual(sorted(r.status_code for r in responses), [201, 409], [r.text for r in responses])
        review = next(r.json() for r in responses if r.status_code == 201)
        self.assertEqual(len(review["images"]), 3)
        review_url = f"/reviews/{review['review_id']}"
        self.check("GET", review_url, actor=student)
        self.check("GET", review_url, 404, self.wang)
        self.check("DELETE", review_url, 404, self.wang)
        keep = review["images"][1]["image_id"]
        updated = self.check("PATCH", review_url, actor=student,
                             data={"keep_image_ids": f"[{keep}]", "rating": "9", "anonymous_flag": "1",
                                   "clear_content": "true"}, files=[self.photo()]).json()
        self.assertEqual([i["sort_order"] for i in updated["images"]], [0, 1])
        self.assertEqual(updated["images"][0]["image_id"], keep)
        self.assertIsNone(updated["content"])
        image_url = updated["images"][0]["url"].removeprefix("/api")
        self.check("GET", image_url, actor=self.wang)
        self.assertEqual(self.check("GET", url, actor=student).json()["review_status"], "partial")
        edit = {k: v for k, v in order_data.items() if k not in ("merchant_id", "order_no")}
        self.check("PUT", url, 409, student, json={**edit, "items": [edit["items"][-1]]})
        edited = self.check("PUT", url, actor=student, json={**edit, "delivery_fee": "3.00"}).json()
        self.assertEqual(edited["paid_amount"], 60.2)
        self.assertIn(item_id, [i["order_item_id"] for i in edited["items"]])

        for _ in range(2):
            self.check("PUT", "/favorites/1", 204, student)
            self.check("PUT", review_url + "/like", 204, self.wang)
        self.assertEqual(self.check("GET", "/favorites", actor=student).json()["total"], 1)
        shown = self.check("GET", "/foods/1/reviews", actor=self.wang).json()["items"]
        record = next(r for r in shown if r["review_id"] == review["review_id"])
        self.assertEqual((record["author_name"], record["like_count"]), ("联调同学", 1))
        self.check("DELETE", "/favorites/1", 204, student)
        self.check("DELETE", review_url + "/like", 204, self.wang)
        matching = self.check("GET", "/admin/reviews?rating=9&has_images=true&deleted=false",
                              actor=self.admin).json()["items"]
        self.assertIn(review["review_id"], [r["review_id"] for r in matching])
        removed = self.check("POST", f"/admin{review_url}/moderation", actor=self.admin,
                             json={"reason": "联调治理记录"}).json()
        self.assertEqual(removed["moderated_by"], 1)
        self.check("GET", image_url, 404, self.wang)
        self.check("GET", image_url, actor=self.admin)
        self.check("PUT", review_url + "/like", 404, self.wang)
        self.assertEqual(self.check("GET", f"/admin/users/{student_id}/violations", actor=self.admin).json()["total"], 1)

        other = next(i for i in order["items"] if i["food_id"] == 2)
        other_submit = url + f"/items/{other['order_item_id']}/review"
        own_review = self.check("POST", other_submit, 201, student, data={"rating": "8"}).json()
        self.check("DELETE", f"/reviews/{own_review['review_id']}", 204, student)
        self.check("POST", other_submit, 409, student, data={"rating": "8"})
        self.check("DELETE", url, 204, student)
        self.check("GET", url, 404, student)

        status_url = f"/admin/users/{student_id}/status"
        self.check("PATCH", status_url, actor=self.admin, json={"account_status": 1})
        self.check("GET", "/users/me", 401, student)
        self.check("POST", "/auth/login", 403, json={"username": username, "password": "Samplepass123"})
        users = self.check("GET", "/admin/users?account_status=1", actor=self.admin).json()["items"]
        self.assertIn(student_id, [u["user_id"] for u in users])
        self.check("PATCH", status_url, actor=self.admin, json={"account_status": 0})
        student = self.login(username, "Samplepass123")
        self.check("PUT", "/users/me/password", 422, student,
                   json={"old_password": "wrongpass", "new_password": "AnotherDemo!"})
        self.check("PUT", "/users/me/password", 204, student,
                   json={"old_password": "Samplepass123", "new_password": "AnotherDemo!"})
        self.check("GET", "/users/me", 401, student)
        student = self.login(username, "AnotherDemo!")
        self.check("POST", "/auth/logout", 204, student)
        self.check("GET", "/users/me", 401, student)

    def test_c_admin_catalog(self):
        admin = self.admin
        platform = self.check("POST", "/admin/platforms", 201, admin, json={"platform_name": "联调平台"}).json()
        category = self.check("POST", "/admin/categories", 201, admin, json={"category_name": "联调分类"}).json()
        tag = self.check("POST", "/admin/tags", 201, admin, json={"tag_name": "联调标签"}).json()
        merchant = self.check("POST", "/admin/merchants", 201, admin,
                              json={"platform_id": platform["platform_id"], "merchant_name": "联调商家"}).json()
        food = self.check("POST", "/admin/foods", 201, admin,
                          json={"merchant_id": merchant["merchant_id"], "category_id": category["category_id"],
                                "food_name": "联调食品", "reference_price": "18.90"}).json()
        tags_url = f"/admin/foods/{food['food_id']}/tags"
        self.check("PUT", tags_url, actor=admin, json={"tag_ids": [tag["tag_id"]]})
        self.check("PUT", tags_url, 422, admin, json={"tag_ids": [99999999]})
        result = self.check("GET", "/foods?q=联调标签", actor=self.wang).json()
        self.assertIn(food["food_id"], [f["food_id"] for f in result["items"]])
        self.check("PATCH", f"/admin/foods/{food['food_id']}", actor=admin, json={"reference_price": "20.80"})
        self.check("PATCH", f"/admin/tags/{tag['tag_id']}", actor=admin, json={"tag_name": "已更新标签"})
        self.check("PATCH", f"/admin/categories/{category['category_id']}", actor=admin,
                   json={"category_name": "已更新分类"})
        self.check("PATCH", f"/admin/merchants/{merchant['merchant_id']}", actor=admin,
                   json={"business_status": 1})
        self.check("PATCH", f"/admin/platforms/{platform['platform_id']}", actor=admin,
                   json={"is_disabled": 1})
        available = self.check("GET", "/platforms", actor=self.wang).json()
        self.assertNotIn(platform["platform_id"], [p["platform_id"] for p in available])
        overview = self.check("GET", "/admin/overview", actor=admin).json()
        self.assertEqual(len(overview), 5)
