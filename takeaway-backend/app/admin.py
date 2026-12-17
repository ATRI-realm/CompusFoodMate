from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Response
from pydantic import Field, StringConstraints

from .auth import Admin, USER_COLUMNS, lock_actor
from .core import Db, Id, MName, Model, Pagination, TName, contains, fail, local_time
from .reviews import with_images

router = APIRouter(prefix="/admin", tags=["管理员"])
Switch = Literal[0, 1]
Address = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, max_length=20)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
Price = Annotated[Decimal, Field(gt=0, le=9999.99, decimal_places=2)]
Message = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


class PlatformNew(Model):
    platform_name: TName
    is_disabled: Switch = 0


class PlatformEdit(Model):
    platform_name: TName | None = None
    is_disabled: Switch | None = None


class MerchantNew(Model):
    platform_id: Id
    merchant_name: MName
    address: Address | None = None
    phone: Phone | None = None
    business_status: Switch = 0


class MerchantEdit(Model):
    platform_id: Id | None = None
    merchant_name: MName | None = None
    address: Address | None = None
    phone: Phone | None = None
    business_status: Switch | None = None


class Category(Model):
    category_name: TName


class Tag(Model):
    tag_name: TName


class FoodNew(Model):
    merchant_id: Id
    category_id: Id
    food_name: MName
    reference_price: Price
    description: Description | None = None


class FoodEdit(Model):
    category_id: Id | None = None
    food_name: MName | None = None
    reference_price: Price | None = None
    description: Description | None = None


class FoodTags(Model):
    tag_ids: Annotated[list[Id], Field(max_length=100)]


class Moderation(Model):
    reason: Message


class Status(Model):
    account_status: Switch


def create_record(db, user, table, key, data):
    fields = data.model_dump()
    columns = ",".join(fields)
    marks = ",".join(["%s"] * len(fields))
    with db.transaction():
        lock_actor(db, user)
        row_id = db.insert(f"INSERT INTO {table} ({columns}) VALUES ({marks})", tuple(fields.values()))
        return db.one(f"SELECT * FROM {table} WHERE {key}=%s", (row_id,))


def update_record(db, user, table, key, row_id, data, nullable=()):
    fields = data.model_dump(exclude_unset=True)
    if not fields or any(value is None and name not in nullable for name, value in fields.items()):
        fail(422, "请提供有效的修改字段")
    with db.transaction():
        lock_actor(db, user)
        if not db.one(f"SELECT 1 FROM {table} WHERE {key}=%s FOR UPDATE", (row_id,)):
            fail(404, "记录不存在")
        db.update(table, key, row_id, fields)
        return db.one(f"SELECT * FROM {table} WHERE {key}=%s", (row_id,))


@router.post("/platforms", status_code=201, summary="新增平台")
def add_platform(data: PlatformNew, user: Admin, db: Db):
    return create_record(db, user, "platforms", "platform_id", data)


@router.patch("/platforms/{platform_id}", summary="修改、停用或启用平台")
def edit_platform(platform_id: Id, data: PlatformEdit, user: Admin, db: Db):
    return update_record(db, user, "platforms", "platform_id", platform_id, data)


@router.post("/merchants", status_code=201, summary="新增商家")
def add_merchant(data: MerchantNew, user: Admin, db: Db):
    return create_record(db, user, "merchants", "merchant_id", data)


@router.patch("/merchants/{merchant_id}", summary="修改商家信息或营业状态")
def edit_merchant(merchant_id: Id, data: MerchantEdit, user: Admin, db: Db):
    return update_record(db, user, "merchants", "merchant_id", merchant_id, data, ("address", "phone"))


@router.post("/categories", status_code=201, summary="新增食品分类")
def add_category(data: Category, user: Admin, db: Db):
    return create_record(db, user, "categories", "category_id", data)


@router.patch("/categories/{category_id}", summary="修改食品分类")
def edit_category(category_id: Id, data: Category, user: Admin, db: Db):
    return update_record(db, user, "categories", "category_id", category_id, data)


@router.post("/tags", status_code=201, summary="新增标签")
def add_tag(data: Tag, user: Admin, db: Db):
    return create_record(db, user, "tags", "tag_id", data)


@router.patch("/tags/{tag_id}", summary="修改标签")
def edit_tag(tag_id: Id, data: Tag, user: Admin, db: Db):
    return update_record(db, user, "tags", "tag_id", tag_id, data)


@router.post("/foods", status_code=201, summary="新增食品")
def add_food(data: FoodNew, user: Admin, db: Db):
    return create_record(db, user, "foods", "food_id", data)


@router.patch("/foods/{food_id}", summary="修改食品分类、名称、参考价或简介")
def edit_food(food_id: Id, data: FoodEdit, user: Admin, db: Db):
    return update_record(db, user, "foods", "food_id", food_id, data, ("description",))


@router.put("/foods/{food_id}/tags", summary="按完整列表更新食品标签")
def set_food_tags(food_id: Id, data: FoodTags, user: Admin, db: Db):
    with db.transaction():
        lock_actor(db, user)
        if not db.one("SELECT 1 FROM foods WHERE food_id=%s FOR UPDATE", (food_id,)):
            fail(404, "食品不存在")
        ids = sorted(set(data.tag_ids))
        db.execute("DELETE FROM food_tags WHERE food_id=%s", (food_id,))
        for tag_id in ids:
            db.execute("INSERT INTO food_tags(food_id,tag_id) VALUES (%s,%s)", (food_id, tag_id))
    return {"food_id": food_id, "tag_ids": ids}


ADMIN_REVIEW_SELECT = """
    SELECT r.review_id,r.order_item_id,i.food_id,f.food_name,o.order_id,o.user_id,u.username,
           r.rating,r.content,r.anonymous_flag,r.created_at,r.updated_at,r.is_deleted,
           o.is_deleted AS order_deleted,r.moderated_by,r.moderated_at,r.moderation_reason,moderator.nickname AS moderated_name,
           (SELECT COUNT(*) FROM review_images img WHERE img.review_id=r.review_id) AS image_count
    FROM reviews r JOIN order_items i USING(order_item_id) JOIN orders o USING(order_id)
    JOIN users u USING(user_id) JOIN foods f ON f.food_id=i.food_id
    LEFT JOIN users moderator ON moderator.user_id=r.moderated_by
"""


@router.get("/reviews", summary="按评分、时间、图片与删除状态查看全站评价")
def list_reviews(
    user: Admin, db: Db, paging: Pagination, rating: Annotated[int | None, Field(ge=1, le=10)] = None,
    has_images: bool | None = None, deleted: bool | None = None,
    start: datetime | None = None, end: datetime | None = None,
):
    sql = ADMIN_REVIEW_SELECT + " WHERE 1=1"
    params = []
    if start and end and local_time(start) >= local_time(end):
        fail(422, "开始时间必须早于结束时间")
    for value, clause in (
        (rating, "r.rating=%s"), (local_time(start) if start else None, "r.created_at>=%s"),
        (local_time(end) if end else None, "r.created_at<%s"), (deleted, "r.is_deleted=%s"),
    ):
        if value is not None:
            sql += " AND " + clause
            params.append(value)
    if has_images is not None:
        match = "EXISTS (SELECT 1 FROM review_images img WHERE img.review_id=r.review_id)"
        sql += " AND " + (match if has_images else "NOT " + match)
    result = paging.read(db, sql, params, "created_at DESC,review_id DESC")
    with_images(db, result["items"])
    return result


@router.post("/reviews/{review_id}/moderation", summary="记录处理人及原因并逻辑删除违规评价")
def moderate(review_id: Id, data: Moderation, user: Admin, db: Db):
    with db.transaction():
        lock_actor(db, user)
        row = db.one("SELECT is_deleted FROM reviews WHERE review_id=%s FOR UPDATE", (review_id,))
        if not row:
            fail(404, "评价不存在")
        if row["is_deleted"]:
            fail(409, "该评价已删除")
        db.execute(
            """UPDATE reviews SET is_deleted=1,moderated_by=%s,moderated_at=CURRENT_TIMESTAMP,
                                  moderation_reason=%s WHERE review_id=%s""",
            (user["user_id"], data.reason, review_id),
        )
        return db.one(ADMIN_REVIEW_SELECT + " WHERE r.review_id=%s", (review_id,))


@router.get("/users", summary="分页查看账号、有效评价数及违规记录数")
def list_users(user: Admin, db: Db, paging: Pagination, account_status: Annotated[int | None, Field(ge=0, le=1)] = None,
               q: Annotated[str | None, StringConstraints(max_length=50)] = None):
    sql = f"""
        SELECT {USER_COLUMNS},
               (SELECT COUNT(*) FROM v_valid_reviews r WHERE r.user_id=u.user_id) AS review_count,
               (SELECT COUNT(*) FROM reviews r JOIN order_items i USING(order_item_id)
                JOIN orders o USING(order_id) WHERE o.user_id=u.user_id AND r.moderated_by IS NOT NULL)
                AS violation_count
        FROM users u WHERE 1=1
    """
    params = []
    if account_status is not None:
        sql += " AND u.account_status=%s"
        params.append(account_status)
    if q:
        sql += " AND (u.username LIKE %s ESCAPE '=' OR u.nickname LIKE %s ESCAPE '=')"
        params.extend([contains(q)] * 2)
    return paging.read(db, sql, params, "user_id DESC")


@router.patch("/users/{user_id}/status", summary="禁用或解禁账号")
def set_status(user_id: Id, data: Status, user: Admin, db: Db):
    with db.transaction():
        lock_actor(db, user)
        if not db.one("SELECT 1 FROM users WHERE user_id=%s FOR UPDATE", (user_id,)):
            fail(404, "账号不存在")
        db.update("users", "user_id", user_id, data.model_dump())
        if data.account_status:
            db.execute("DELETE FROM auth_sessions WHERE user_id=%s", (user_id,))
        return db.one(f"SELECT {USER_COLUMNS} FROM users WHERE user_id=%s", (user_id,))


@router.get("/users/{user_id}/violations", summary="查看指定用户的违规评价记录")
def violations(user_id: Id, user: Admin, db: Db, paging: Pagination):
    target = db.one(f"""SELECT {USER_COLUMNS},
                        (SELECT COUNT(*) FROM v_valid_reviews r WHERE r.user_id=u.user_id) AS review_count
                        FROM users u WHERE u.user_id=%s""", (user_id,))
    if not target:
        fail(404, "账号不存在")
    sql = ADMIN_REVIEW_SELECT + " WHERE o.user_id=%s AND r.moderated_by IS NOT NULL"
    result = paging.read(db, sql, (user_id,), "moderated_at DESC,review_id DESC")
    result.update(user=target, review_count=target["review_count"])
    return result


@router.get("/overview", summary="全站用户、商家、食品、有效订单及有效评价总量")
def overview(user: Admin, db: Db):
    return db.one("""
        SELECT (SELECT COUNT(*) FROM users) AS user_count,
               (SELECT COUNT(*) FROM merchants) AS merchant_count,
               (SELECT COUNT(*) FROM foods) AS food_count,
               (SELECT COUNT(*) FROM v_active_orders) AS order_count,
               (SELECT COUNT(*) FROM v_valid_reviews) AS review_count
    """)
