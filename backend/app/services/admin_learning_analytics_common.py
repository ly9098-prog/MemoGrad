from datetime import UTC, datetime, timedelta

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
PRACTICE_GROUP_SESSION_PREFIX = "session:"
PRACTICE_GROUP_LEGACY_PREFIX = "legacy:"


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


def practice_window(start: datetime, end: datetime, subject_id: int | None) -> list:
    conditions = [
        PracticeRecord.answered_at >= start,
        PracticeRecord.answered_at < end,
    ]
    if subject_id is not None:
        conditions.append(PracticeRecord.subject_id == subject_id)
    return conditions


def practice_group_key(
    *,
    practice_session_id: int | None,
    answered_at: datetime,
    subject_id: int,
    mode: str | None,
) -> str:
    """Return a stable, user-scoped group key for a practice batch."""
    if practice_session_id is not None:
        return f"{PRACTICE_GROUP_SESSION_PREFIX}{practice_session_id}"
    epoch_us = int(answered_at.replace(tzinfo=UTC).timestamp() * 1_000_000)
    mode_value = mode or ""
    return f"{PRACTICE_GROUP_LEGACY_PREFIX}{epoch_us}:{subject_id}:{mode_value}"


def parse_practice_group_key(group_key: str) -> dict[str, object]:
    """Parse a group key into record filters without trusting caller ownership."""
    if group_key.startswith(PRACTICE_GROUP_SESSION_PREFIX):
        session_text = group_key.removeprefix(PRACTICE_GROUP_SESSION_PREFIX)
        if not session_text.isdigit() or int(session_text) <= 0:
            raise ValueError("练习分组无效")
        return {"practice_session_id": int(session_text)}

    if not group_key.startswith(PRACTICE_GROUP_LEGACY_PREFIX):
        raise ValueError("练习分组无效")
    parts = group_key.removeprefix(PRACTICE_GROUP_LEGACY_PREFIX).split(":", 2)
    if len(parts) != 3 or not parts[0].isdigit() or not parts[1].isdigit():
        raise ValueError("练习分组无效")
    try:
        answered_at = datetime.fromtimestamp(int(parts[0]) / 1_000_000, tz=UTC).replace(
            tzinfo=None
        )
    except (OverflowError, OSError, ValueError) as exc:
        raise ValueError("练习分组无效") from exc
    return {
        "answered_at": answered_at,
        "subject_id": int(parts[1]),
        "mode": parts[2] or None,
    }


async def require_learning_user(db: AsyncSession, user_id: int) -> User:
    user = await db.get(User, user_id)
    if user is None:
        raise ValueError("用户不存在")
    return user
