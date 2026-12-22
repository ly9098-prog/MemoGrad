from datetime import date
from unittest.mock import AsyncMock, MagicMock

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.schemas.admin_dashboard import AdminDashboardDailyPoint
from app.services.admin_dashboard_service import (
    _compute_dashboard_daily,
    get_dashboard_question_stats,
)


@pytest.mark.asyncio
async def test_practice_daily_counts_use_unique_users_and_shanghai_answer_days():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    try:
        async with AsyncSession(engine) as db:
            for table in ("users", "questions", "question_imports", "audit_logs"):
                await db.execute(text(f"CREATE TABLE {table} (created_at DATETIME)"))
            await db.execute(text(
                "CREATE TABLE practice_records (user_id INTEGER, question_id INTEGER, "
                "answered_at DATETIME, is_correct BOOLEAN)"
            ))
            await db.execute(text("""
                INSERT INTO practice_records VALUES
                (1, 10, '2026-09-01 15:59:59.000000', 0),
                (1, 10, '2026-09-01 16:00:00.000000', 1),
                (1, 10, '2026-09-02 01:00:00.000000', 0),
                (2, 20, '2026-09-02 15:59:59.000000', 1),
                (3, NULL, '2026-09-02 15:59:59.000000', NULL),
                (1, 10, '2026-09-02 16:00:00.000000', 0),
                (2, 20, '2026-09-04 16:00:00.000000', 1)
            """))
            rows = await _compute_dashboard_daily(db, date(2026, 9, 2), date(2026, 9, 4))
    finally:
        await engine.dispose()

    points = [AdminDashboardDailyPoint(**row) for row in rows]
    assert [
        (p.date.day, p.practice_users, p.practice_answers, p.practice_correct)
        for p in points
    ] == [(2, 2, 3, 2), (3, 1, 1, 0), (4, 0, 0, 0)]


def _result(rows):
    result = MagicMock()
    result.all.return_value = rows
    return result


@pytest.mark.asyncio
async def test_question_stats_returns_subject_names():
    db = MagicMock()
    db.execute = AsyncMock(
        side_effect=[
            _result([("数据结构", 12), ("计算机网络", 8)]),
            _result([("published", 20)]),
            _result([(3, 10), (2, 6), (1, 4)]),
        ]
    )

    stats = await get_dashboard_question_stats(db)

    assert stats["by_subject"] == [
        {"name": "数据结构", "count": 12},
        {"name": "计算机网络", "count": 8},
    ]
    assert stats["by_review_status"] == [{"name": "published", "count": 20}]
    assert stats["by_difficulty"] == [
        {"name": "3", "count": 10},
        {"name": "2", "count": 6},
        {"name": "1", "count": 4},
    ]
