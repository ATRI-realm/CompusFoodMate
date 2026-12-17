-- 第11组模拟数据。按顺序在 01_schema.sql 建立的空库执行一次。
-- 所有账号都为演示账号。演示登录口令及验证方式见设计说明。
SET NAMES utf8mb4;
SET SESSION time_zone = '+08:00';
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,ONLY_FULL_GROUP_BY,NO_ENGINE_SUBSTITUTION';
USE takeaway_reviews;
SET @sample_time = CURRENT_TIMESTAMP;

START TRANSACTION;

INSERT INTO users (user_id, username, password_hash, password_salt, nickname, role) VALUES
    (1, 'demo_admin', '6a8381ada19c17c1dda1e443854df5bea46e1aa3dce90e849ddc28b79f0200cc', 'd2ee2f31975824af6ebec7e0f9171a46', '演示管理员', 1),
    (2, 'demo_wang', '8fc5e45f1328dae84ed4a2b6f93024d5411b363ee718d7b0c52ad5cd4a96ae63', '8a661efff49e7f5e1b7470b5a803c5bc', '小王同学', 0),
    (3, 'demo_jiang', '4c6c16de12483815e3a9e32d2b9d640277ed2d7a469de3a149d0ed0569bb2efb', 'e917c82819053f708a1f2d21c7e5ebeb', '小江同学', 0),
    (4, 'demo_hua', '3de72db8da8ca3f693264c684fca84489aa9780e112a6b9867fbe5f040152abb', '81b0eb31994663f0a813563161e3e2ad', '小华同学', 0),
    (5, 'demo_lin', '5950ddf86669ab2ed29faf989a953825e6183eac6b36f35a6fa4881e4ebedc55', 'b73a21c1d91d42024e17773f23f57a64', '午餐记录员', 0),
    (6, 'demo_disabled', '2fd4e32a2f623a99b5853a1d26f3115f6e06a84dcfccade9fb2976fbbfcd3650', 'abd9b36738272af839122d95c8a579e6', '停用测试员', 0);

INSERT INTO platforms (platform_id, platform_name, is_disabled) VALUES
    (1, '美团', 0), (2, '饿了么', 0), (3, '京东外卖', 0), (4, '演示停用平台', 1);

INSERT INTO merchants (merchant_id, platform_id, merchant_name, address, phone, business_status) VALUES
    (1, 1, '汉堡小铺', NULL, NULL, 0),
    (2, 2, '汉堡小铺', NULL, NULL, 0),
    (3, 1, '小碗饭堂', NULL, NULL, 0),
    (4, 2, '鲜汤面铺', NULL, NULL, 0),
    (5, 3, '校园轻食', NULL, NULL, 0),
    (6, 4, '停用平台测试店', NULL, NULL, 0),
    (7, 1, '歇业测试店', NULL, NULL, 1);

INSERT INTO categories (category_id, category_name) VALUES
    (1, '汉堡'), (2, '小食'), (3, '饮品'), (4, '米饭'), (5, '面食'), (6, '轻食');

INSERT INTO foods (food_id, merchant_id, category_id, food_name, reference_price, description) VALUES
    (1, 1, 1, '香辣鸡腿堡', 18.90, '微辣鸡腿排'),
    (2, 1, 2, '粗薯条', 8.00, NULL),
    (3, 2, 1, '双层牛肉汉堡', 24.90, '双层牛肉饼'),
    (4, 2, 3, '冰柠檬茶', 9.00, NULL),
    (5, 3, 4, '宫保鸡丁饭', 17.50, NULL),
    (6, 3, 4, '番茄鸡蛋饭', 14.50, NULL),
    (7, 4, 5, '红烧牛肉面', 19.90, NULL),
    (8, 4, 5, '酸辣粉', 13.90, NULL),
    (9, 5, 6, '香煎鸡胸轻食碗', 27.00, NULL),
    (10, 5, 6, '燕麦酸奶杯', 12.00, NULL);

INSERT INTO tags (tag_id, tag_name) VALUES
    (1, '高性价比'), (2, '出餐快'), (3, '分量足'), (4, '微辣'), (5, '清爽');

INSERT INTO food_tags (food_id, tag_id) VALUES
    (1, 1), (1, 2), (1, 4), (2, 2), (3, 3), (4, 5), (5, 1),
    (5, 3), (6, 1), (7, 3), (8, 4), (9, 5), (10, 5);

COMMIT;

-- 下单时间随导入时点平移，覆盖近几个月。第 2 单验证重复食品合并。
CALL save_order(NULL, 2, 1, 'G11-DEMO-001',
    DATE_SUB(@sample_time, INTERVAL 2 DAY), 2.00, 4.00,
    '[{"food_id":1,"quantity":2,"unit_price":16.9},{"food_id":2,"quantity":1,"unit_price":7.5}]', @order_01);
CALL save_order(NULL, 3, 1, 'G11-DEMO-002',
    DATE_SUB(@sample_time, INTERVAL 5 DAY), 1.00, 2.00,
    '[{"food_id":1,"quantity":1,"unit_price":17.9},{"food_id":1,"quantity":2,"unit_price":17.9}]', @order_02);
CALL save_order(NULL, 4, 1, 'G11-DEMO-003',
    DATE_SUB(@sample_time, INTERVAL 42 DAY), 2.00, 0.00,
    '[{"food_id":1,"quantity":1,"unit_price":18.9}]', @order_03);
CALL save_order(NULL, 5, 1, 'G11-DEMO-004',
    DATE_SUB(@sample_time, INTERVAL 9 DAY), 2.00, 0.00,
    '[{"food_id":1,"quantity":1,"unit_price":18.5}]', @order_04);
CALL save_order(NULL, 2, 1, 'G11-DEMO-005',
    DATE_SUB(@sample_time, INTERVAL 15 DAY), 2.00, 1.00,
    '[{"food_id":1,"quantity":1,"unit_price":17.5}]', @order_05);
CALL save_order(NULL, 3, 2, 'G11-DEMO-006',
    DATE_SUB(@sample_time, INTERVAL 3 DAY), 2.50, 3.00,
    '[{"food_id":3,"quantity":1,"unit_price":23.9},{"food_id":4,"quantity":1,"unit_price":8.5}]', @order_06);
CALL save_order(NULL, 4, 2, 'G11-DEMO-007',
    DATE_SUB(@sample_time, INTERVAL 21 DAY), 2.50, 0.00,
    '[{"food_id":3,"quantity":1,"unit_price":24.5}]', @order_07);
CALL save_order(NULL, 5, 2, 'G11-DEMO-008',
    DATE_SUB(@sample_time, INTERVAL 74 DAY), 2.50, 4.00,
    '[{"food_id":3,"quantity":1,"unit_price":22.5}]', @order_08);
CALL save_order(NULL, 2, 3, 'G11-DEMO-009',
    DATE_SUB(@sample_time, INTERVAL 10 DAY), 1.50, 2.00,
    '[{"food_id":5,"quantity":1,"unit_price":17.0},{"food_id":6,"quantity":1,"unit_price":14.0}]', @order_09);
CALL save_order(NULL, 6, 3, 'G11-DEMO-010',
    DATE_SUB(@sample_time, INTERVAL 36 DAY), 1.50, 0.00,
    '[{"food_id":5,"quantity":2,"unit_price":16.5}]', @order_10);
CALL save_order(NULL, 3, 3, 'G11-DEMO-011',
    DATE_SUB(@sample_time, INTERVAL 16 DAY), 1.50, 0.00,
    '[{"food_id":6,"quantity":1,"unit_price":14.5}]', @order_11);
CALL save_order(NULL, 4, 4, 'G11-DEMO-012',
    DATE_SUB(@sample_time, INTERVAL 63 DAY), 2.00, 3.00,
    '[{"food_id":7,"quantity":1,"unit_price":19.0}]', @order_12);
CALL save_order(NULL, 5, 4, 'G11-DEMO-013',
    DATE_SUB(@sample_time, INTERVAL 97 DAY), 2.00, 0.00,
    '[{"food_id":8,"quantity":1,"unit_price":13.5}]', @order_13);
CALL save_order(NULL, 2, 5, 'G11-DEMO-014',
    DATE_SUB(@sample_time, INTERVAL 7 DAY), 3.00, 2.00,
    '[{"food_id":9,"quantity":1,"unit_price":25.5}]', @order_14);
CALL save_order(NULL, 3, 5, 'G11-DEMO-015',
    DATE_SUB(@sample_time, INTERVAL 11 DAY), 3.00, 0.00,
    '[{"food_id":10,"quantity":1,"unit_price":11.5}]', @order_15);
CALL save_order(NULL, 4, 4, 'G11-DEMO-016',
    DATE_SUB(@sample_time, INTERVAL 100 DAY), 2.00, 0.00,
    '[{"food_id":7,"quantity":1,"unit_price":18.5}]', @order_16);
START TRANSACTION;

INSERT INTO reviews (review_id, order_item_id, rating, content, anonymous_flag, created_at, updated_at)
SELECT 1, i.order_item_id, 9, '鸡腿排刚送到时还很脆，辣度适中。', 1,
       DATE_ADD(o.ordered_at, INTERVAL 3 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 3 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_01 AND i.food_id = 1
UNION ALL
SELECT 2, i.order_item_id, 7, '分量够，送到时略软。', 0,
       DATE_ADD(o.ordered_at, INTERVAL 3 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 3 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_01 AND i.food_id = 2
UNION ALL
SELECT 3, i.order_item_id, 8, '加热后口感不错。', 0,
       DATE_ADD(o.ordered_at, INTERVAL 6 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 6 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_02 AND i.food_id = 1
UNION ALL
SELECT 4, i.order_item_id, 10, '外皮酥脆，放了半小时也好吃。', 1,
       DATE_ADD(o.ordered_at, INTERVAL 28 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 28 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_03 AND i.food_id = 1
UNION ALL
SELECT 5, i.order_item_id, 2, '用于验证已删除订单的评价排除规则。', 0,
       DATE_ADD(o.ordered_at, INTERVAL 2 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 2 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_04 AND i.food_id = 1
UNION ALL
SELECT 6, i.order_item_id, 1, '用于验证管理员删除评价后的统计口径。', 0,
       DATE_ADD(o.ordered_at, INTERVAL 5 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 5 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_05 AND i.food_id = 1
UNION ALL
SELECT 7, i.order_item_id, 8, '牛肉味明显，分量足。', 1,
       DATE_ADD(o.ordered_at, INTERVAL 3 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 3 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_06 AND i.food_id = 3
UNION ALL
SELECT 8, i.order_item_id, 6, NULL, 0,
       DATE_ADD(o.ordered_at, INTERVAL 3 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 3 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_06 AND i.food_id = 4
UNION ALL
SELECT 9, i.order_item_id, 9, '肉饼和面包比例合适。', 1,
       DATE_ADD(o.ordered_at, INTERVAL 2 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 2 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_07 AND i.food_id = 3
UNION ALL
SELECT 10, i.order_item_id, 7, '口味偏咸。', 0,
       DATE_ADD(o.ordered_at, INTERVAL 12 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 12 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_08 AND i.food_id = 3
UNION ALL
SELECT 11, i.order_item_id, 8, '鸡丁嫩，配饭合适。', 1,
       DATE_ADD(o.ordered_at, INTERVAL 4 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 4 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_09 AND i.food_id = 5
UNION ALL
SELECT 12, i.order_item_id, 5, '菜和米饭送到时都偏凉。', 0,
       DATE_ADD(o.ordered_at, INTERVAL 6 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 6 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_10 AND i.food_id = 5
UNION ALL
SELECT 13, i.order_item_id, 10, '牛肉软烂，面和汤分装。', 1,
       DATE_ADD(o.ordered_at, INTERVAL 1 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 1 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_12 AND i.food_id = 7
UNION ALL
SELECT 14, i.order_item_id, 4, '粉有些坨，酸味偏重。', 0,
       DATE_ADD(o.ordered_at, INTERVAL 2 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 2 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_13 AND i.food_id = 8
UNION ALL
SELECT 15, i.order_item_id, 3, '鸡胸肉偏干。', 0,
       DATE_ADD(o.ordered_at, INTERVAL 2 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 2 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_14 AND i.food_id = 9
UNION ALL
SELECT 16, i.order_item_id, 2, '用于验证学生自行删除评价。', 0,
       DATE_ADD(o.ordered_at, INTERVAL 1 HOUR),
       DATE_ADD(o.ordered_at, INTERVAL 1 HOUR)
FROM order_items AS i JOIN orders AS o ON o.order_id = i.order_id
WHERE i.order_id = @order_16 AND i.food_id = 7;

INSERT INTO review_images (review_id, image_path, sort_order) VALUES
    (1, 'uploads/demo/review-01-1.png', 0),
    (1, 'uploads/demo/review-01-2.png', 1),
    (1, 'uploads/demo/review-01-3.png', 2);

INSERT INTO favorites (user_id, food_id) VALUES
    (2, 1), (2, 7), (3, 1), (3, 10), (4, 3), (5, 5), (1, 7);

INSERT INTO review_likes (review_id, user_id) VALUES
    (1, 3), (1, 4), (1, 1), (4, 2), (7, 4), (9, 2), (13, 3);

UPDATE orders SET is_deleted = 1 WHERE order_id = @order_04;
UPDATE reviews
SET is_deleted = 1, moderated_by = 1, moderated_at = @sample_time,
    moderation_reason = '演示用治理记录'
WHERE review_id = 6;
UPDATE reviews SET is_deleted = 1 WHERE review_id = 16;
UPDATE users SET account_status = 1 WHERE user_id = 6;

COMMIT;
