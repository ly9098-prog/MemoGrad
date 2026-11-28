from datetime import datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time_utils import (
    normalize_to_naive_utc,
    shanghai_date_utc_range,
    shanghai_today,
)
from app.models.practice_record import PracticeRecord
from app.models.user import User
from app.schemas.admin_learning_analytics import LearningRange

ACCURACY_SCALE = 4


def accuracy(correct: int, total: int) -> float:
    return round(correct / total, ACCURACY_SCALE) if total else 0.0


def default_learning_range() -> tuple[datetime, datetime]:
    today = shanghai_today()
    return (
        shanghai_date_utc_range(today - timedelta(days=29))[0],
        shanghai_date_utc_range(today + timedelta(days=1))[0],
    )


def normalize_learning_range(
    start: datetime | None, end: datetime | None
) -> tuple[datetime, datetime]:
    default_start, default_end = default_learning_range()
    normalized_start = (
        normalize_to_naive_utc(start) if start is not None else default_start
    )
    normalized_end = normalize_to_naive_utc(end) if end is not None else default_end
    if normalized_start >= normalized_end:
        raise ValueError("开始时间必须早于结束时间")
    if normalized_end - normalized_start > timedelta(days=366):
        raise ValueError("学情查询跨度不能超过 366 天")
    return normalized_start, normalized_end


def learning_range(start: datetime, end: datetime) -> LearningRange:
    return LearningRange(start=start, end=end)


def practice_window(
    start: datetime, end: datetime, subject_id: int | None
) -> list:
    conditions = [
        PracticeRecord.answered_at >= start,
        PracticeRecord.answered_at < end,
    ]
    if subject_id is not None:
        conditions.append(PracticeRecord.subject_id == subject_id)
    return conditions


async def require_learning_user(db: AsyncSession, user_id: int) -> User:
    user = await db.get(User, user_id)
    if user is None:
        raise ValueError("用户不存在")
    return user
