from fastapi import HTTPException
from sqlalchemy import (
    DateTime,
    Integer,
    and_,
    delete,
    exists,
    func,
    literal,
    or_,
    select,
)
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time_utils import utcnow
from app.models.notification import (
    Notification,
    NotificationReadReceipt,
    NotificationRecipient,
)
from app.schemas.notification_content import load_notification_content


def _visibility(user_id: int):
    targeted = exists(
        select(NotificationRecipient.notification_id).where(
            NotificationRecipient.notification_id == Notification.id,
            NotificationRecipient.user_id == user_id,
        )
    )
    return and_(
        Notification.channel != "email",
        or_(Notification.audience == "all", targeted),
    )


def _receipt_join(user_id: int):
    return and_(
        NotificationReadReceipt.notification_id == Notification.id,
        NotificationReadReceipt.user_id == user_id,
    )


def _to_public(notification: Notification, read_at) -> dict:
    return {
        "id": notification.id,
        "title": notification.title,
        "body": notification.body,
        "content": load_notification_content(notification.content_json),
        "audience": notification.audience,
        "sent_at": notification.sent_at,
        "is_read": read_at is not None,
        "read_at": read_at,
    }


async def list_notifications(
    db: AsyncSession,
    user_id: int,
    page: int,
    page_size: int,
    unread_only: bool,
) -> tuple[list[dict], int]:
    conditions = [_visibility(user_id), Notification.status == "sent"]
    if unread_only:
        conditions.append(NotificationReadReceipt.notification_id.is_(None))
    count_query = (
        select(func.count())
        .select_from(Notification)
        .outerjoin(NotificationReadReceipt, _receipt_join(user_id))
        .where(*conditions)
    )
    total = await db.scalar(count_query)
    rows = await db.execute(
        select(Notification, NotificationReadReceipt.read_at)
        .outerjoin(NotificationReadReceipt, _receipt_join(user_id))
        .where(*conditions)
        .order_by(Notification.sent_at.desc(), Notification.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return [_to_public(row[0], row[1]) for row in rows], int(total or 0)


async def unread_count(db: AsyncSession, user_id: int) -> int:
    value = await db.scalar(
        select(func.count())
        .select_from(Notification)
        .outerjoin(NotificationReadReceipt, _receipt_join(user_id))
        .where(
            _visibility(user_id),
            Notification.status == "sent",
            NotificationReadReceipt.notification_id.is_(None),
        )
    )
    return int(value or 0)


async def get_notification(
    db: AsyncSession, user_id: int, notification_id: int
) -> dict:
    row = (
        await db.execute(
            select(Notification, NotificationReadReceipt.read_at)
            .outerjoin(NotificationReadReceipt, _receipt_join(user_id))
            .where(
                Notification.id == notification_id,
                _visibility(user_id),
                Notification.status == "sent",
            )
        )
    ).first()
    if row is None:
        raise HTTPException(404, "通知不存在")
    return _to_public(row[0], row[1])


def _conflict_insert(db: AsyncSession, values):
    factory = pg_insert if db.bind.dialect.name == "postgresql" else sqlite_insert
    return (
        factory(NotificationReadReceipt)
        .values(values)
        .on_conflict_do_nothing(index_elements=["notification_id", "user_id"])
    )


async def mark_read(db: AsyncSession, user_id: int, notification_id: int) -> dict:
    notification = await get_notification(db, user_id, notification_id)
    if notification["is_read"]:
        return notification
    statement = _conflict_insert(
        db,
        {
            "notification_id": notification_id,
            "user_id": user_id,
            "read_at": utcnow(),
        },
    ).returning(NotificationReadReceipt.notification_id)
    await db.execute(statement)
    read_at = await db.scalar(
        select(NotificationReadReceipt.read_at).where(
            NotificationReadReceipt.notification_id == notification_id,
            NotificationReadReceipt.user_id == user_id,
        )
    )
    notification["is_read"] = read_at is not None
    notification["read_at"] = read_at
    return notification


async def mark_unread(db: AsyncSession, user_id: int, notification_id: int) -> dict:
    notification = await get_notification(db, user_id, notification_id)
    await db.execute(
        delete(NotificationReadReceipt).where(
            NotificationReadReceipt.notification_id == notification_id,
            NotificationReadReceipt.user_id == user_id,
        )
    )
    return {**notification, "is_read": False, "read_at": None}


async def mark_all_read(db: AsyncSession, user_id: int) -> int:
    now = utcnow()
    unread = select(
        Notification.id,
        literal(user_id, Integer),
        literal(now, DateTime),
    ).where(
        _visibility(user_id),
        Notification.status == "sent",
        ~exists(
            select(NotificationReadReceipt.notification_id).where(
                NotificationReadReceipt.notification_id == Notification.id,
                NotificationReadReceipt.user_id == user_id,
            )
        ),
    )
    factory = pg_insert if db.bind.dialect.name == "postgresql" else sqlite_insert
    statement = (
        factory(NotificationReadReceipt)
        .from_select(["notification_id", "user_id", "read_at"], unread)
        .on_conflict_do_nothing(index_elements=["notification_id", "user_id"])
        .returning(NotificationReadReceipt.notification_id)
    )
    result = await db.execute(statement)
    return len(result.scalars().all())
