import os
import re
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated

import pymysql
from fastapi import Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from pymysql.cursors import DictCursor

CHINA_TIME = timezone(timedelta(hours=8))
ROOT = Path(__file__).resolve().parents[1]
UPLOAD_DIR = Path(os.getenv("APP_UPLOAD_DIR", str(ROOT / "uploads"))).resolve()
DB_NAME = os.getenv("MYSQL_DATABASE", "takeaway_reviews")
SESSION_HOURS = int(os.getenv("APP_SESSION_HOURS", "24"))
if not 1 <= SESSION_HOURS <= 168:
    raise ValueError("APP_SESSION_HOURS 必须为 1 至 168")
if not re.fullmatch("[A-Za-z0-9_]{1,64}", DB_NAME):
    raise ValueError("MYSQL_DATABASE 必须由字母、数字或下划线组成")


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


Id = Annotated[int, Field(ge=1, le=4294967295)]
TName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]
MName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


def now_local():
    return datetime.now(CHINA_TIME).replace(tzinfo=None, microsecond=0)


def local_time(value: datetime):
    if value.tzinfo is not None:
        value = value.astimezone(CHINA_TIME)
    return value.replace(tzinfo=None, microsecond=0)


def bounded(column, start, end):
    clauses, params = [], []
    if start is not None:
        clauses.append(f" AND {column}>=%s")
        params.append(start)
    if end is not None:
        clauses.append(f" AND {column}<%s")
        params.append(end)
    return "".join(clauses), tuple(params)


def fail(status: int, message: str):
    headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
    raise HTTPException(status, message, headers=headers)


class Database:
    def __init__(self, connection):
        self.connection = connection

    def one(self, sql, params=()):
        with self.connection.cursor() as cursor:
            cursor.execute(sql, params)
            return cursor.fetchone()

    def all(self, sql, params=()):
        with self.connection.cursor() as cursor:
            cursor.execute(sql, params)
            return cursor.fetchall()

    def execute(self, sql, params=()):
        with self.connection.cursor() as cursor:
            return cursor.execute(sql, params)

    def insert(self, sql, params=()):
        with self.connection.cursor() as cursor:
            cursor.execute(sql, params)
            return cursor.lastrowid

    def update(self, table, key, value, fields):
        # 表名与字段名由调用方的固定表名和 Pydantic 模型提供。
        assignments = ", ".join(f"{column} = %s" for column in fields)
        return self.execute(
            f"UPDATE {table} SET {assignments} WHERE {key} = %s",
            (*fields.values(), value),
        )

    def call_save_order(self, order_id, actor_id, merchant_id, order_no, ordered_at, fee, discount, items):
        with self.connection.cursor() as cursor:
            cursor.execute(
                "CALL save_order(%s,%s,%s,%s,%s,%s,%s,%s,@saved_id)",
                (order_id, actor_id, merchant_id, order_no, ordered_at, fee, discount, items),
            )
            while cursor.nextset():
                pass
            cursor.execute("SELECT @saved_id AS order_id")
            return cursor.fetchone()["order_id"]

    @contextmanager
    def transaction(self):
        self.connection.begin()
        try:
            yield
            self.connection.commit()
        except BaseException:
            self.connection.rollback()
            raise


def db_connection():
    return pymysql.connect(
        host=os.getenv("MYSQL_HOST", "127.0.0.1"),
        port=int(os.getenv("MYSQL_PORT", "3306")),
        user=os.getenv("MYSQL_USER", "root"),
        password=os.getenv("MYSQL_PASSWORD", ""),
        database=DB_NAME,
        charset="utf8mb4",
        cursorclass=DictCursor,
        connect_timeout=4,
        read_timeout=15,
        write_timeout=15,
        autocommit=True,
    )


def get_db():
    db = Database(db_connection())
    try:
        db.execute("SET SESSION time_zone = '+08:00'")
        db.execute("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,ONLY_FULL_GROUP_BY,NO_ENGINE_SUBSTITUTION'")
        db.execute("SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED")
        yield db
    finally:
        db.connection.close()


Db = Annotated[Database, Depends(get_db)]


def contains(value):
    return "%" + value.replace("=", "==").replace("%", "=%").replace("_", "=_") + "%"


class Page:
    def __init__(
        self,
        page: Annotated[int, Query(ge=1, le=100000)] = 1,
        page_size: Annotated[int, Query(ge=10, le=20)] = 10,
    ):
        self.page = page
        self.page_size = page_size

    def read(self, db, sql, params=(), order_by=""):
        count = db.one(f"SELECT COUNT(*) AS total FROM ({sql}) AS matched", params)["total"]
        items = db.all(
            f"{sql} ORDER BY {order_by} LIMIT %s OFFSET %s",
            (*params, self.page_size, (self.page - 1) * self.page_size),
        )
        return dict(items=items, total=count, page=self.page, page_size=self.page_size)


Pagination = Annotated[Page, Depends()]
