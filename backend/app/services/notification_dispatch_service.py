"""Release scheduled notifications whose planned send time has arrived."""

from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time_utils import utcnow
from app.models.notification import Notification, NotificationRecipient
from app.services.notification_email_service import queue_notification_email
from app.services.notifications_admin_service import (
    eligible_user_count,
    eligible_user_ids,
)

DISPATCH_BATCH_SIZE = 20


async def dispatch_due_notifications(
    db: AsyncSession,
    *,
    now: datetime | None = None,
    limit: int = DISPATCH_BATCH_SIZE,
) -> dict[str, int]:
    """Promote due scheduled notifications to sent and queue their email copies.

    Postgres locks the selected rows with ``SKIP LOCKED`` so concurrent
    executors cannot release the same notification twice. The whole batch is
    committed atomically: either every claimed notification is released, or
    none is and the next scheduler tick retries the same rows.
    """
    current = now or utcnow()
    statement = (
        select(Notification)
        .where(
            Notification.status == "scheduled",
            Notification.scheduled_at.is_not(None),
            Notification.scheduled_at <= current,
        )
        .order_by(Notification.scheduled_at.asc(), Notification.id.asc())
        .limit(limit)
    )
    if db.bind.dialect.name == "postgresql":
        statement = statement.with_for_update(skip_locked=True)
    notifications = list((await db.scalars(statement)).all())
    stats = {"dispatched": 0, "email_queued": 0, "empty": 0}
    if not notifications:
        return stats
    for notification in notifications:
        if (
            notification.status != "scheduled"
            or notification.scheduled_at is None
            or notification.scheduled_at > current
        ):
            continue
        eligible_ids: list[int] | None = None
        if notification.audience == "selected":
            target_ids = list(
                (
                    await db.scalars(
                        select(NotificationRecipient.user_id).where(
                            NotificationRecipient.notification_id == notification.id
                        )
                    )
                ).all()
            )
            eligible_ids = await eligible_user_ids(db, target_ids)
            ineligible = set(target_ids) - set(eligible_ids)
            if ineligible:
                await db.execute(
                    delete(NotificationRecipient).where(
                        NotificationRecipient.notification_id == notification.id,
                        NotificationRecipient.user_id.in_(ineligible),
                    )
                )
            recipient_count = len(eligible_ids)
        else:
            recipient_count = await eligible_user_count(db)
        notification.status = "sent"
        notification.sent_at = utcnow()
        notification.recipient_count = recipient_count
        email_count = 0
        channel = notification.channel or "station"
        if channel in ("email", "both"):
            email_count = await queue_notification_email(
                db,
                notification.id,
                eligible_ids if notification.audience == "selected" else None,
            )
        if channel == "email":
            notification.recipient_count = email_count
        stats["dispatched"] += 1
        stats["email_queued"] += email_count
        if notification.recipient_count == 0:
            stats["empty"] += 1
    await db.commit()
    return stats
