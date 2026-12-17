from contextlib import contextmanager
from io import BytesIO
from pathlib import Path
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, File, Form, Response, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import TypeAdapter, ValidationError

from .auth import Actor, Student, lock_actor
from .core import Db, Id, UPLOAD_DIR, fail
from .orders import owned_order

router = APIRouter(tags=["评价"])
MAX_IMAGE_BYTES = 4 * 1024 * 1024
MAX_IMAGE_PIXELS = 12_000_000
Score = Annotated[str, Form(pattern=r"^(?:[1-9]|10)$")]
BodyText = Annotated[str | None, Form(max_length=300)]
Visibility = Annotated[str, Form(pattern=r"^[01]$")]
UploadImages = Annotated[list[UploadFile] | None, File(description="JPEG/PNG，每张至多 4 MiB")]
KeptImages = TypeAdapter(list[Id])


def encode_images(files):
    if len(files) > 3:
        fail(422, "评价最多附 3 张图片")
    result = []
    for upload in files:
        extension = Path(upload.filename or "").suffix.lower()
        expected_format = {".jpg": "JPEG", ".jpeg": "JPEG", ".png": "PNG"}.get(extension)
        if not expected_format:
            fail(422, "图片扩展名须为 .jpg、.jpeg 或 .png")
        raw = upload.file.read(MAX_IMAGE_BYTES + 1)
        if not raw or len(raw) > MAX_IMAGE_BYTES:
            fail(413, "每张图片大小必须在 4 MiB 以内")
        try:
            with Image.open(BytesIO(raw)) as source:
                if source.format != expected_format or source.width * source.height > MAX_IMAGE_PIXELS:
                    fail(422, "图片须为 JPEG 或 PNG，且不超过 1200 万像素")
                image = ImageOps.exif_transpose(source).convert("RGB")
                image.thumbnail((1920, 1920))
                buffer = BytesIO()
                image.save(buffer, "JPEG", quality=87)
                result.append(buffer.getvalue())
        except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError):
            fail(422, "图片文件无法读取")
    return result


def resolve_upload(relative):
    root = UPLOAD_DIR.resolve()
    file = (root / relative.removeprefix("uploads/")).resolve()
    if not file.is_relative_to(root):
        fail(404, "图片不存在")
    return file


@contextmanager
def rollback_files():
    created = []
    try:
        yield created
    except BaseException:
        for file in created:
            try:
                file.unlink(missing_ok=True)
            except OSError:
                pass
        raise


def attach_images(db, review_id, images, start, created):
    for slot, payload in enumerate(images, start=start):
        relative = f"uploads/reviews/{uuid4().hex}.jpg"
        path = resolve_upload(relative)
        path.parent.mkdir(exist_ok=True, parents=True)
        with path.open("xb") as file:
            created.append(path)
            file.write(payload)
        db.execute(
            "INSERT INTO review_images(review_id,image_path,sort_order) VALUES (%s,%s,%s)",
            (review_id, relative, slot),
        )


def images_for(db, review_ids):
    ids = list(review_ids)
    if not ids:
        return {}
    params = ",".join(["%s"] * len(ids))
    rows = db.all(
        f"""SELECT review_id,image_id,sort_order FROM review_images
            WHERE review_id IN ({params}) ORDER BY review_id,sort_order""",
        ids,
    )
    mapped = {}
    for row in rows:
        key = row.pop("review_id")
        row["url"] = f"/api/reviews/images/{row['image_id']}"
        mapped.setdefault(key, []).append(row)
    return mapped


def with_images(db, reviews):
    images = images_for(db, (r["review_id"] for r in reviews))
    for review in reviews:
        review["images"] = images.get(review["review_id"], [])
    return reviews


def review_ownership(db, review_id, user_id):
    return db.one(
        """SELECT o.order_id FROM reviews r JOIN order_items i USING(order_item_id)
           JOIN orders o USING(order_id)
           WHERE r.review_id=%s AND o.user_id=%s""",
        (review_id, user_id),
    )


def locked_review(db, review_id, user_id):
    match = review_ownership(db, review_id, user_id)
    if not match:
        fail(404, "评价不存在")
    owned_order(db, match["order_id"], user_id, lock=True)
    review = db.one(
        """SELECT review_id,rating,content,anonymous_flag,created_at,updated_at
           FROM reviews WHERE review_id=%s AND is_deleted=0 FOR UPDATE""",
        (review_id,),
    )
    if not review:
        fail(404, "评价不存在")
    return review


def personal_review(db, review_id):
    row = db.one(
        """SELECT review_id,order_item_id,order_id,food_id,rating,content,anonymous_flag,created_at,updated_at
           FROM v_valid_reviews WHERE review_id=%s""",
        (review_id,),
    )
    if not row:
        fail(404, "评价不存在")
    return with_images(db, [row])[0]


@router.post("/orders/{order_id}/items/{item_id}/review", status_code=201, summary="评价本人订单中的食品")
def create_review(
    order_id: Id, item_id: Id, user: Student, db: Db, rating: Score,
    content: BodyText = None, anonymous_flag: Visibility = "0", images: UploadImages = None,
):
    payloads = encode_images(images or [])
    with rollback_files() as created, db.transaction():
        lock_actor(db, user)
        owned_order(db, order_id, user["user_id"], lock=True)
        if not db.one("SELECT 1 FROM order_items WHERE order_id=%s AND order_item_id=%s",
                      (order_id, item_id)):
            fail(404, "订单明细不存在")
        if db.one("SELECT 1 FROM reviews WHERE order_item_id=%s", (item_id,)):
            fail(409, "此订单明细已有评价记录")
        review_id = db.insert(
            """INSERT INTO reviews(order_item_id,rating,content,anonymous_flag) VALUES (%s,%s,%s,%s)""",
            (item_id, int(rating), content or None, int(anonymous_flag)),
        )
        attach_images(db, review_id, payloads, 0, created)
        return personal_review(db, review_id)


@router.get("/reviews/{review_id}", summary="读取本人的有效评价")
def get_own_review(review_id: Id, user: Student, db: Db):
    row = db.one("SELECT 1 FROM v_valid_reviews WHERE review_id=%s AND user_id=%s",
                 (review_id, user["user_id"]))
    if not row:
        fail(404, "评价不存在")
    return personal_review(db, review_id)


@router.patch("/reviews/{review_id}", summary="修改本人的评分、文字、匿名状态或图片")
def edit_review(
    review_id: Id, user: Student, db: Db,
    rating: Annotated[str | None, Form(pattern=r"^(?:[1-9]|10)$")] = None,
    content: BodyText = None,
    clear_content: Annotated[bool, Form()] = False,
    anonymous_flag: Annotated[str | None, Form(pattern=r"^[01]$")] = None,
    keep_image_ids: Annotated[str | None, Form(max_length=120)] = None,
    images: UploadImages = None,
):
    if keep_image_ids is not None:
        try:
            kept = KeptImages.validate_json(keep_image_ids)
        except ValidationError:
            fail(422, "keep_image_ids 必须为图片 ID 的 JSON 数组")
        if len(kept) != len(set(kept)):
            fail(422, "图片 ID 不能重复")
    else:
        kept = None
    if clear_content and content is not None:
        fail(422, "清空文字和填写新文字只能选择一项")
    if all(x is None for x in (rating, content, anonymous_flag, kept)) and not clear_content and not images:
        fail(422, "请提供要修改的内容")

    payloads = encode_images(images or [])
    with rollback_files() as created, db.transaction():
        lock_actor(db, user)
        locked_review(db, review_id, user["user_id"])
        existing = db.all(
            """SELECT image_id,image_path FROM review_images WHERE review_id=%s ORDER BY sort_order""",
            (review_id,),
        )
        by_id = {row["image_id"]: row for row in existing}
        kept = list(by_id) if kept is None else kept
        if set(kept) - by_id.keys():
            fail(422, "只能保留当前评价已有的图片")
        if len(kept) + len(payloads) > 3:
            fail(422, "评价最多附 3 张图片")

        if kept != list(by_id):
            # 先释放旧槽位，再带原 ID 按新顺序写回，支持图片交换位置。
            db.execute("DELETE FROM review_images WHERE review_id=%s", (review_id,))
            for slot, image_id in enumerate(kept):
                db.execute(
                    """INSERT INTO review_images(image_id,review_id,image_path,sort_order)
                       VALUES (%s,%s,%s,%s)""",
                    (image_id, review_id, by_id[image_id]["image_path"], slot),
                )
        else:
            # 现存图片槽位可能因旧版导入留下空位。
            for slot, image_id in enumerate(kept):
                db.execute("UPDATE review_images SET sort_order=%s WHERE image_id=%s", (slot, image_id))
        attach_images(db, review_id, payloads, len(kept), created)
        fields = {}
        if rating is not None:
            fields["rating"] = int(rating)
        if anonymous_flag is not None:
            fields["anonymous_flag"] = int(anonymous_flag)
        if clear_content or content is not None:
            fields["content"] = content or None
        if fields:
            db.update("reviews", "review_id", review_id, fields)
        db.execute("UPDATE reviews SET updated_at=CURRENT_TIMESTAMP WHERE review_id=%s", (review_id,))
        result = personal_review(db, review_id)
    for image_id in by_id.keys() - set(kept):
        relative = by_id[image_id]["image_path"]
        if relative.startswith("uploads/reviews/"):
            try:
                resolve_upload(relative).unlink(missing_ok=True)
            except OSError:
                pass
    return result


@router.delete("/reviews/{review_id}", status_code=204, summary="逻辑删除自己的评价")
def delete_review(review_id: Id, user: Student, db: Db):
    with db.transaction():
        lock_actor(db, user)
        locked_review(db, review_id, user["user_id"])
        db.execute("UPDATE reviews SET is_deleted=1 WHERE review_id=%s", (review_id,))
    return Response(status_code=204)


@router.get("/reviews/images/{image_id}", summary="读取获授权的评价图片")
def review_image(image_id: Id, user: Actor, db: Db):
    row = db.one(
        """SELECT img.image_path,r.is_deleted AS review_deleted,o.is_deleted AS order_deleted,o.user_id
           FROM review_images img JOIN reviews r USING(review_id)
           JOIN order_items i USING(order_item_id) JOIN orders o USING(order_id)
           WHERE img.image_id=%s""",
        (image_id,),
    )
    if not row or ((row["review_deleted"] or row["order_deleted"]) and user["role"] != 1
                   and row["user_id"] != user["user_id"]):
        fail(404, "图片不存在")
    file = resolve_upload(row["image_path"])
    media = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png"}.get(file.suffix.lower())
    if not media or not file.is_file():
        fail(404, "图片不存在")
    return FileResponse(file, media_type=media, headers={"Cache-Control": "private, no-store",
                                                        "X-Content-Type-Options": "nosniff"})
