-- 第11组 学生外卖评价查询与统计数据库
-- MySQL 8.0.21+。在空实例/空数据库名下首次执行，不使用 --force。
SET NAMES utf8mb4;
SET SESSION time_zone = '+08:00';
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,ONLY_FULL_GROUP_BY,NO_ENGINE_SUBSTITUTION';

CREATE DATABASE takeaway_reviews CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE takeaway_reviews;

CREATE TABLE users (
    user_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    password_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    password_salt CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    nickname VARCHAR(20) NOT NULL,
    role TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0 学生，1 管理员',
    account_status TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0 正常，1 禁用',
    registered_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_users_username UNIQUE (username),
    CONSTRAINT ck_users_username CHECK (REGEXP_LIKE(username, '^[A-Za-z0-9_]{4,20}$', 'c')),
    CONSTRAINT ck_users_hash CHECK (REGEXP_LIKE(password_hash, '^[0-9a-f]{64}$', 'c')),
    CONSTRAINT ck_users_salt CHECK (REGEXP_LIKE(password_salt, '^[0-9a-f]{32}$', 'c')),
    CONSTRAINT ck_users_nickname CHECK (CHAR_LENGTH(nickname) BETWEEN 2 AND 20),
    CONSTRAINT ck_users_role CHECK (role IN (0, 1)),
    CONSTRAINT ck_users_status CHECK (account_status IN (0, 1))
) ENGINE=InnoDB;

CREATE TABLE platforms (
    platform_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    platform_name VARCHAR(20) NOT NULL,
    is_disabled TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0 启用，1 停用',
    CONSTRAINT ck_platforms_status CHECK (is_disabled IN (0, 1))
) ENGINE=InnoDB;

CREATE TABLE merchants (
    merchant_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    platform_id INT UNSIGNED NOT NULL,
    merchant_name VARCHAR(50) NOT NULL,
    address VARCHAR(100) NULL,
    phone VARCHAR(20) NULL,
    business_status TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0 营业，1 歇业',
    CONSTRAINT fk_merchants_platform FOREIGN KEY (platform_id) REFERENCES platforms (platform_id),
    CONSTRAINT ck_merchants_status CHECK (business_status IN (0, 1))
) ENGINE=InnoDB;

CREATE TABLE categories (
    category_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    category_name VARCHAR(20) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE foods (
    food_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    merchant_id INT UNSIGNED NOT NULL,
    category_id INT UNSIGNED NOT NULL,
    food_name VARCHAR(50) NOT NULL,
    reference_price DECIMAL(6,2) NOT NULL,
    description VARCHAR(200) NULL,
    CONSTRAINT uq_foods_merchant_name UNIQUE (merchant_id, food_name),
    KEY ix_foods_category_price (category_id, reference_price),
    CONSTRAINT fk_foods_merchant FOREIGN KEY (merchant_id) REFERENCES merchants (merchant_id),
    CONSTRAINT fk_foods_category FOREIGN KEY (category_id) REFERENCES categories (category_id),
    CONSTRAINT ck_foods_price CHECK (reference_price BETWEEN 0.01 AND 9999.99)
) ENGINE=InnoDB;

CREATE TABLE tags (
    tag_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tag_name VARCHAR(20) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE food_tags (
    food_id INT UNSIGNED NOT NULL,
    tag_id INT UNSIGNED NOT NULL,
    PRIMARY KEY (food_id, tag_id),
    CONSTRAINT fk_food_tags_food FOREIGN KEY (food_id) REFERENCES foods (food_id),
    CONSTRAINT fk_food_tags_tag FOREIGN KEY (tag_id) REFERENCES tags (tag_id)
) ENGINE=InnoDB;

CREATE TABLE orders (
    order_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    order_no VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    merchant_id INT UNSIGNED NOT NULL,
    ordered_at DATETIME NOT NULL,
    delivery_fee DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    discount DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    paid_amount DECIMAL(7,2) NOT NULL,
    is_deleted TINYINT UNSIGNED NOT NULL DEFAULT 0,
    CONSTRAINT uq_orders_order_no UNIQUE (order_no),
    KEY ix_orders_user_active_time (user_id, is_deleted, ordered_at),
    KEY ix_orders_active_time (is_deleted, ordered_at),
    CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users (user_id),
    CONSTRAINT fk_orders_merchant FOREIGN KEY (merchant_id) REFERENCES merchants (merchant_id),
    CONSTRAINT ck_orders_fees CHECK (delivery_fee >= 0 AND discount >= 0 AND paid_amount >= 0),
    CONSTRAINT ck_orders_deleted CHECK (is_deleted IN (0, 1))
) ENGINE=InnoDB;

CREATE TABLE order_items (
    order_item_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    order_id INT UNSIGNED NOT NULL,
    food_id INT UNSIGNED NOT NULL,
    quantity TINYINT UNSIGNED NOT NULL,
    unit_price DECIMAL(6,2) NOT NULL,
    subtotal DECIMAL(8,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
    CONSTRAINT uq_order_items_order_food UNIQUE (order_id, food_id),
    CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders (order_id),
    CONSTRAINT fk_order_items_food FOREIGN KEY (food_id) REFERENCES foods (food_id),
    CONSTRAINT ck_order_items_quantity CHECK (quantity BETWEEN 1 AND 99),
    CONSTRAINT ck_order_items_price CHECK (unit_price BETWEEN 0.01 AND 9999.99)
) ENGINE=InnoDB;

CREATE TABLE reviews (
    review_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    order_item_id INT UNSIGNED NOT NULL,
    rating TINYINT UNSIGNED NOT NULL,
    content VARCHAR(300) NULL,
    anonymous_flag TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0 匿名，1 公开',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    is_deleted TINYINT UNSIGNED NOT NULL DEFAULT 0,
    moderated_by INT UNSIGNED NULL COMMENT '管理员处理人',
    moderated_at DATETIME NULL,
    moderation_reason VARCHAR(300) NULL,
    CONSTRAINT uq_reviews_order_item UNIQUE (order_item_id),
    KEY ix_reviews_active_time (is_deleted, created_at),
    CONSTRAINT fk_reviews_order_item FOREIGN KEY (order_item_id) REFERENCES order_items (order_item_id),
    CONSTRAINT fk_reviews_moderator FOREIGN KEY (moderated_by) REFERENCES users (user_id),
    CONSTRAINT ck_reviews_rating CHECK (rating BETWEEN 1 AND 10),
    CONSTRAINT ck_reviews_anonymous CHECK (anonymous_flag IN (0, 1)),
    CONSTRAINT ck_reviews_deleted CHECK (is_deleted IN (0, 1))
) ENGINE=InnoDB;

CREATE TABLE review_images (
    image_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    review_id INT UNSIGNED NOT NULL,
    image_path VARCHAR(200) NOT NULL,
    sort_order TINYINT UNSIGNED NOT NULL,
    CONSTRAINT uq_review_images_slot UNIQUE (review_id, sort_order),
    CONSTRAINT fk_review_images_review FOREIGN KEY (review_id) REFERENCES reviews (review_id),
    CONSTRAINT ck_review_images_slot CHECK (sort_order BETWEEN 0 AND 2)
) ENGINE=InnoDB;

CREATE TABLE favorites (
    favorite_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    food_id INT UNSIGNED NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_favorites_user_food UNIQUE (user_id, food_id),
    CONSTRAINT fk_favorites_user FOREIGN KEY (user_id) REFERENCES users (user_id),
    CONSTRAINT fk_favorites_food FOREIGN KEY (food_id) REFERENCES foods (food_id)
) ENGINE=InnoDB;

CREATE TABLE review_likes (
    like_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    review_id INT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_review_likes_review_user UNIQUE (review_id, user_id),
    CONSTRAINT fk_review_likes_review FOREIGN KEY (review_id) REFERENCES reviews (review_id),
    CONSTRAINT fk_review_likes_user FOREIGN KEY (user_id) REFERENCES users (user_id)
) ENGINE=InnoDB;

CREATE VIEW v_active_orders AS
SELECT order_id, order_no, user_id, merchant_id, ordered_at, delivery_fee, discount, paid_amount
FROM orders
WHERE is_deleted = 0;

CREATE VIEW v_valid_reviews AS
SELECT r.review_id, r.order_item_id, i.food_id, o.order_id, o.user_id,
       o.merchant_id, m.platform_id, r.rating, r.content, r.anonymous_flag,
       r.created_at, r.updated_at
FROM reviews AS r
JOIN order_items AS i ON i.order_item_id = r.order_item_id
JOIN v_active_orders AS o ON o.order_id = i.order_id
JOIN merchants AS m ON m.merchant_id = o.merchant_id
WHERE r.is_deleted = 0;

DELIMITER $$

CREATE TRIGGER users_before_update
BEFORE UPDATE ON users FOR EACH ROW
BEGIN
    IF NEW.username <> OLD.username THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Username cannot be changed';
    END IF;
END$$

CREATE TRIGGER foods_before_update
BEFORE UPDATE ON foods FOR EACH ROW
BEGIN
    IF NEW.merchant_id <> OLD.merchant_id THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A food cannot move to another merchant';
    END IF;
END$$

CREATE TRIGGER orders_before_insert
BEFORE INSERT ON orders FOR EACH ROW
BEGIN
    IF CHAR_LENGTH(TRIM(NEW.order_no)) = 0 OR NEW.ordered_at > CURRENT_TIMESTAMP THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid order number or future order time';
    END IF;
END$$

CREATE TRIGGER orders_before_update
BEFORE UPDATE ON orders FOR EACH ROW
BEGIN
    IF NEW.ordered_at > CURRENT_TIMESTAMP THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Order time cannot be in the future';
    END IF;
    IF NEW.order_no <> OLD.order_no OR NEW.user_id <> OLD.user_id
       OR NEW.merchant_id <> OLD.merchant_id THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Order identity cannot be changed';
    END IF;
END$$

CREATE TRIGGER orders_before_delete
BEFORE DELETE ON orders FOR EACH ROW
BEGIN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Set orders.is_deleted instead';
END$$

CREATE TRIGGER order_items_before_insert
BEFORE INSERT ON order_items FOR EACH ROW
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM orders AS o JOIN foods AS f ON f.merchant_id = o.merchant_id
        WHERE o.order_id = NEW.order_id AND f.food_id = NEW.food_id
    ) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Food must belong to the order merchant';
    END IF;
END$$

CREATE TRIGGER order_items_before_update
BEFORE UPDATE ON order_items FOR EACH ROW
BEGIN
    IF NEW.order_id <> OLD.order_id OR NEW.food_id <> OLD.food_id THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Order item identity cannot be changed';
    END IF;
END$$

CREATE TRIGGER reviews_before_insert
BEFORE INSERT ON reviews FOR EACH ROW
BEGIN
    IF NEW.moderated_by IS NOT NULL OR NEW.moderated_at IS NOT NULL OR NEW.moderation_reason IS NOT NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Moderation is an update to an existing review';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM order_items AS i
        JOIN v_active_orders AS o ON o.order_id = i.order_id
        JOIN users AS u ON u.user_id = o.user_id
        WHERE i.order_item_id = NEW.order_item_id AND u.role = 0 AND u.account_status = 0
    ) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Review requires an active student order';
    END IF;
END$$

CREATE TRIGGER reviews_before_update
BEFORE UPDATE ON reviews FOR EACH ROW
BEGIN
    IF NEW.order_item_id <> OLD.order_item_id OR NEW.created_at <> OLD.created_at THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Review item and creation time cannot be changed';
    END IF;
    IF NEW.moderated_by IS NOT NULL THEN
        IF NEW.is_deleted <> 1 OR NEW.moderated_at IS NULL OR NOT EXISTS (
            SELECT 1 FROM users WHERE user_id = NEW.moderated_by AND role = 1
        ) THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Moderation requires a deleted review and an administrator';
        END IF;
    ELSEIF NEW.moderated_at IS NOT NULL OR NEW.moderation_reason IS NOT NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Moderation record requires an administrator';
    END IF;
END$$

CREATE TRIGGER reviews_before_delete
BEFORE DELETE ON reviews FOR EACH ROW
BEGIN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Set reviews.is_deleted instead';
END$$

-- 完整订单写入接口。p_order_id 传 NULL 新建，传原订单 ID 编辑。
-- p_items 是最终明细数组，同食品同成交价的数量合并。
-- 独立 CALL，由本过程开启和结束事务。
CREATE PROCEDURE save_order (
    IN p_order_id INT UNSIGNED,
    IN p_user_id INT UNSIGNED,
    IN p_merchant_id INT UNSIGNED,
    IN p_order_no VARCHAR(32),
    IN p_ordered_at DATETIME,
    IN p_delivery_fee DECIMAL(14,6),
    IN p_discount DECIMAL(14,6),
    IN p_items JSON,
    OUT p_saved_id INT UNSIGNED
)
BEGIN
    DECLARE v_order_id INT UNSIGNED;
    DECLARE v_user_id INT UNSIGNED;
    DECLARE v_merchant_id INT UNSIGNED;
    DECLARE v_order_no VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
    DECLARE v_paid DECIMAL(20,2);
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        DROP TEMPORARY TABLE IF EXISTS tmp_save_order_items;
        SET p_saved_id = NULL;
        RESIGNAL;
    END;

    SET p_saved_id = NULL;
    START TRANSACTION;

    SELECT user_id INTO v_user_id FROM users
    WHERE user_id = p_user_id AND role = 0 AND account_status = 0 FOR SHARE;
    IF v_user_id IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Order requires an enabled student';
    END IF;

    IF p_ordered_at IS NULL OR p_ordered_at > CURRENT_TIMESTAMP
       OR p_delivery_fee IS NULL OR p_delivery_fee NOT BETWEEN 0 AND 999.99
       OR p_discount IS NULL OR p_discount NOT BETWEEN 0 AND 999.99
       OR p_delivery_fee <> ROUND(p_delivery_fee, 2) OR p_discount <> ROUND(p_discount, 2)
       OR p_merchant_id IS NULL OR p_order_no IS NULL OR CHAR_LENGTH(TRIM(p_order_no)) = 0
       OR p_items IS NULL OR JSON_TYPE(p_items) <> 'ARRAY' OR JSON_LENGTH(p_items) = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid order header or empty item array';
    END IF;

    IF p_order_id IS NULL THEN
        SELECT m.merchant_id INTO v_merchant_id
        FROM merchants AS m JOIN platforms AS p ON p.platform_id = m.platform_id
        WHERE m.merchant_id = p_merchant_id AND m.business_status = 0 AND p.is_disabled = 0
        FOR SHARE;
        IF v_merchant_id IS NULL THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Merchant or platform is unavailable';
        END IF;
    ELSE
        SELECT order_id, merchant_id, order_no INTO v_order_id, v_merchant_id, v_order_no
        FROM orders WHERE order_id = p_order_id AND user_id = p_user_id AND is_deleted = 0
        FOR UPDATE;
        IF v_order_id IS NULL OR v_merchant_id <> p_merchant_id
           OR v_order_no <> (p_order_no COLLATE utf8mb4_0900_bin) THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Active owned order with matching identity required';
        END IF;
    END IF;

    CREATE TEMPORARY TABLE tmp_save_order_items (
        food_id INT UNSIGNED NOT NULL,
        quantity DECIMAL(20,6) NOT NULL,
        unit_price DECIMAL(14,6) NOT NULL
    ) ENGINE=InnoDB;

    INSERT INTO tmp_save_order_items (food_id, quantity, unit_price)
    SELECT item.food_id, item.quantity, item.unit_price
    FROM JSON_TABLE(p_items, '$[*]' COLUMNS (
        food_id INT UNSIGNED PATH '$.food_id' ERROR ON EMPTY ERROR ON ERROR,
        quantity DECIMAL(20,6) PATH '$.quantity' ERROR ON EMPTY ERROR ON ERROR,
        unit_price DECIMAL(14,6) PATH '$.unit_price' ERROR ON EMPTY ERROR ON ERROR
    )) AS item;

    IF EXISTS (
        SELECT 1 FROM tmp_save_order_items AS i
        LEFT JOIN foods AS f ON f.food_id = i.food_id
        WHERE f.food_id IS NULL OR f.merchant_id <> p_merchant_id
           OR i.quantity NOT BETWEEN 1 AND 99 OR i.quantity <> FLOOR(i.quantity)
           OR i.unit_price NOT BETWEEN 0.01 AND 9999.99 OR i.unit_price <> ROUND(i.unit_price, 2)
    ) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid food, quantity or unit price';
    END IF;

    IF EXISTS (
        SELECT 1 FROM tmp_save_order_items GROUP BY food_id
        HAVING SUM(quantity) > 99 OR MIN(unit_price) <> MAX(unit_price)
    ) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Combined quantity exceeds 99 or unit prices conflict';
    END IF;

    SELECT SUM(quantity * unit_price) + p_delivery_fee - p_discount INTO v_paid
    FROM tmp_save_order_items;
    IF v_paid NOT BETWEEN 0.00 AND 99999.99 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Calculated payment is outside the allowed range';
    END IF;

    IF p_order_id IS NULL THEN
        INSERT INTO orders (order_no, user_id, merchant_id, ordered_at, delivery_fee, discount, paid_amount)
        VALUES (p_order_no, p_user_id, p_merchant_id, p_ordered_at, p_delivery_fee, p_discount, v_paid);
        SET v_order_id = LAST_INSERT_ID();
    ELSE
        -- 已评价的明细受外键保护。删除它会使本次编辑整体回滚。
        DELETE FROM order_items
        WHERE order_id = v_order_id
          AND food_id NOT IN (SELECT food_id FROM tmp_save_order_items);
        UPDATE orders
        SET ordered_at = p_ordered_at, delivery_fee = p_delivery_fee,
            discount = p_discount, paid_amount = v_paid
        WHERE order_id = v_order_id;
    END IF;

    INSERT INTO order_items (order_id, food_id, quantity, unit_price)
    SELECT v_order_id, merged.food_id, merged.total_quantity, merged.line_price
    FROM (
        SELECT food_id, SUM(quantity) AS total_quantity, MIN(unit_price) AS line_price
        FROM tmp_save_order_items GROUP BY food_id
    ) AS merged
    ON DUPLICATE KEY UPDATE quantity = merged.total_quantity, unit_price = merged.line_price;

    DROP TEMPORARY TABLE tmp_save_order_items;
    COMMIT;
    SET p_saved_id = v_order_id;
END$$
DELIMITER ;
