from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models.notification import NotificationReadReceipt, NotificationRecipient

NOTIFICATION_OWNERSHIP_TABLES = frozenset(
    {"notification_recipients", "notification_read_receipts"}
)


async def _merge_notification_targets(
    db: AsyncSession, source_id: int, target_id: int
) -> None:
    target = aliased(NotificationRecipient)
    target_ids = select(target.notification_id).where(target.user_id == target_id)
    await db.execute(
        delete(NotificationRecipient).where(
            NotificationRecipient.user_id == source_id,
            NotificationRecipient.notification_id.in_(target_ids),
        )
    )
    await db.execute(
        update(NotificationRecipient)
        .where(NotificationRecipient.user_id == source_id)
        .values(user_id=target_id)
    )


async def _merge_notification_receipts(
    db: AsyncSession, source_id: int, target_id: int
) -> None:
    target = aliased(NotificationReadReceipt)
    target_ids = select(target.notification_id).where(target.user_id == target_id)
    await db.execute(
        delete(NotificationReadReceipt).where(
            NotificationReadReceipt.user_id == source_id,
            NotificationReadReceipt.notification_id.in_(target_ids),
        )
    )
    await db.execute(
        update(NotificationReadReceipt)
        .where(NotificationReadReceipt.user_id == source_id)
        .values(user_id=target_id)
    )


async def merge_notification_ownership(
    db: AsyncSession, source_id: int, target_id: int
) -> None:
    await _merge_notification_targets(db, source_id, target_id)
    await _merge_notification_receipts(db, source_id, target_id)
