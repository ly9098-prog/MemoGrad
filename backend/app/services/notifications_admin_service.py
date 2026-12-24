from fastapi import HTTPException, Request
from sqlalchemy import and_, func, insert, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import AdminPrincipal
from app.core.time_utils import utcnow
from app.models.notification import Notification, NotificationRecipient
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.schemas.notification import (
    NotificationCreateRequest,
    NotificationPreviewRequest,
)
from app.services.admin_app_user_service import (
    load_admin_web_bound_user_ids,
    load_user_identities_by_user,
    mask_identity_subject,
)
from app.services.admin_audit_service import write_admin_audit
from app.services.notification_email_service import (
    attach_email_summaries,
    count_email_recipients,
    queue_notification_email,
    require_email_capability,
)


def _eligible():
    return and_(
        User.lifecycle_status == "active",
        User.is_banned.is_(False),
        User.deleted_at.is_(None),
    )


def _admin_dict(notification: Notification) -> dict:
    return {
        "id": notification.id,
        "title": notification.title,
        "body": notification.body,
        "audience": notification.audience,
        "sent_at": notification.sent_at,
        "recipient_count": notification.recipient_count,
        "created_by": notification.created_by,
        "send_email": notification.send_email,
        "email_recipient_count": notification.email_recipient_count,
    }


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
    result = _admin_dict(notification)
    await attach_email_summaries(db, [result])
    return result


async def _eligible_count(db: AsyncSession) -> int:
    value = await db.scalar(select(func.count()).select_from(User).where(_eligible()))
    return int(value or 0)


async def _eligible_ids(db: AsyncSession, recipient_ids: list[int]) -> list[int]:
    if not recipient_ids:
        return []
    result = await db.execute(
        select(User.id)
        .where(User.id.in_(recipient_ids), _eligible())
        .order_by(User.id)
        .with_for_update()
    )
    return list(result.scalars())


async def preview(db: AsyncSession, data: NotificationPreviewRequest) -> dict:
    if data.send_email:
        require_email_capability()
    ids = list(set(data.recipient_ids)) if data.audience == "selected" else None
    email_count = await count_email_recipients(db, ids) if data.send_email else 0
    if data.audience == "all":
        return {
            "recipient_count": await _eligible_count(db),
            "email_recipient_count": email_count,
        }
    return {
        "recipient_count": len(await _eligible_ids(db, ids)),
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


def _identifier(user_id: int, identities, admin_bound_ids: set[int]) -> str:
    if identities:
        return mask_identity_subject(identities[0])
    if user_id in admin_bound_ids:
        return "admin:***"
    return "wechat:***"


async def search_recipients(
    db: AsyncSession, keyword: str | None, page: int, page_size: int
) -> tuple[list[dict], int]:
    conditions = [_eligible()]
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
            "identifier": _identifier(
                user.id, identities.get(user.id, []), admin_bound_ids
            ),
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
    values = {
        "title": data.title,
        "body": data.body,
        "audience": data.audience,
        "sent_at": utcnow(),
        "recipient_count": recipient_count,
        "created_by": operator.id,
        "request_id": str(data.request_id),
        "send_email": data.send_email,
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
        and existing.audience == data.audience
        and existing.send_email == data.send_email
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
    db: AsyncSession, data: NotificationCreateRequest
) -> tuple[list[int], int]:
    recipient_ids = list(set(data.recipient_ids)) if data.audience == "selected" else []
    if data.audience == "selected":
        eligible_ids = await _eligible_ids(db, recipient_ids)
        if len(eligible_ids) != len(recipient_ids):
            raise HTTPException(422, "部分定向收件人不存在或当前不可接收通知")
        return eligible_ids, len(eligible_ids)
    return [], await _eligible_count(db)


async def send_notification(
    db: AsyncSession,
    data: NotificationCreateRequest,
    operator: AdminPrincipal,
    request: Request | None = None,
) -> dict:
    existing = await _matching_existing(db, data, operator)
    if existing is not None:
        return await get_notification(db, existing.id)
    if data.send_email:
        require_email_capability()
    eligible_ids, recipient_count = await _resolve_recipients(db, data)
    values, inserted_id = await _insert_idempotent(db, data, operator, recipient_count)
    if inserted_id is None:
        existing = await _matching_existing(db, data, operator)
        if existing is None:
            raise HTTPException(409, "通知请求正在处理，请使用同一 request_id 重试")
        return await get_notification(db, existing.id)
    if eligible_ids:
        await db.execute(
            insert(NotificationRecipient),
            [
                {"notification_id": inserted_id, "user_id": user_id}
                for user_id in eligible_ids
            ],
        )
    email_count = 0
    if data.send_email:
        email_count = await queue_notification_email(
            db, inserted_id, eligible_ids if data.audience == "selected" else None
        )
    await write_admin_audit(
        db,
        operator,
        "notification.send",
        "notification",
        inserted_id,
        detail={
            "audience": data.audience,
            "recipient_count": recipient_count,
            "request_id": str(data.request_id),
            "send_email": data.send_email,
            "email_recipient_count": email_count,
        },
        request=request,
    )
    return {
        "id": inserted_id,
        "title": values["title"],
        "body": values["body"],
        "audience": values["audience"],
        "sent_at": values["sent_at"],
        "recipient_count": recipient_count,
        "created_by": operator.id,
        "send_email": data.send_email,
        "email_recipient_count": email_count,
        "email_delivery": {"pending": email_count} if email_count else {},
    }
