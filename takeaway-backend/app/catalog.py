from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Response
from pydantic import Field

from .auth import Actor, lock_actor
from .core import Db, Id, Pagination, bounded, contains, fail
from .reviews import with_images

router = APIRouter(tags=["查询与互动"])
SORTS = {
    "rating": "average_rating DESC, review_count DESC, food_id ASC",
    "reviews": "review_count DESC, average_rating DESC, food_id ASC",
}
FOOD_SELECT = """
    SELECT f.food_id,f.food_name,f.reference_price,f.description,c.category_id,c.category_name,
           m.merchant_id,m.merchant_name,m.business_status,p.platform_id,p.platform_name,p.is_disabled,
           ratings.average_rating,COALESCE(ratings.review_count,0) AS review_count
    FROM foods f JOIN categories c ON c.category_id=f.category_id
    JOIN merchants m ON m.merchant_id=f.merchant_id JOIN platforms p ON p.platform_id=m.platform_id
    LEFT JOIN (
        SELECT food_id,AVG(rating) AS average_rating,COUNT(*) AS review_count
        FROM v_valid_reviews GROUP BY food_id
    ) ratings ON ratings.food_id=f.food_id
"""
PriceFilter = Annotated[Decimal, Field(ge=0, le=9999.99, decimal_places=2)]


def add_tags(db, foods):
    ids = [food["food_id"] for food in foods]
    if not ids:
        return foods
    marks = ",".join(["%s"] * len(ids))
    tags = db.all(
        f"""SELECT ft.food_id,t.tag_id,t.tag_name FROM food_tags ft JOIN tags t USING(tag_id)
            WHERE ft.food_id IN ({marks}) ORDER BY ft.food_id,t.tag_id""",
        ids,
    )
    by_food = {food_id: [] for food_id in ids}
    for tag in tags:
        by_food[tag.pop("food_id")].append(tag)
    for food in foods:
        food["tags"] = by_food[food["food_id"]]
    return foods


@router.get("/platforms", summary="平台字典")
def platforms(user: Actor, db: Db, available_only: bool = True):
    return db.all("SELECT platform_id,platform_name,is_disabled FROM platforms"
                  + (" WHERE is_disabled=0" if available_only else "") + " ORDER BY platform_name,platform_id")


@router.get("/merchants", summary="按平台读取商家列表")
def merchants(user: Actor, db: Db, platform_id: Id | None = None, available_only: bool = True):
    sql = """SELECT m.merchant_id,m.platform_id,m.merchant_name,m.address,m.phone,m.business_status
             FROM merchants m JOIN platforms p USING(platform_id) WHERE 1=1"""
    params = []
    if available_only:
        sql += " AND m.business_status=0 AND p.is_disabled=0"
    if platform_id:
        sql += " AND m.platform_id=%s"
        params.append(platform_id)
    return db.all(sql + " ORDER BY m.merchant_name,m.merchant_id", params)


@router.get("/categories", summary="食品分类字典")
def categories(user: Actor, db: Db):
    return db.all("SELECT category_id,category_name FROM categories ORDER BY category_name,category_id")


@router.get("/tags", summary="食品标签字典")
def tags(user: Actor, db: Db):
    return db.all("SELECT tag_id,tag_name FROM tags ORDER BY tag_name,tag_id")


@router.get("/food-options", summary="读取订单和字典表单所需的食品选项")
def food_options(user: Actor, db: Db):
    rows = db.all("""SELECT food_id,food_name,merchant_id,reference_price FROM foods
                   ORDER BY food_name,food_id""")
    return add_tags(db, rows)


@router.get("/foods", summary="按关键词和条件检索食品")
def foods(
    user: Actor, db: Db, paging: Pagination,
    q: Annotated[str | None, Query(max_length=100)] = None,
    category_id: Id | None = None, platform_id: Id | None = None, merchant_id: Id | None = None,
    good_only: bool = False, available_only: bool = False,
    min_price: PriceFilter | None = None, max_price: PriceFilter | None = None,
    sort: Literal["rating", "reviews"] = "rating",
):
    if min_price is not None and max_price is not None and min_price > max_price:
        fail(422, "价格下限不能超过上限")
    sql = FOOD_SELECT.replace("SELECT f.food_id", """SELECT EXISTS (
        SELECT 1 FROM favorites fav WHERE fav.food_id=f.food_id AND fav.user_id=%s
    ) AS is_favorite,f.food_id""", 1) + " WHERE 1=1"
    params = [user["user_id"]]
    if q and q.strip():
        pattern = contains(q.strip())
        sql += """
            AND (f.food_name LIKE %s ESCAPE '=' OR m.merchant_name LIKE %s ESCAPE '='
                 OR EXISTS (SELECT 1 FROM food_tags ft JOIN tags t USING(tag_id)
                            WHERE ft.food_id=f.food_id AND t.tag_name LIKE %s ESCAPE '='))
        """
        params.extend([pattern] * 3)
    for value, clause in (
        (category_id, "f.category_id=%s"), (platform_id, "m.platform_id=%s"),
        (merchant_id, "f.merchant_id=%s"), (min_price, "f.reference_price >= %s"),
        (max_price, "f.reference_price <= %s"),
    ):
        if value is not None:
            sql += " AND " + clause
            params.append(value)
    if good_only:
        sql += " AND ratings.average_rating>=8"
    if available_only:
        sql += " AND p.is_disabled=0 AND m.business_status=0"
    result = paging.read(db, sql, params, SORTS[sort])
    add_tags(db, result["items"])
    return result


def rating_distribution(db, food_id=None, start=None, end=None):
    sql = "SELECT rating,COUNT(*) AS review_count FROM v_valid_reviews WHERE 1=1"
    params = ()
    if food_id is not None:
        sql += " AND food_id=%s"
        params = (food_id,)
    date_clause, dates = bounded("created_at", start, end)
    rows = db.all(sql + date_clause + " GROUP BY rating", params + dates)
    counts = {row["rating"]: row["review_count"] for row in rows}
    total = sum(counts.values())
    return [
        {"rating": score, "review_count": counts.get(score, 0),
         "share": counts.get(score, 0) / total if total else 0}
        for score in range(1, 11)
    ]


@router.get("/foods/{food_id}", summary="食品详情和成交均价")
def detail(food_id: Id, user: Actor, db: Db):
    food = db.one(FOOD_SELECT + " WHERE f.food_id=%s", (food_id,))
    if not food:
        fail(404, "食品不存在")
    add_tags(db, [food])
    totals = db.one(
        """SELECT ROUND(SUM(i.subtotal)/NULLIF(SUM(i.quantity),0),2) AS average_unit_price,
                  COALESCE(SUM(i.quantity),0) AS total_quantity
           FROM order_items i JOIN v_active_orders o USING(order_id)
           WHERE i.food_id=%s""",
        (food_id,),
    )
    food.update(totals)
    food["rating_distribution"] = rating_distribution(db, food_id)
    food["is_favorite"] = bool(db.one(
        "SELECT 1 FROM favorites WHERE user_id=%s AND food_id=%s", (user["user_id"], food_id)
    ))
    return food


@router.get("/foods/{food_id}/reviews", summary="分页查看食品的有效评价")
def food_reviews(food_id: Id, user: Actor, db: Db, paging: Pagination,
                 sort: Literal["time", "rating"] = "time"):
    if not db.one("SELECT 1 FROM foods WHERE food_id=%s", (food_id,)):
        fail(404, "食品不存在")
    sql = """
        SELECT r.review_id,r.rating,r.content,r.anonymous_flag,r.created_at,r.updated_at,
               CASE WHEN r.anonymous_flag=1 THEN u.nickname ELSE '匿名同学' END AS author_name,
               (SELECT COUNT(*) FROM review_likes l WHERE l.review_id=r.review_id) AS like_count,
               EXISTS (SELECT 1 FROM review_likes l WHERE l.review_id=r.review_id AND l.user_id=%s) AS is_liked
        FROM v_valid_reviews r JOIN users u USING(user_id) WHERE r.food_id=%s
    """
    order = "created_at DESC, review_id DESC" if sort == "time" else "rating DESC, created_at DESC, review_id DESC"
    result = paging.read(db, sql, (user["user_id"], food_id), order)
    with_images(db, result["items"])
    return result


@router.get("/favorites", summary="我的收藏及食品评分")
def favorites(user: Actor, db: Db, paging: Pagination):
    sql = FOOD_SELECT.replace("SELECT f.food_id", "SELECT fav.created_at AS favorited_at,f.food_id")
    sql += " JOIN favorites fav ON fav.food_id=f.food_id WHERE fav.user_id=%s"
    result = paging.read(db, sql, (user["user_id"],), "favorited_at DESC, food_id DESC")
    add_tags(db, result["items"])
    return result


@router.put("/favorites/{food_id}", status_code=204, summary="收藏食品")
def add_favorite(food_id: Id, user: Actor, db: Db):
    with db.transaction():
        lock_actor(db, user)
        if not db.one("SELECT 1 FROM foods WHERE food_id=%s FOR SHARE", (food_id,)):
            fail(404, "食品不存在")
        db.execute(
            """INSERT INTO favorites(user_id,food_id) VALUES (%s,%s)
               ON DUPLICATE KEY UPDATE favorite_id=favorite_id""",
            (user["user_id"], food_id),
        )
    return Response(status_code=204)


@router.delete("/favorites/{food_id}", status_code=204, summary="取消收藏")
def remove_favorite(food_id: Id, user: Actor, db: Db):
    with db.transaction():
        lock_actor(db, user)
        db.execute("DELETE FROM favorites WHERE user_id=%s AND food_id=%s", (user["user_id"], food_id))
    return Response(status_code=204)


@router.put("/reviews/{review_id}/like", status_code=204, summary="点赞")
def like(review_id: Id, user: Actor, db: Db):
    with db.transaction():
        lock_actor(db, user)
        if not db.one("SELECT 1 FROM v_valid_reviews WHERE review_id=%s FOR SHARE", (review_id,)):
            fail(404, "有效评价不存在")
        db.execute(
            """INSERT INTO review_likes(review_id,user_id) VALUES (%s,%s)
               ON DUPLICATE KEY UPDATE like_id=like_id""",
            (review_id, user["user_id"]),
        )
    return Response(status_code=204)


@router.delete("/reviews/{review_id}/like", status_code=204, summary="取消点赞")
def unlike(review_id: Id, user: Actor, db: Db):
    with db.transaction():
        lock_actor(db, user)
        db.execute("DELETE FROM review_likes WHERE user_id=%s AND review_id=%s", (user["user_id"], review_id))
    return Response(status_code=204)
