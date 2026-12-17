# 学生外卖评价查询与统计后端

第 11 组数据库课程设计。后端使用 FastAPI、PyMySQL 和 MySQL，复用原设计的 13 张业务表与订单存储过程。附加的 auth_sessions 表只记录登录会话。服务默认按东八区处理业务时间。

## 本地启动

需要 Python 3.13 或 3.14 和已启动的 MySQL 8.0 实例。下列命令从本目录执行。前端目录 `takeaway-web` 默认和本目录并列。

    python -m venv .venv
    .\.venv\Scripts\python.exe -m pip install -r requirements.txt
    mysql -u root -p --default-character-set=utf8mb4

首次运行，在 MySQL 客户端依次执行。每条 SOURCE 成功后执行下一条。

    SOURCE sql/01_schema.sql;
    SOURCE sql/02_seed.sql;
    SOURCE sql/04_sessions.sql;
    SOURCE sql/03_verify.sql;

01 建库并创建业务对象。02 写入模拟数据。04 创建登录会话表。03 读取并核对模拟数据，预期 21 项均为 PASS。使用空业务库时可省略 02，并在启动前通过命令行创建管理员。

如果已有 `takeaway_reviews` 数据库，从本目录登录 MySQL，执行以下脚本升级现有库。05 会删除用户的校区字段，保留账号、订单和评价。新版 01 创建的数据库可跳过 05。

    SOURCE sql/04_sessions.sql;
    SOURCE sql/05_remove_campus.sql;
    EXIT;

回到 PowerShell，配置数据库连接并启动服务。将用户名改为本机可访问 takeaway_reviews 的 MySQL 账号。

    $env:MYSQL_HOST = '127.0.0.1'
    $env:MYSQL_PORT = '3306'
    $env:MYSQL_USER = 'root'
    $env:MYSQL_PASSWORD = [Net.NetworkCredential]::new('', (Read-Host 'MySQL 密码' -AsSecureString)).Password
    .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

启动后打开 [校园饭搭子](http://127.0.0.1:8000/)。FastAPI 同时提供前端页面与 `/api`，使用同一个端口。访问 [接口文档](http://127.0.0.1:8000/docs) 或 [数据库健康检查](http://127.0.0.1:8000/api/health)。可通过 `app.create_admin` 创建应用管理员。

    .\.venv\Scripts\python.exe -m app.create_admin local_admin 本地管理员

应用连接账号应具备库内 SELECT、INSERT、UPDATE、DELETE 及 EXECUTE 权限。脚本的初始化账号另需建库、建表和创建存储程序的权限。可选配置如下。

| 环境变量 | 默认及用途 |
| --- | --- |
| MYSQL_DATABASE | takeaway_reviews。连接已初始化的数据库 |
| APP_WEB_DIR | 相邻的 takeaway-web。前端放在其他位置时填写其目录 |
| APP_UPLOAD_DIR | 本目录下的 uploads。自定义时，把 uploads/demo 复制到该目录下的 demo |
| APP_SESSION_HOURS | 24。会话有效期，可设 1–168 小时 |
| APP_CORS_ORIGINS | 空。同源请求可直接调用。跨域前端可填逗号分隔的完整来源，例如 http://localhost:5173 |

## 演示账号和接口调用

导入 02 后可用 demo_wang（学生）、demo_admin（管理员）和 demo_disabled（禁用用户）。三者的演示口令均为 TakeawayDemo11!。

打开 Swagger 的 POST /api/auth/login，传入 username、password。复制返回的 access_token，在页面顶部 Authorize 输入令牌。应用直连接口时添加 Authorization: Bearer <access_token>。受保护接口会对未登录请求返回 401，学生访问管理接口会得到 403。修改密码与禁用账号会注销对应会话。

分页请求用 page 与 page_size，响应包含 items、total、page 和 page_size。列表默认每页 10 条，最大 20 条。日期时间字段接受 ISO 8601，未给偏移量时按东八区处理。有时间边界的接口使用左闭右开区间，start 包含，end 排除。

| 需求 | 接口路径与方法，统一以 /api 为前缀 |
| --- | --- |
| FR-01～FR-06 账号和权限 | POST /auth/register、/auth/login、/auth/logout。GET 或 PATCH /users/me，PUT /users/me/password，PATCH /admin/users/{user_id}/status |
| FR-07～FR-10 订单与评价状态 | GET 或 POST /orders，GET、PUT 或 DELETE /orders/{order_id}。GET /platforms、/merchants、/foods 提供录入选项 |
| FR-11～FR-15 评价与点赞 | POST /orders/{order_id}/items/{item_id}/review，GET、PATCH 或 DELETE /reviews/{review_id}，GET /reviews/images/{image_id}，PUT 或 DELETE /reviews/{review_id}/like |
| FR-16～FR-22 查询与筛选 | GET /foods，GET /foods/{food_id}，GET /foods/{food_id}/reviews，GET /categories、/tags |
| FR-23～FR-24 收藏 | GET /favorites，PUT 或 DELETE /favorites/{food_id} |
| FR-25～FR-30 统计与导出 | GET /stats/{kind}，GET /stats/{kind}/export |
| FR-31～FR-34 字典维护 | POST /admin/platforms、/admin/merchants、/admin/categories、/admin/tags、/admin/foods。各自的 /{id} 用 PATCH 更新，PUT /admin/foods/{food_id}/tags 替换食品标签 |
| FR-35～FR-37 治理和概览 | GET /admin/reviews，POST /admin/reviews/{review_id}/moderation，GET /admin/users，PATCH /admin/users/{user_id}/status，GET /admin/users/{user_id}/violations，GET /admin/overview |

### 订单和评价

新增订单示例。把时间换成已发生的下单时间，同一订单填写同一商家的食品。

    {
      "merchant_id": 1,
      "order_no": "G11-MY-ORDER-001",
      "ordered_at": "2026-11-30T12:30:00+08:00",
      "delivery_fee": "2.00",
      "discount": "1.00",
      "items": [{"food_id": 1, "quantity": 2, "unit_price": "16.90"}]
    }

PUT /orders/{order_id} 传 ordered_at、delivery_fee、discount 和最终完整的 items，原订单号和商家沿用。重复食品在成交单价相同时合并。实付按小计、配送费及优惠计算，核对后通过调整这些输入修正。已评价的明细须保留。列表的 review_status 为 unreviewed、partial 或 reviewed；详情各明细的 can_review 表示是否仍可提交评价。

提交和编辑评价用 multipart/form-data。提交时 rating 为 1–10 的整数，content 可空，anonymous_flag 默认 0 表示匿名，1 表示公开。images 重复填文件字段，最多 3 张 JPG、JPEG 或 PNG，每张至多 4 MiB。纯文字评价也可使用表单编码。PATCH 编辑可传 keep_image_ids，例如 [2,3]，指定按此顺序保留的图片，[] 清空原图。省略该字段则保留原图，新增的图片排在其后。clear_content=true 清空文本。取图需要同一 Bearer 头。跨域前端可用 fetch 取图片 Blob，再渲染为图片 URL。

### 检索和统计

GET /foods 支持 q、category_id、platform_id、merchant_id、min_price、max_price、good_only、available_only 和 sort。关键词匹配食品名、商家名或标签。good_only 采用平均分不低于 8 分。sort 为 rating 或 reviews。新建订单的食品选择可用 available_only=true。同一道菜的成交均价按份数加权。无有效评价时 average_rating 为 null。

GET /food-options 为订单、标签维护和评分分布的选框返回食品基本字段及标签。GET /foods 的分页结果包含当前用户的 `is_favorite`。

统计的 kind 为 top-foods、monthly、merchants、platforms、ratings、personal。全部支持可选 start、end 以及相同口径的 CSV、Excel 导出，例如 GET /stats/ratings/export?food_id=1&format=xlsx。food_id 仅用于评分分布。月度统计返回最近 12 个自然月，空月为零。排行榜只收录有效评价数至少 3 条的食品。好评率的取值范围为 0–1，分母为零时返回 null。逻辑删除的订单和评价从查询、排行和统计中排除，管理员仍可在治理接口查看记录。

## 联调验证

以下测试使用本地真实 MySQL，涉及创建订单、上传图片、账号禁用和逻辑删除。对刚导入 01、02、04 的专用测试库运行。可通过 APP_UPLOAD_DIR 另设测试图片目录。

    .\.venv\Scripts\python.exe -m pip install -r requirements-test.txt
    $env:APP_TEST_DISPOSABLE = '1'
    .\.venv\Scripts\python.exe -m unittest discover -s tests -v

覆盖学生和管理员账号、权限与退出、订单金额计算和回滚、并发重复评价、图片验证与读取、匿名、点赞和收藏、检索及筛选、统计和导出，以及字典和后台治理流程。
