-- 第11组导入验收。建议紧接 02_seed.sql 执行，本脚本只读取数据。
SET NAMES utf8mb4;
SET SESSION time_zone = '+08:00';
USE takeaway_reviews;

WITH checks AS (
    SELECT '基础表' AS item, COUNT(*) AS actual, 13 AS expected
    FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' AND table_name <> 'auth_sessions'
    UNION ALL SELECT '用户', COUNT(*), 6 FROM users
    UNION ALL SELECT '禁用用户', COUNT(*), 1 FROM users WHERE account_status = 1
    UNION ALL SELECT '平台', COUNT(*), 4 FROM platforms
    UNION ALL SELECT '商家', COUNT(*), 7 FROM merchants
    UNION ALL SELECT '分类', COUNT(*), 6 FROM categories
    UNION ALL SELECT '食品', COUNT(*), 10 FROM foods
    UNION ALL SELECT '标签', COUNT(*), 5 FROM tags
    UNION ALL SELECT '食品标签', COUNT(*), 13 FROM food_tags
    UNION ALL SELECT '订单', COUNT(*), 16 FROM orders
    UNION ALL SELECT '订单明细', COUNT(*), 19 FROM order_items
    UNION ALL SELECT '有效订单', COUNT(*), 15 FROM v_active_orders
    UNION ALL SELECT '评价', COUNT(*), 16 FROM reviews
    UNION ALL SELECT '有效评价', COUNT(*), 13 FROM v_valid_reviews
    UNION ALL SELECT '有效好评', COUNT(*), 7 FROM v_valid_reviews WHERE rating >= 8
    UNION ALL SELECT '已记录的管理员处理', COUNT(*), 1 FROM reviews
        WHERE is_deleted = 1 AND moderated_by = 1 AND moderated_at IS NOT NULL
    UNION ALL SELECT '评价图片', COUNT(*), 3 FROM review_images
    UNION ALL SELECT '收藏', COUNT(*), 7 FROM favorites
    UNION ALL SELECT '点赞', COUNT(*), 7 FROM review_likes
    UNION ALL SELECT '合并后的鸡腿堡份数', COALESCE(SUM(i.quantity), 0), 3
        FROM orders AS o JOIN order_items AS i ON i.order_id = o.order_id
        WHERE o.order_no = 'G11-DEMO-002' AND i.food_id = 1
    UNION ALL SELECT '实付错误或没有明细的订单', COUNT(*), 0
        FROM (
            SELECT o.order_id
            FROM orders AS o LEFT JOIN order_items AS i ON i.order_id = o.order_id
            GROUP BY o.order_id, o.paid_amount, o.delivery_fee, o.discount
            HAVING COUNT(i.order_item_id) = 0
                OR o.paid_amount <> SUM(i.subtotal) + o.delivery_fee - o.discount
        ) AS invalid_orders
)
SELECT item, actual, expected, IF(actual = expected, 'PASS', 'FAIL') AS result
FROM checks;

-- 查看几道样例菜的有效评价数量和均分，确认无评价时均分为 NULL。
SELECT f.food_name, COUNT(r.review_id) AS review_count, AVG(r.rating) AS average_rating
FROM foods AS f
LEFT JOIN v_valid_reviews AS r ON r.food_id = f.food_id
WHERE f.food_id IN (1, 3, 10)
GROUP BY f.food_id, f.food_name
ORDER BY f.food_id;
