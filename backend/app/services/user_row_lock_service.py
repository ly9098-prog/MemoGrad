"""Serialize owner mutations without coupling management to auth policy."""

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User


async def lock_user_row(db: AsyncSession, user_id: int) -> User | None:
    # The no-op write also acquires a lock on SQLite, where FOR UPDATE is ignored.
    # Explicitly preserve updated_at: locking is not a profile or activity edit.
    await db.execute(
        update(User).where(User.id == user_id).values(updated_at=User.updated_at)
    )
    return await db.scalar(
        select(User).where(User.id == user_id).execution_options(populate_existing=True)
    )
