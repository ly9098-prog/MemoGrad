import asyncio
from collections.abc import Callable
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time_utils import utcnow
from app.models.notification import Notification, NotificationEmailDelivery
from app.schemas.notification_content import load_notification_content
from app.services.notification_email_service import (
    email_capability,
    is_delivery_recipient_current,
)
from app.services.notification_email_transport import (
    NotificationEmailError,
    send_notification_email,
)

MAX_ATTEMPTS = 3
BATCH_SIZE = 10


async def _claim_delivery(db: AsyncSession) -> NotificationEmailDelivery | None:
    now = utcnow()
    await db.execute(
        update(NotificationEmailDelivery)
        .where(
            NotificationEmailDelivery.status == "sending",
            NotificationEmailDelivery.started_at < now - timedelta(minutes=15),
        )
        .values(status="uncertain", last_error="执行中断，发送结果待核实，不自动重发")
    )
    candidate = await db.scalar(
        select(NotificationEmailDelivery.id)
        .where(
            NotificationEmailDelivery.status == "pending",
            NotificationEmailDelivery.next_attempt_at <= now,
            NotificationEmailDelivery.attempts < MAX_ATTEMPTS,
        )
        .order_by(NotificationEmailDelivery.id)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    if candidate is None:
        await db.commit()
        return None
    claimed = await db.scalar(
        update(NotificationEmailDelivery)
        .where(
            NotificationEmailDelivery.id == candidate,
            NotificationEmailDelivery.status == "pending",
        )
        .values(
            status="sending",
            started_at=now,
            attempts=NotificationEmailDelivery.attempts + 1,
        )
        .returning(NotificationEmailDelivery.id)
    )
    await db.commit()
    return await db.get(NotificationEmailDelivery, claimed) if claimed else None


async def _deliver(db: AsyncSession, delivery: NotificationEmailDelivery) -> str:
    notification = await db.get(Notification, delivery.notification_id)
    if (
        not notification
        or notification.status != "sent"
        or not await is_delivery_recipient_current(db, delivery)
    ):
        delivery.status = "skipped"
        delivery.last_error = "通知已撤回或账号不可接收"
    else:
        try:
            await send_notification_email(
                delivery.email,
                notification.title,
                notification.body,
                delivery.id,
                content=load_notification_content(notification.content_json),
            )
            delivery.status = "sent"
            delivery.sent_at = utcnow()
            delivery.last_error = None
        except NotificationEmailError as error:
            delivery.last_error = str(error)
            if error.uncertain:
                delivery.status = "uncertain"
            elif error.retryable and delivery.attempts < MAX_ATTEMPTS:
                delivery.status = "pending"
                delivery.next_attempt_at = utcnow() + timedelta(
                    minutes=delivery.attempts * 2
                )
            else:
                delivery.status = "failed"
    await db.commit()
    return delivery.status


async def process_email_batch(
    session_factory: Callable, *, pause: float = 1.0
) -> dict[str, int]:
    results: dict[str, int] = {}
    if not email_capability()["enabled"]:
        return results
    for index in range(BATCH_SIZE):
        async with session_factory() as db:
            delivery = await _claim_delivery(db)
            if delivery is None:
                break
            status = await _deliver(db, delivery)
            results[status] = results.get(status, 0) + 1
        if pause and index < BATCH_SIZE - 1:
            await asyncio.sleep(pause)
    return results
