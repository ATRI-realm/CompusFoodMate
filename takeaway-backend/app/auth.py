import hashlib
import hmac
import secrets
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import StringConstraints

from .core import Db, Model, SESSION_HOURS, fail, now_local

router = APIRouter(tags=["账号"])
bearer = HTTPBearer(auto_error=False)
Credentials = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
Username = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_]{4,20}$")]
Password = Annotated[str, StringConstraints(min_length=6, max_length=128)]
Nickname = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=20)]
USER_COLUMNS = "user_id, username, nickname, role, account_status, registered_at"


class Login(Model):
    username: Username
    password: Password


class Registration(Login):
    nickname: Nickname


class ProfileChange(Model):
    nickname: Nickname


class PasswordChange(Model):
    old_password: Password
    new_password: Password


def password_digest(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), 600_000).hex()


def new_password(password):
    salt = secrets.token_hex(16)
    return password_digest(password, salt), salt


def token_digest(token):
    return hashlib.sha256(token.encode("utf-8")).digest()


def actor(db: Db, credentials: Credentials):
    if credentials is None or len(credentials.credentials) > 100:
        fail(401, "请先登录")
    result = db.one(
        """SELECT u.user_id, u.username, u.nickname, u.role, u.account_status, u.registered_at
           FROM auth_sessions AS s JOIN users AS u ON u.user_id=s.user_id
           WHERE s.token_hash=%s AND s.expires_at>CURRENT_TIMESTAMP""",
        (token_digest(credentials.credentials),),
    )
    if not result:
        fail(401, "会话无效或已过期")
    if result["account_status"]:
        fail(403, "账号已被禁用")
    return result


Actor = Annotated[dict, Depends(actor)]


def student(user: Actor):
    if user["role"] != 0:
        fail(403, "请使用学生账号")
    return user


def administrator(user: Actor):
    if user["role"] != 1:
        fail(403, "需要管理员权限")
    return user


Student = Annotated[dict, Depends(student)]
Admin = Annotated[dict, Depends(administrator)]


def lock_actor(db, user):
    live = db.one("SELECT role, account_status FROM users WHERE user_id=%s FOR SHARE", (user["user_id"],))
    if not live or live["account_status"] or live["role"] != user["role"]:
        fail(403, "账号状态或权限已变化")


@router.post("/auth/register", status_code=201, summary="注册学生账号")
def register(data: Registration, db: Db):
    digest, salt = new_password(data.password)
    user_id = db.insert(
        """INSERT INTO users(username,password_hash,password_salt,nickname)
           VALUES (%s,%s,%s,%s)""",
        (data.username, digest, salt, data.nickname),
    )
    return db.one(f"SELECT {USER_COLUMNS} FROM users WHERE user_id=%s", (user_id,))


@router.post("/auth/login", summary="登录并获得 Bearer 会话")
def login(data: Login, db: Db, response: Response):
    user = db.one(
        f"SELECT {USER_COLUMNS}, password_hash, password_salt FROM users WHERE username=%s",
        (data.username,),
    )
    salt = user["password_salt"] if user else "00" * 16
    candidate = password_digest(data.password, salt)
    if not user or not hmac.compare_digest(candidate, user["password_hash"]):
        fail(401, "用户名或密码错误")
    if user["account_status"]:
        fail(403, "账号已被禁用")
    token = secrets.token_urlsafe(32)
    expires_at = now_local() + timedelta(hours=SESSION_HOURS)
    with db.transaction():
        live = db.one(
            "SELECT account_status, password_hash FROM users WHERE user_id=%s FOR UPDATE",
            (user["user_id"],),
        )
        if live is None or not hmac.compare_digest(candidate, live["password_hash"]):
            fail(401, "请重新登录")
        if live["account_status"]:
            fail(403, "账号已被禁用")
        db.execute(
            """DELETE FROM auth_sessions WHERE user_id=%s AND expires_at<=CURRENT_TIMESTAMP""",
            (user["user_id"],),
        )
        db.execute(
            "INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES (%s,%s,%s)",
            (token_digest(token), user["user_id"], expires_at),
        )
    response.headers["Cache-Control"] = "no-store"
    user.pop("password_hash")
    user.pop("password_salt")
    return dict(access_token=token, token_type="bearer", expires_at=expires_at, user=user)


@router.post("/auth/logout", status_code=204, summary="退出并注销当前会话")
def logout(user: Actor, credentials: Credentials, db: Db):
    db.execute("DELETE FROM auth_sessions WHERE token_hash=%s", (token_digest(credentials.credentials),))
    return Response(status_code=204)


@router.get("/users/me", summary="读取个人资料")
def profile(user: Actor):
    return user


@router.patch("/users/me", summary="修改昵称")
def update_profile(data: ProfileChange, user: Actor, db: Db):
    with db.transaction():
        live = db.one("SELECT account_status FROM users WHERE user_id=%s FOR UPDATE", (user["user_id"],))
        if live is None or live["account_status"]:
            fail(403, "账号已被禁用")
        db.update("users", "user_id", user["user_id"], data.model_dump())
        return db.one(f"SELECT {USER_COLUMNS} FROM users WHERE user_id=%s", (user["user_id"],))


@router.put("/users/me/password", status_code=204, summary="修改密码并注销该账号全部会话")
def change_password(data: PasswordChange, user: Actor, db: Db):
    if data.old_password == data.new_password:
        fail(422, "新密码必须不同于原密码")
    with db.transaction():
        saved = db.one(
            "SELECT password_hash,password_salt,account_status FROM users WHERE user_id=%s FOR UPDATE",
            (user["user_id"],),
        )
        if saved["account_status"]:
            fail(403, "账号已被禁用")
        actual = password_digest(data.old_password, saved["password_salt"])
        if not hmac.compare_digest(actual, saved["password_hash"]):
            fail(422, "原密码错误")
        digest, salt = new_password(data.new_password)
        db.execute("UPDATE users SET password_hash=%s,password_salt=%s WHERE user_id=%s",
                   (digest, salt, user["user_id"]))
        db.execute("DELETE FROM auth_sessions WHERE user_id=%s", (user["user_id"],))
    return Response(status_code=204)
