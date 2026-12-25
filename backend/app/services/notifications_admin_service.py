import os
import uuid
from datetime import datetime

from fastapi import HTTPException, Request, UploadFile
from sqlalchemy import and_, delete, func, insert, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import AdminPrincipal
from app.core.time_utils import serialize_utc_datetime, utcnow
from app.models.notification import (
    Notification,
    NotificationEmailDelivery,
    NotificationReadReceipt,
    NotificationRecipient,
)
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.schemas.notification import (
    NotificationCreateRequest,
    NotificationPreviewRequest,
    NotificationUpdateRequest,
)
from app.schemas.notification_content import content_to_json, load_notification_content
from app.services.admin_app_user_service import (
    load_admin_web_bound_user_ids,
    load_user_identities_by_user,
)
from app.services.admin_audit_service import write_admin_audit
from app.services.notification_email_service import (
    attach_email_summaries,
    channel_uses_email,
    count_email_recipients,
    queue_notification_email,
    require_email_capability,
)
from app.services.storage_backend import compress_image, get_notification_images_storage
from app.services.streaming_upload_handler import stream_to_temp

STATUS_SCHEDULED = "scheduled"
STATUS_SENT = "sent"
STATUS_REVOKED = "revoked"
NOTIFICATION_IMAGE_MAX_BYTES = 5 * 1024 * 1024
IDENTITY_PRIORITY = {
    "email": 0,
    "github": 1,
    "wechat": 2,
    "wechat_web": 3,
    "password": 4,
}


def _require_future_schedule(scheduled_at: datetime | None) -> None:
    if scheduled_at is not None and scheduled_at <= utcnow():
        raise HTTPException(422, "定时发送时间必须晚于当前时间")


def eligible_user_condition():
    return and_(
        User.lifecycle_status == "active",
        User.is_banned.is_(False),
        User.deleted_at.is_(None),
    )


async def eligible_user_count(db: AsyncSession) -> int:
    value = await db.scalar(
        select(func.count()).select_from(User).where(eligible_user_condition())
    )
    return int(value or 0)


async def eligible_user_ids(
    db: AsyncSession, recipient_ids: list[int], *, lock: bool = False
) -> list[int]:
    if not recipient_ids:
        return []
    statement = (
        select(User.id)
        .where(User.id.in_(recipient_ids), eligible_user_condition())
        .order_by(User.id)
    )
    if lock:
        statement = statement.with_for_update()
    result = await db.execute(statement)
    return list(result.scalars())


def _admin_dict(notification: Notification, *, include_content: bool = False) -> dict:
    item = {
        "id": notification.id,
        "title": notification.title,
        "body": notification.body,
        "audience": notification.audience,
        "status": notification.status or STATUS_SENT,
        "sent_at": notification.sent_at,
        "scheduled_at": notification.scheduled_at,
        "updated_at": notification.updated_at,
        "revoked_at": notification.revoked_at,
        "recipient_count": notification.recipient_count,
        "created_by": notification.created_by,
        "channel": notification.channel,
        "email_recipient_count": notification.email_recipient_count,
    }
    if include_content:
        item["content"] = load_notification_content(notification.content_json)
    return item


async def list_notifications(
    db: AsyncSession, page: int, page_size: int
) -> tuple[list[dict], int]:
    total = await db.scalar(select(func.count()).select_from(Notification))
    rows = await db.execute(
        select(Notification)
        .order_by(Notification.sent_at.desc(), Notification.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    items = [_admin_dict(row) for row in rows.scalars()]
    await attach_email_summaries(db, items)
    return items, int(total or 0)


async def get_notification(db: AsyncSession, notification_id: int) -> dict:
    notification = await db.get(Notification, notification_id)
    if notification is None:
        raise HTTPException(404, "通知不存在")
    result = _admin_dict(notification, include_content=True)
    if notification.audience == "selected":
        if notification.channel == "email" and notification.status in (
            STATUS_SENT,
            STATUS_REVOKED,
        ):
            result["recipients"] = await _email_delivery_recipients(
                db, notification.id
            )
        else:
            result["recipients"] = await _notification_recipients(
                db, notification.id
            )
    if channel_uses_email(result["channel"]):
        result["email_recipients"] = await _notification_email_recipients(
            db, notification.id
        )
    await attach_email_summaries(db, [result])
    return result


async def _notification_users(
    db: AsyncSession, user_ids: list[int]
) -> dict[int, User]:
    if not user_ids:
        return {}
    users = (await db.execute(select(User).where(User.id.in_(user_ids)))).scalars()
    return {user.id: user for user in users}


async def _notification_recipients(
    db: AsyncSession, notification_id: int
) -> list[dict]:
    users = list(
        (
            await db.execute(
                select(User)
                .join(
                    NotificationRecipient,
                    NotificationRecipient.user_id == User.id,
                )
                .where(NotificationRecipient.notification_id == notification_id)
                .order_by(User.id)
            )
        ).scalars()
    )
    ids = [user.id for user in users]
    identities = await load_user_identities_by_user(db, ids)
    admin_bound_ids = await load_admin_web_bound_user_ids(db, ids)
    return [
        {
            "id": user.id,
            "nickname": user.nickname,
            "identifier": _identifier(user, identities.get(user.id, []), admin_bound_ids),
        }
        for user in users
    ]


async def _email_delivery_recipients(
    db: AsyncSession, notification_id: int
) -> list[dict]:
    deliveries = list(
        (
            await db.execute(
                select(NotificationEmailDelivery)
                .where(NotificationEmailDelivery.notification_id == notification_id)
                .order_by(NotificationEmailDelivery.id)
            )
        ).scalars()
    )
    users = await _notification_users(
        db, [delivery.user_id for delivery in deliveries]
    )
    return [
        {
            "id": delivery.user_id,
            "nickname": users[delivery.user_id].nickname
            if delivery.user_id in users
            else None,
            "identifier": delivery.email,
        }
        for delivery in deliveries
    ]


async def _notification_email_recipients(
    db: AsyncSession, notification_id: int
) -> list[dict]:
    deliveries = list(
        (
            await db.execute(
                select(NotificationEmailDelivery)
                .where(NotificationEmailDelivery.notification_id == notification_id)
                .order_by(NotificationEmailDelivery.id)
            )
        ).scalars()
    )
    user_ids = [delivery.user_id for delivery in deliveries]
    users = await _notification_users(db, user_ids)
    identities = await load_user_identities_by_user(db, user_ids)
    admin_bound_ids = await load_admin_web_bound_user_ids(db, user_ids)
    return [
        {
            "user_id": delivery.user_id,
            "nickname": users[delivery.user_id].nickname
            if delivery.user_id in users
            else None,
            "email": delivery.email,
            "current_identifier": _identifier(
                users[delivery.user_id],
                identities.get(delivery.user_id, []),
                admin_bound_ids,
            )
            if delivery.user_id in users
            else None,
            "status": delivery.status,
            "attempts": delivery.attempts,
            "sent_at": delivery.sent_at,
            "last_error": delivery.last_error,
        }
        for delivery in deliveries
    ]


async def preview(db: AsyncSession, data: NotificationPreviewRequest) -> dict:
    _require_future_schedule(data.scheduled_at)
    uses_email = channel_uses_email(data.channel)
    if uses_email:
        require_email_capability()
    ids = list(set(data.recipient_ids)) if data.audience == "selected" else None
    email_count = await count_email_recipients(db, ids) if uses_email else 0
    if data.channel == "email" and email_count <= 0:
        raise HTTPException(422, "没有可接收邮件的已验证邮箱收件人")
    if data.audience == "all":
        return {
            "recipient_count": await eligible_user_count(db),
            "email_recipient_count": email_count,
        }
    return {
        "recipient_count": len(await eligible_user_ids(db, ids)),
        "email_recipient_count": email_count,
    }


def _keyword_condition(keyword: str):
    pattern = f"%{keyword}%"
    identity_match = (
        select(UserAuthIdentity.id)
        .where(
            UserAuthIdentity.user_id == User.id,
            UserAuthIdentity.subject.ilike(pattern),
        )
        .exists()
    )
    return or_(
        User.openid.ilike(pattern),
        User.nickname.ilike(pattern),
        identity_match,
    )


def _identifier(
    user: User,
    identities: list[UserAuthIdentity],
    admin_bound_ids: set[int],
) -> str:
    if identities:
        identity = min(
            identities,
            key=lambda item: IDENTITY_PRIORITY.get(item.provider, len(IDENTITY_PRIORITY)),
        )
        if identity.provider == "email":
            return identity.subject
        return f"{identity.provider}:{identity.subject}"
    if user.id in admin_bound_ids:
        return "管理员关联账号"
    if user.openid:
        return f"wechat:{user.openid}"
    return "未绑定登录身份"


async def search_recipients(
    db: AsyncSession, keyword: str | None, page: int, page_size: int
) -> tuple[list[dict], int]:
    conditions = [eligible_user_condition()]
    if keyword and keyword.strip():
        conditions.append(_keyword_condition(keyword.strip()))
    total = await db.scalar(select(func.count()).select_from(User).where(*conditions))
    users = list(
        (
            await db.execute(
                select(User)
                .where(*conditions)
                .order_by(User.created_at.desc(), User.id.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ).scalars()
    )
    ids = [user.id for user in users]
    identities = await load_user_identities_by_user(db, ids)
    admin_bound_ids = await load_admin_web_bound_user_ids(db, ids)
    items = [
        {
            "id": user.id,
            "nickname": user.nickname,
            "identifier": _identifier(user, identities.get(user.id, []), admin_bound_ids),
        }
        for user in users
    ]
    return items, int(total or 0)


async def _insert_idempotent(
    db: AsyncSession,
    data: NotificationCreateRequest,
    operator: AdminPrincipal,
    recipient_count: int,
):
    scheduled = data.scheduled_at is not None
    values = {
        "title": data.title,
        "body": data.body,
        "content_json": content_to_json(data.content),
        "audience": data.audience,
        "status": STATUS_SCHEDULED if scheduled else STATUS_SENT,
        "sent_at": data.scheduled_at if scheduled else utcnow(),
        "scheduled_at": data.scheduled_at,
        "updated_at": None,
        "revoked_at": None,
        "recipient_count": recipient_count,
        "created_by": operator.id,
        "request_id": str(data.request_id),
        "channel": data.channel,
    }
    factory = pg_insert if db.bind.dialect.name == "postgresql" else sqlite_insert
    inserted_id = await db.scalar(
        factory(Notification)
        .values(values)
        .on_conflict_do_nothing(index_elements=["created_by", "request_id"])
        .returning(Notification.id)
    )
    return values, inserted_id


async def _matching_existing(
    db: AsyncSession, data: NotificationCreateRequest, operator: AdminPrincipal
) -> Notification | None:
    existing = await db.scalar(
        select(Notification).where(
            Notification.created_by == operator.id,
            Notification.request_id == str(data.request_id),
        )
    )
    if existing is None:
        return None
    same_payload = (
        existing.title == data.title
        and existing.body == data.body
        and existing.content_json == content_to_json(data.content)
        and existing.audience == data.audience
        and existing.channel == data.channel
        and existing.scheduled_at == data.scheduled_at
    )
    if same_payload and data.audience == "selected":
        stored = set(
            (
                await db.execute(
                    select(NotificationRecipient.user_id).where(
                        NotificationRecipient.notification_id == existing.id
                    )
                )
            ).scalars()
        )
        same_payload = stored == set(data.recipient_ids)
    if not same_payload:
        raise HTTPException(409, "同一 request_id 的通知内容不一致")
    return existing


async def _resolve_recipients(
    db: AsyncSession, data: NotificationPreviewRequest
) -> tuple[list[int], int]:
    recipient_ids = list(set(data.recipient_ids)) if data.audience == "selected" else []
    if data.audience == "selected":
        eligible_ids = await eligible_user_ids(db, recipient_ids)
        if len(eligible_ids) != len(recipient_ids):
            raise HTTPException(422, "部分定向收件人不存在或当前不可接收通知")
        return eligible_ids, len(eligible_ids)
    return [], await eligible_user_count(db)


async def send_notification(
    db: AsyncSession,
    data: NotificationCreateRequest,
    operator: AdminPrincipal,
    request: Request | None = None,
) -> dict:
    existing = await _matching_existing(db, data, operator)
    if existing is not None:
        return await get_notification(db, existing.id)
    _require_future_schedule(data.scheduled_at)
    uses_email = channel_uses_email(data.channel)
    if uses_email:
        require_email_capability()
    scheduled = data.scheduled_at is not None
    eligible_ids, recipient_count = await _resolve_recipients(db, data)
    email_ids = eligible_ids if data.audience == "selected" else None
    email_count_preview = (
        await count_email_recipients(db, email_ids) if uses_email else 0
    )
    if data.channel == "email":
        if email_count_preview <= 0:
            raise HTTPException(422, "没有可接收邮件的已验证邮箱收件人")
        recipient_count = email_count_preview
    values, inserted_id = await _insert_idempotent(db, data, operator, recipient_count)
    if inserted_id is None:
        existing = await _matching_existing(db, data, operator)
        if existing is None:
            raise HTTPException(409, "通知请求正在处理，请使用同一 request_id 重试")
        return await get_notification(db, existing.id)
    if data.audience == "selected" and eligible_ids:
        await db.execute(
            insert(NotificationRecipient),
            [
                {"notification_id": inserted_id, "user_id": user_id}
                for user_id in eligible_ids
            ],
        )
    email_count = 0
    if uses_email and not scheduled:
        email_count = await queue_notification_email(
            db, inserted_id, email_ids
        )
    if data.channel == "email" and not scheduled and email_count != recipient_count:
        recipient_count = email_count
        await db.execute(
            update(Notification)
            .where(Notification.id == inserted_id)
            .values(recipient_count=recipient_count)
        )
    await write_admin_audit(
        db,
        operator,
        "notification.schedule" if scheduled else "notification.send",
        "notification",
        inserted_id,
        detail={
            "audience": data.audience,
            "recipient_count": recipient_count,
            "request_id": str(data.request_id),
            "channel": data.channel,
            "email_recipient_count": email_count,
            "status": values["status"],
            **(
                {"scheduled_at": serialize_utc_datetime(data.scheduled_at)}
                if data.scheduled_at is not None
                else {}
            ),
        },
        request=request,
    )
    return await get_notification(db, inserted_id)


async def _locked_notification(
    db: AsyncSession, notification_id: int
) -> Notification:
    notification = await db.scalar(
        select(Notification)
        .where(Notification.id == notification_id)
        .with_for_update()
    )
    if notification is None:
        raise HTTPException(404, "通知不存在")
    return notification


async def _replace_recipients(
    db: AsyncSession, notification_id: int, eligible_ids: list[int]
) -> None:
    await db.execute(
        delete(NotificationRecipient).where(
            NotificationRecipient.notification_id == notification_id
        )
    )
    if eligible_ids:
        await db.execute(
            insert(NotificationRecipient),
            [
                {"notification_id": notification_id, "user_id": user_id}
                for user_id in eligible_ids
            ],
        )


async def update_scheduled_notification(
    db: AsyncSession,
    notification_id: int,
    data: NotificationUpdateRequest,
    operator: AdminPrincipal,
    request: Request | None = None,
) -> dict:
    notification = await _locked_notification(db, notification_id)
    if notification.status != STATUS_SCHEDULED:
        raise HTTPException(409, "仅待发送的定时通知可以编辑")
    if data.scheduled_at is None:
        raise HTTPException(422, "定时发送时间不能为空")
    _require_future_schedule(data.scheduled_at)
    uses_email = channel_uses_email(data.channel)
    if uses_email:
        require_email_capability()
    eligible_ids, recipient_count = await _resolve_recipients(db, data)
    email_ids = eligible_ids if data.audience == "selected" else None
    email_count = await count_email_recipients(db, email_ids) if uses_email else 0
    if data.channel == "email":
        if email_count <= 0:
            raise HTTPException(422, "没有可接收邮件的已验证邮箱收件人")
        recipient_count = email_count
    notification.title = data.title
    notification.body = data.body
    notification.content_json = content_to_json(data.content)
    notification.audience = data.audience
    notification.scheduled_at = data.scheduled_at
    notification.sent_at = data.scheduled_at
    notification.channel = data.channel
    notification.recipient_count = recipient_count
    notification.updated_at = utcnow()
    await db.flush()
    if data.audience == "selected":
        await _replace_recipients(db, notification.id, eligible_ids)
    else:
        await _replace_recipients(db, notification.id, [])
    await write_admin_audit(
        db,
        operator,
        "notification.update",
        "notification",
        notification.id,
        detail={
            "audience": data.audience,
            "recipient_count": recipient_count,
            "channel": data.channel,
            "email_recipient_count": email_count,
            "scheduled_at": serialize_utc_datetime(data.scheduled_at),
        },
        request=request,
    )
    return await get_notification(db, notification.id)


async def delete_scheduled_notification(
    db: AsyncSession,
    notification_id: int,
    operator: AdminPrincipal,
    request: Request | None = None,
) -> dict:
    notification = await _locked_notification(db, notification_id)
    if notification.status != STATUS_SCHEDULED:
        raise HTTPException(409, "仅待发送的定时通知可以删除")
    detail = {
        "title": notification.title,
        "scheduled_at": (
            serialize_utc_datetime(notification.scheduled_at)
            if notification.scheduled_at is not None
            else None
        ),
        "audience": notification.audience,
    }
    await write_admin_audit(
        db,
        operator,
        "notification.delete",
        "notification",
        notification.id,
        detail=detail,
        request=request,
    )
    await db.execute(
        delete(NotificationRecipient).where(
            NotificationRecipient.notification_id == notification_id
        )
    )
    await db.execute(
        delete(NotificationReadReceipt).where(
            NotificationReadReceipt.notification_id == notification_id
        )
    )
    await db.execute(
        delete(NotificationEmailDelivery).where(
            NotificationEmailDelivery.notification_id == notification_id
        )
    )
    await db.delete(notification)
    await db.flush()
    return {"id": notification_id, "deleted": True}


async def revoke_notification(
    db: AsyncSession,
    notification_id: int,
    operator: AdminPrincipal,
    request: Request | None = None,
) -> dict:
    notification = await _locked_notification(db, notification_id)
    if notification.status == STATUS_SCHEDULED:
        raise HTTPException(409, "定时通知尚未发送，请直接删除")
    if notification.status == STATUS_REVOKED:
        return await get_notification(db, notification.id)
    now = utcnow()
    notification.status = STATUS_REVOKED
    notification.revoked_at = now
    notification.updated_at = now
    await db.execute(
        update(NotificationEmailDelivery)
        .where(
            NotificationEmailDelivery.notification_id == notification.id,
            NotificationEmailDelivery.status == "pending",
        )
        .values(status="skipped", last_error="通知已撤回")
    )
    await db.flush()
    await write_admin_audit(
        db,
        operator,
        "notification.revoke",
        "notification",
        notification.id,
        detail={
            "title": notification.title,
            "audience": notification.audience,
            "recipient_count": notification.recipient_count,
        },
        request=request,
    )
    return await get_notification(db, notification.id)


async def store_notification_image(file: UploadFile) -> dict:
    content_type = (file.content_type or "").lower()
    if content_type and not content_type.startswith("image/"):
        raise HTTPException(400, "仅支持图片文件")
    filename = file.filename or "notification-image.png"
    suffix = os.path.splitext(filename)[1] or ".png"
    try:
        temp = await stream_to_temp(
            file, max_size=NOTIFICATION_IMAGE_MAX_BYTES, suffix=suffix
        )
    except ValueError as error:
        raise HTTPException(413, str(error)) from error
    try:
        if temp.size == 0:
            raise HTTPException(400, "图片内容为空")
        with open(temp.path, "rb") as handle:
            data = handle.read(NOTIFICATION_IMAGE_MAX_BYTES + 1)
        compressed = compress_image(data)
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(422, "图片格式无效或尺寸过大") from error
    finally:
        temp.close()
    if compressed.startswith(b"\x89PNG\r\n\x1a\n"):
        extension = ".png"
    elif compressed.startswith(b"RIFF") and compressed[8:12] == b"WEBP":
        extension = ".webp"
    else:
        extension = ".jpg"
    storage = get_notification_images_storage()
    url = await storage.upload(f"{uuid.uuid4().hex}{extension}", compressed)
    return {"url": url}
