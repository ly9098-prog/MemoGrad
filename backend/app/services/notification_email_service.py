from collections.abc import Sequence

from fastapi import HTTPException
from sqlalchemy import func, insert, literal, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.time_utils import utcnow
from app.models.notification import Notification, NotificationEmailDelivery
from app.models.user import User
from app.models.user_auth import UserAuthIdentity


def channel_uses_email(channel: str) -> bool:
    return channel in {"email", "both"}


def email_capability() -> dict:
    enabled = bool(
        settings.NOTIFICATION_EMAIL_ENABLED
        and settings.SMTP_HOST
        and settings.SMTP_FROM_EMAIL
        and (settings.SMTP_USE_SSL or settings.SMTP_USE_STARTTLS)
    )
    return {
        "enabled": enabled,
        "reason": "" if enabled else "通知邮件未启用或安全 SMTP 配置不完整",
    }


def require_email_capability() -> None:
    capability = email_capability()
    if not capability["enabled"]:
        raise HTTPException(422, capability["reason"])


def email_recipients(recipient_ids: list[int] | None = None):
    conditions = [
        User.lifecycle_status == "active",
        User.is_banned.is_(False),
        User.deleted_at.is_(None),
        UserAuthIdentity.provider == "email",
        UserAuthIdentity.namespace == "user",
        UserAuthIdentity.verified_at.is_not(None),
    ]
    if recipient_ids is not None:
        conditions.append(User.id.in_(recipient_ids))
    return (
        select(User.id.label("user_id"), UserAuthIdentity.subject.label("email"))
        .join(UserAuthIdentity, UserAuthIdentity.user_id == User.id)
        .where(*conditions)
    )


async def count_email_recipients(
    db: AsyncSession, recipient_ids: list[int] | None
) -> int:
    return int(
        await db.scalar(
            select(func.count()).select_from(email_recipients(recipient_ids).subquery())
        )
        or 0
    )


async def queue_notification_email(
    db: AsyncSession, notification_id: int, recipient_ids: list[int] | None
) -> int:
    recipients = email_recipients(recipient_ids).subquery()
    await db.execute(
        insert(NotificationEmailDelivery).from_select(
            [
                "notification_id",
                "user_id",
                "email",
                "status",
                "attempts",
                "next_attempt_at",
            ],
            select(
                literal(notification_id),
                recipients.c.user_id,
                recipients.c.email,
                literal("pending"),
                literal(0),
                literal(utcnow()),
            ),
        )
    )
    count = int(
        await db.scalar(
            select(func.count())
            .select_from(NotificationEmailDelivery)
            .where(NotificationEmailDelivery.notification_id == notification_id)
        )
        or 0
    )
    await db.execute(
        update(Notification)
        .where(Notification.id == notification_id)
        .values(email_recipient_count=count)
    )
    return count


async def attach_email_summaries(db: AsyncSession, items: Sequence[dict]) -> None:
    if not items:
        return
    rows = await db.execute(
        select(
            NotificationEmailDelivery.notification_id,
            NotificationEmailDelivery.status,
            func.count(),
        )
        .where(
            NotificationEmailDelivery.notification_id.in_(
                [item["id"] for item in items]
            )
        )
        .group_by(
            NotificationEmailDelivery.notification_id, NotificationEmailDelivery.status
        )
    )
    summaries = {item["id"]: {} for item in items}
    for notification_id, status, count in rows:
        summaries[notification_id][status] = count
    for item in items:
        item["email_delivery"] = summaries[item["id"]]


async def is_delivery_recipient_current(
    db: AsyncSession, delivery: NotificationEmailDelivery
) -> bool:
    query = (
        email_recipients([delivery.user_id])
        .where(UserAuthIdentity.subject == delivery.email)
        .with_for_update(of=User)
    )
    return bool(await db.scalar(query))
