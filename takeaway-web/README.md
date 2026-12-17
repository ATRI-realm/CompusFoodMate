# 第 11 组学生外卖评价查询与统计前端

## 本地联调

按 [后端启动说明](../takeaway-backend/README.md#本地启动) 初始化 MySQL 并启动 FastAPI，再打开 [校园饭搭子](http://127.0.0.1:8000/)。FastAPI 同源提供页面、静态资源与 /api。业务数据由 MySQL 保存，Bearer 会话令牌保存在当前浏览器标签页。

导入后端演示数据后，学生用 demo_wang，管理员用 demo_admin，也可用 demo_disabled 核对禁用提示。演示口令均为 **TakeawayDemo11!**。

需要单独预览前端时，在本目录运行 `python -m http.server 5173 --bind 127.0.0.1`，再打开 [离线演示](http://127.0.0.1:5173/?mode=demo)。此模式的数据保存在浏览器站点存储中。

## 功能范围与验收基准

| 编号 | 页面与功能 |
| --- | --- |
| FR-01～06 | 注册、登录、退出、个人资料、修改密码、管理员禁用和解禁 |
| FR-07～10 | 新增、编辑、删除订单。列表按日期和商家筛选，显示评价状态和评价入口 |
| FR-11～15 | 评分、文字、图片、匿名、编辑、删除、点赞和取消点赞 |
| FR-16～22 | 多字段检索、四类筛选、两类排序、分页、食品详情和评价列表 |
| FR-23～24 | 收藏、取消收藏和我的收藏 |
| FR-25～30 | 菜品 Top10、月度趋势、商家排行、平台好评率、评分分布、CSV 与 Excel 导出 |
| G3 | 个人有效订单数、有效评价数和消费总额 |
| FR-31～37 | 平台、商家、分类、标签及菜品关联、评价治理、用户管理和五项全站概览 |

后端初始样例含 15 笔有效订单、13 条有效评价和 7 条好评。香辣鸡腿堡有 3 条有效评价，均分 9.00。燕麦酸奶杯的均分显示“暂无”。成交均价按有效订单明细数量加权，月度趋势按东八区近 12 个自然月分组，空月填 0。

## API 接入

config.js 的 apiBase 默认为 /api。实际接口、请求字段与响应以 [FastAPI 接口文档](http://127.0.0.1:8000/docs) 为准。static/live-api.js 处理 Bearer 认证、日期范围、表单字段和返回数据转换。修改密码后需重新登录。日期筛选包含结束当天，评价图片通过带令牌的请求读取。统计导出复用页面筛选条件，从后端下载 CSV 或 Excel。

页面入口为 index.html。static/app.js 管理路由和交互，static/discover.js、static/orders.js 和 static/admin.js 提供各模块页面。static/api.js 和 static/seed.js 提供离线演示。static/takeaway-hero.png 为首页主图，static/demo/ 保存离线演示图片。

### 首页主图生成提示词

> Wide landscape premium editorial food photograph for a Chinese university takeaway review site. Tightly framed spicy crispy chicken burger in unbranded cream paper, a handful of thick fries and a plastic iced lemon tea on a warm orange-red tabletop, realistic sesame bun and crunchy texture, a few fragments of paper packaging, angled natural sunlight and dramatic but friendly shadows. Group food on the right half and make the left third feature a smooth deep burnt orange tabletop so overlaid cream headline has clear contrast. Rich chili red, golden yellow, warm cream, high-end casual food editorial, precise photographic detail. No people, no logos, no labels, no words or letters. The image will occupy a wide banner and crop vertically so keep essential burger details across the central horizontal band.
