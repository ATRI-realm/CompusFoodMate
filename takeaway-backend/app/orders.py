import json
from datetime import datetime
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Query, Response
from pydantic import Field, StringConstraints

from .auth import Student, lock_actor
from .core import Db, Id, Model, Pagination, contains, fail, local_time

router = APIRouter(prefix="/orders", tags=["外卖订单"])
Charge = Annotated[Decimal, Field(ge=0, le=999.99, decimal_places=2)]
UnitPrice = Annotated[Decimal, Field(gt=0, le=9999.99, decimal_places=2)]
Quantity = Annotated[int, Field(strict=True, ge=1, le=99)]


class Line(Model):
    food_id: Id
    quantity: Quantity
    unit_price: UnitPrice


class OrderEdit(Model):
    ordered_at: datetime
    delivery_fee: Charge = Decimal(0)
    discount: Charge = Decimal(0)
    items: Annotated[list[Line], Field(min_length=1, max_length=100)]


class OrderCreate(OrderEdit):
    merchant_id: Id
    order_no: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]


def owned_order(db, order_id, user_id, *, lock=False):
    table = "orders" if lock else "v_active_orders"
    row = db.one(
        f"""SELECT order_id, order_no, user_id, merchant_id, ordered_at, delivery_fee, discount, paid_amount
            FROM {table} WHERE order_id=%s AND user_id=%s"""
        + (" AND is_deleted=0 FOR UPDATE" if lock else ""),
        (order_id, user_id),
    )
    if not row:
        fail(404, "订单不存在")
    return row


def add_items(db, orders):
    if not orders:
        return
    by_id = {order["order_id"]: order for order in orders}
    placeholders = ",".join(["%s"] * len(by_id))
    for order in orders:
        order["items"] = []
    for item in db.all(
        f"""SELECT i.order_id,i.order_item_id,i.food_id,f.food_name,i.quantity,i.unit_price,i.subtotal,
                   r.review_id,COALESCE(r.is_deleted,0) AS review_deleted,(r.review_id IS NULL) AS can_review
            FROM order_items i JOIN foods f USING(food_id) LEFT JOIN reviews r USING(order_item_id)
            WHERE i.order_id IN ({placeholders}) ORDER BY i.order_item_id""",
        tuple(by_id),
    ):
        by_id[item.pop("order_id")]["items"].append(item)


def response_order(db, order_id, user_id):
    order = owned_order(db, order_id, user_id)
    order.update(db.one(
        """SELECT m.merchant_name,m.platform_id,p.platform_name
           FROM merchants m JOIN platforms p USING(platform_id) WHERE m.merchant_id=%s""",
        (order["merchant_id"],),
    ))
    add_items(db, [order])
    reviewed = sum(x["review_id"] is not None and not x["review_deleted"] for x in order["items"])
    order["review_status"] = (
        "unreviewed" if not reviewed else "reviewed" if reviewed == len(order["items"]) else "partial"
    )
    return order


def save(db, user, data, merchant_id, order_no, order_id=None):
    items = json.dumps([i.model_dump(mode="json") for i in data.items])
    new_id = db.call_save_order(
        order_id, user["user_id"], merchant_id, order_no, local_time(data.ordered_at),
        data.delivery_fee, data.discount, items,
    )
    return response_order(db, new_id, user["user_id"])


@router.post("", status_code=201, summary="新增订单并自动核算实付")
def create_order(data: OrderCreate, user: Student, db: Db):
    return save(db, user, data, data.merchant_id, data.order_no)


@router.get("", summary="我的订单与评价进度")
def list_orders(
    user: Student,
    db: Db,
    paging: Pagination,
    merchant: Annotated[str | None, Query(max_length=50)] = None,
    start: datetime | None = None,
    end: datetime | None = None,
):
    sql = """
        SELECT o.order_id,o.order_no,o.merchant_id,m.merchant_name,m.platform_id,p.platform_name,
               o.ordered_at,o.delivery_fee,o.discount,o.paid_amount,
               COUNT(i.order_item_id) AS item_count,COUNT(r.review_id) AS review_count,
               CASE WHEN COUNT(r.review_id)=0 THEN 'unreviewed'
                    WHEN COUNT(r.review_id)=COUNT(i.order_item_id) THEN 'reviewed'
                    ELSE 'partial' END AS review_status
        FROM v_active_orders o JOIN merchants m USING(merchant_id)
        JOIN platforms p USING(platform_id)
        LEFT JOIN order_items i ON i.order_id=o.order_id
        LEFT JOIN v_valid_reviews r ON r.order_item_id=i.order_item_id
        WHERE o.user_id=%s
    """
    params = [user["user_id"]]
    if start and end and local_time(start) >= local_time(end):
        fail(422, "开始时间必须早于结束时间")
    if start:
        sql += " AND o.ordered_at >= %s"
        params.append(local_time(start))
    if end:
        sql += " AND o.ordered_at < %s"
        params.append(local_time(end))
    if merchant:
        sql += " AND m.merchant_name LIKE %s ESCAPE '='"
        params.append(contains(merchant))
    sql += """
        GROUP BY o.order_id,o.order_no,o.merchant_id,m.merchant_name,m.platform_id,p.platform_name,
                 o.ordered_at,o.delivery_fee,o.discount,o.paid_amount
    """
    result = paging.read(db, sql, params, "ordered_at DESC, order_id DESC")
    add_items(db, result["items"])
    return result


@router.get("/{order_id}", summary="我的订单明细")
def get_order(order_id: Id, user: Student, db: Db):
    return response_order(db, order_id, user["user_id"])


@router.put("/{order_id}", summary="编辑订单并重新核算实付")
def edit_order(order_id: Id, data: OrderEdit, user: Student, db: Db):
    order = owned_order(db, order_id, user["user_id"])
    return save(db, user, data, order["merchant_id"], order["order_no"], order_id)


@router.delete("/{order_id}", status_code=204, summary="逻辑删除订单")
def delete_order(order_id: Id, user: Student, db: Db):
    with db.transaction():
        lock_actor(db, user)
        owned_order(db, order_id, user["user_id"], lock=True)
        db.execute("UPDATE orders SET is_deleted=1 WHERE order_id=%s", (order_id,))
    return Response(status_code=204)
