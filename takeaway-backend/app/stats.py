import csv
from datetime import date, datetime
from decimal import Decimal
from io import BytesIO, StringIO
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, Query, Response
from openpyxl import Workbook

from .auth import Actor
from .catalog import rating_distribution
from .core import Db, Id, Model, bounded, fail, local_time, now_local

router = APIRouter(prefix="/stats", tags=["统计"])
Kind = Literal["top-foods", "monthly", "merchants", "platforms", "ratings", "personal"]
LABELS = {
    "top-foods": ("菜品平均分", ("food_id","food_name","merchant_name","platform_name","review_count","average_rating")),
    "monthly": ("月度订单与评价", ("month","order_count","review_count")),
    "merchants": ("商家评分", ("merchant_id","merchant_name","platform_name","review_count","average_rating")),
    "platforms": ("平台好评率", ("platform_id","platform_name","review_count","positive_count","positive_rate")),
    "ratings": ("评分分布", ("rating","review_count","share")),
    "personal": ("个人数据", ("order_count","total_spend","review_count","average_rating","favorite_count","like_count")),
}


class StatFilters(Model):
    food_id: Id | None = None
    start: datetime | None = None
    end: datetime | None = None


Filters = Annotated[StatFilters, Query()]


class ExportFilters(StatFilters):
    format: Literal["csv", "xlsx"] = "csv"


ExportOptions = Annotated[ExportFilters, Query()]


def shift_month(value, delta):
    absolute = value.year * 12 + value.month - 1 + delta
    return date(absolute // 12, absolute % 12 + 1, 1)


def monthly_stats(db, range_start, range_end):
    current = now_local().date().replace(day=1)
    start = shift_month(current, -11)
    end = shift_month(current, 1)
    counts = []
    for view, column in (("v_active_orders", "ordered_at"), ("v_valid_reviews", "created_at")):
        extra, dates = bounded(column, range_start, range_end)
        rows = db.all(
            f"""SELECT EXTRACT(YEAR_MONTH FROM {column}) AS period,COUNT(*) AS total
                FROM {view} WHERE {column}>=%s AND {column}<%s {extra} GROUP BY period""",
            (start, end) + dates,
        )
        counts.append({row["period"]: row["total"] for row in rows})
    result = []
    for offset in range(12):
        month = shift_month(start, offset)
        period = month.year * 100 + month.month
        result.append(dict(month=month.strftime("%Y-%m"), order_count=counts[0].get(period, 0),
                           review_count=counts[1].get(period, 0)))
    return result


def stat_rows(db, kind, actor_id, filters):
    food_id = filters.food_id
    start = local_time(filters.start) if filters.start else None
    end = local_time(filters.end) if filters.end else None
    if start and end and start >= end:
        fail(422, "开始时间必须早于结束时间")
    if food_id is not None:
        if kind != "ratings":
            fail(422, "food_id 仅用于评分分布")
        if not db.one("SELECT 1 FROM foods WHERE food_id=%s", (food_id,)):
            fail(404, "食品不存在")
    review_clause, review_dates = bounded("r.created_at", start, end)
    if kind == "top-foods":
        return db.all(f"""
            SELECT f.food_id,f.food_name,m.merchant_name,p.platform_name,
                   COUNT(*) AS review_count,AVG(r.rating) AS average_rating
            FROM v_valid_reviews r JOIN foods f USING(food_id) JOIN merchants m ON m.merchant_id=f.merchant_id
            JOIN platforms p ON p.platform_id=m.platform_id
            WHERE 1=1 {review_clause}
            GROUP BY f.food_id,f.food_name,m.merchant_name,p.platform_name
            HAVING COUNT(*)>=3 ORDER BY average_rating DESC,review_count DESC,f.food_id LIMIT 10
        """, review_dates)
    if kind == "monthly":
        return monthly_stats(db, start, end)
    if kind == "merchants":
        return db.all(f"""
            SELECT m.merchant_id,m.merchant_name,p.platform_name,
                   COUNT(r.review_id) AS review_count,AVG(r.rating) AS average_rating
            FROM merchants m JOIN platforms p USING(platform_id)
            LEFT JOIN v_valid_reviews r ON r.merchant_id=m.merchant_id {review_clause}
            GROUP BY m.merchant_id,m.merchant_name,p.platform_name
            ORDER BY average_rating DESC,review_count DESC,m.merchant_id
        """, review_dates)
    if kind == "platforms":
        return db.all(f"""
            SELECT p.platform_id,p.platform_name,COUNT(r.review_id) AS review_count,
                   COUNT(CASE WHEN r.rating>=8 THEN 1 END) AS positive_count,
                   ROUND(AVG(r.rating>=8),6) AS positive_rate
            FROM platforms p LEFT JOIN v_valid_reviews r ON r.platform_id=p.platform_id {review_clause}
            GROUP BY p.platform_id,p.platform_name
            ORDER BY positive_rate DESC,review_count DESC,p.platform_id
        """, review_dates)
    if kind == "ratings":
        return rating_distribution(db, food_id, start, end)
    order_clause, order_dates = bounded("ordered_at", start, end)
    personal_reviews, personal_dates = bounded("s.created_at", start, end)
    action_clause, action_dates = bounded("a.created_at", start, end)
    return [db.one(f"""
        SELECT o.order_count,o.total_spend,r.review_count,r.average_rating,
               (SELECT COUNT(*) FROM favorites a WHERE a.user_id=%s {action_clause}) AS favorite_count,
               (SELECT COUNT(*) FROM review_likes a JOIN v_valid_reviews r USING(review_id)
                WHERE a.user_id=%s {action_clause}) AS like_count
        FROM (SELECT COUNT(*) AS order_count,COALESCE(SUM(paid_amount),0) AS total_spend
              FROM v_active_orders WHERE user_id=%s {order_clause}) o
        CROSS JOIN (SELECT COUNT(*) AS review_count,AVG(s.rating) AS average_rating
                    FROM v_valid_reviews s WHERE s.user_id=%s {personal_reviews}) r
    """, (actor_id, *action_dates, actor_id, *action_dates, actor_id, *order_dates, actor_id, *personal_dates))]


def cell_value(value):
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    if isinstance(value, Decimal):
        return float(value)
    return value


@router.get("/{kind}/export", summary="导出当前统计的 CSV 或 Excel")
def export(kind: Kind, user: Actor, db: Db, filters: ExportOptions):
    format = filters.format
    label, columns = LABELS[kind]
    rows = [[cell_value(r[key]) for key in columns] for r in stat_rows(db, kind, user["user_id"], filters)]
    day = now_local().date().isoformat()
    dated = f"{label}_{day}.{format}"
    headers = {
        "Content-Disposition": f"attachment; filename={kind}_{day}.{format}; filename*=UTF-8''{quote(dated)}",
        "Cache-Control": "private, no-store",
    }
    if format == "csv":
        output = StringIO(newline="")
        writer = csv.writer(output)
        writer.writerow(columns)
        writer.writerows(rows)
        return Response(output.getvalue().encode("utf-8-sig"), media_type="text/csv", headers=headers)
    output = BytesIO()
    book = Workbook(write_only=True)
    sheet = book.create_sheet(label)
    sheet.append(columns)
    for row in rows:
        sheet.append(row)
    book.save(output)
    return Response(output.getvalue(),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers=headers)


@router.get("/{kind}", summary="读取当前统计图表数据")
def statistics(kind: Kind, user: Actor, db: Db, filters: Filters):
    return {"type": kind, "items": stat_rows(db, kind, user["user_id"], filters)}
