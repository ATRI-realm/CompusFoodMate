import argparse
import getpass
from contextlib import contextmanager

from pydantic import ValidationError
from pymysql import MySQLError

from .auth import Registration, new_password
from .core import get_db


def main():
    parser = argparse.ArgumentParser(description="在已初始化的数据库中创建管理员")
    parser.add_argument("username")
    parser.add_argument("nickname")
    args = parser.parse_args()
    password = getpass.getpass("新管理员密码: ")
    if password != getpass.getpass("重复密码: "):
        parser.error("两次密码不一致")
    try:
        account = Registration(**vars(args), password=password)
    except ValidationError:
        parser.error("请输入符合格式的用户名、昵称和密码")
    digest, salt = new_password(account.password)
    try:
        with contextmanager(get_db)() as db:
            db.insert(
                """INSERT INTO users(username,password_hash,password_salt,nickname,role)
                   VALUES (%s,%s,%s,%s,1)""",
                (account.username, digest, salt, account.nickname),
            )
    except MySQLError as exc:
        parser.error(f"创建失败，MySQL 错误号 {exc.args[0]}")
    print("管理员已创建")


if __name__ == "__main__":
    main()
