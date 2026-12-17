import logging
import os
from pathlib import Path

import pymysql
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import admin, auth, catalog, orders, reviews, stats
from .core import Db, ROOT

log = logging.getLogger(__name__)
MAX_BODY = 13 * 1024 * 1024

app = FastAPI(max_body_size=MAX_BODY, title="学生外卖评价查询与统计 API", version="1.0.0",
              description="第 11 组数据库课程设计。登录后使用 Bearer 会话访问 /api 下的功能。")


allowed = [origin.strip() for origin in os.getenv("APP_CORS_ORIGINS", "").split(",") if origin.strip()]
if allowed:
    app.add_middleware(CORSMiddleware, allow_origins=allowed,
                       allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
                       allow_headers=["Authorization", "Content-Type"],
                       expose_headers=["Content-Disposition"])

for module in (auth, orders, reviews, catalog, stats, admin):
    app.include_router(module.router, prefix="/api")


web_dir = Path(os.getenv("APP_WEB_DIR", str(ROOT.parent / "takeaway-web"))).resolve()
if (web_dir / "index.html").is_file():
    app.mount("/static", StaticFiles(directory=web_dir / "static"), name="web-static")

    @app.get("/", include_in_schema=False)
    def web_index():
        return FileResponse(web_dir / "index.html", headers={"Cache-Control": "no-cache"})

    @app.get("/config.js", include_in_schema=False)
    def web_config():
        return FileResponse(web_dir / "config.js", media_type="text/javascript", headers={"Cache-Control": "no-cache"})


@app.get("/api/health", tags=["服务状态"], summary="检查业务库与会话表")
def health(db: Db):
    db.one("SELECT 1 FROM v_valid_reviews LIMIT 1")
    db.one("SELECT 1 FROM auth_sessions LIMIT 1")
    return {"status": "ok"}


@app.exception_handler(RequestValidationError)
async def validation_error(_request: Request, exc: RequestValidationError):
    issues = [{"loc": e["loc"], "msg": e["msg"], "type": e["type"]} for e in exc.errors()]
    return JSONResponse({"detail": "请求参数不符合要求", "issues": issues}, 422)


ORDER_ERRORS = {
    "Order requires an enabled student": (403, "订单须由正常状态的学生录入"),
    "Invalid order header or empty item array": (422, "订单时间不能在未来，费用和菜品明细需有效"),
    "Merchant or platform is unavailable": (422, "该商家或平台当前不可用"),
    "Active owned order with matching identity required": (404, "本人有效订单不存在"),
    "Invalid food, quantity or unit price": (422, "请检查食品是否属于该商家，以及数量和成交单价"),
    "Combined quantity exceeds 99 or unit prices conflict": (422, "同一菜品合计最多 99 份，成交单价须统一"),
    "Calculated payment is outside the allowed range": (422, "实付金额须在 0 至 99999.99 元之间"),
}


@app.exception_handler(pymysql.MySQLError)
async def mysql_error(_request: Request, exc: pymysql.MySQLError):
    number, message = (list(exc.args) + ["", ""])[:2]
    if number in (1205, 1213):
        status, detail = 409, "数据正在被更新，请重试"
    elif number == 1062:
        status, detail = 409, "记录已存在，请检查唯一字段"
        if "uq_orders_order_no" in str(message):
            detail = "该订单号已存在"
        elif "uq_users_username" in str(message):
            detail = "用户名已被使用"
    elif number in (1217, 1451):
        status, detail = 409, "该数据已被其他记录引用，已评价的订单明细须保留"
    elif number in (1048, 1216, 1264, 1366, 1406, 1452, 3819):
        status, detail = 422, "输入数据超出范围或引用记录不存在"
    elif number == 1644:
        status, detail = ORDER_ERRORS.get(message, (422, "该操作违反业务约束"))
    elif number in (1044, 1045, 1049, 1146, 1305, 2003, 2006, 2013):
        log.error("数据库暂不可用，MySQL 错误号 %s", number)
        status, detail = 503, "数据库暂不可用，请检查连接配置与初始化状态"
    else:
        log.error("数据库操作失败，MySQL 错误号 %s", number)
        status, detail = 500, "数据库操作失败"
    return JSONResponse({"detail": detail}, status)
