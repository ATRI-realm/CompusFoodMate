-- 升级已有数据库。新建数据库已采用新版 01_schema.sql。
USE takeaway_reviews;

SET @remove_campus = IF(
    EXISTS (SELECT 1 FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'campus'),
    'ALTER TABLE users DROP CHECK ck_users_campus, DROP COLUMN campus',
    'DO 0'
);
PREPARE remove_campus FROM @remove_campus;
EXECUTE remove_campus;
DEALLOCATE PREPARE remove_campus;
