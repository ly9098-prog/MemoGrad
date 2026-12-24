import pytest
import pytest_asyncio
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.database import Base
from app.core.time_utils import utcnow
from app.models.admin import AdminUser, Role
from app.models.notification import (
    Notification,
    NotificationReadReceipt,
    NotificationRecipient,
)
from app.models.user import User
from app.services import user_account_merge_service as merge


@pytest_asyncio.fixture
async def merge_env(tmp_path):
    import app.models  # noqa: F401

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'merge.db'}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    yield factory
    await engine.dispose()


@pytest.mark.asyncio
async def test_account_merge_moves_and_deduplicates_notification_ownership(
    merge_env,
):
    factory = merge_env
    async with factory() as db:
        role = Role(name="merge_admin", display_name="admin")
        db.add(role)
        await db.flush()
        admin = AdminUser(
            username="merge_admin",
            password_hash="fixture",
            role_id=role.id,
            is_active=True,
        )
        db.add(admin)
        source = User(nickname="source", registration_source="web")
        target = User(nickname="target", registration_source="miniprogram")
        db.add_all([source, target])
        await db.flush()
        notifications = {}
        for key, audience in (
            ("all", "all"),
            ("source_only", "selected"),
            ("overlap", "selected"),
            ("source_unread", "selected"),
        ):
            row = Notification(
                title=key,
                body=key,
                audience=audience,
                sent_at=utcnow(),
                recipient_count=1,
                created_by=admin.id,
                request_id=key,
            )
            db.add(row)
            await db.flush()
            notifications[key] = row
        db.add_all(
            [
                NotificationRecipient(
                    notification_id=notifications["source_only"].id,
                    user_id=source.id,
                ),
                NotificationRecipient(
                    notification_id=notifications["overlap"].id,
                    user_id=source.id,
                ),
                NotificationRecipient(
                    notification_id=notifications["overlap"].id,
                    user_id=target.id,
                ),
                NotificationRecipient(
                    notification_id=notifications["source_unread"].id,
                    user_id=source.id,
                ),
                NotificationReadReceipt(
                    notification_id=notifications["all"].id,
                    user_id=source.id,
                    read_at=utcnow(),
                ),
                NotificationReadReceipt(
                    notification_id=notifications["all"].id,
                    user_id=target.id,
                    read_at=utcnow(),
                ),
                NotificationReadReceipt(
                    notification_id=notifications["source_only"].id,
                    user_id=source.id,
                    read_at=utcnow(),
                ),
                NotificationReadReceipt(
                    notification_id=notifications["overlap"].id,
                    user_id=source.id,
                    read_at=utcnow(),
                ),
            ]
        )
        await db.commit()
        source_id, target_id = source.id, target.id
    async with factory() as db:
        source = await db.get(User, source_id)
        target = await db.get(User, target_id)
        counts = await merge.plan(db, source_id, target_id)
        assert counts["notification_recipients"] == 3
        assert counts["notification_read_receipts"] == 3
        await merge.apply(db, source, target, counts)
        await db.commit()
    async with factory() as db:
        source = await db.get(User, source_id)
        assert source.lifecycle_status == "merged"
        source_recipients = await db.scalar(
            select(func.count())
            .select_from(NotificationRecipient)
            .where(NotificationRecipient.user_id == source_id)
        )
        source_receipts = await db.scalar(
            select(func.count())
            .select_from(NotificationReadReceipt)
            .where(NotificationReadReceipt.user_id == source_id)
        )
        assert source_recipients == 0 and source_receipts == 0
        target_recipients = (
            (
                await db.execute(
                    select(NotificationRecipient.notification_id).where(
                        NotificationRecipient.user_id == target_id
                    )
                )
            )
            .scalars()
            .all()
        )
        assert sorted(target_recipients) == sorted(
            [
                row.id
                for row in (
                    await db.execute(
                        select(Notification).where(
                            Notification.title.in_(
                                ("source_only", "overlap", "source_unread")
                            )
                        )
                    )
                ).scalars()
            ]
        )
        read_titles = set(
            (
                await db.execute(
                    select(Notification.title)
                    .join(
                        NotificationReadReceipt,
                        NotificationReadReceipt.notification_id == Notification.id,
                    )
                    .where(NotificationReadReceipt.user_id == target_id)
                )
            ).scalars()
        )
        assert read_titles == {"all", "source_only", "overlap"}
