from datetime import date
from unittest.mock import AsyncMock, MagicMock

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.schemas.admin_dashboard import AdminDashboardDailyPoint
from app.services.admin_dashboard_service import (
    _compute_dashboard_daily,
    compute_dashboard_overview,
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

@pytest.mark.asyncio
async def test_overview_combines_each_table_count_and_preserves_day_boundaries():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    from sqlalchemy import event

    from app.core.time_utils import shanghai_date_utc_range, shanghai_today

    start, end = shanghai_date_utc_range(shanghai_today())
    try:
        async with AsyncSession(engine) as db:
            for sql in (
                "CREATE TABLE users (created_at DATETIME)",
                "CREATE TABLE questions (review_status TEXT)",
                "CREATE TABLE question_imports (status TEXT)",
                "CREATE TABLE audit_logs (severity TEXT, created_at DATETIME)",
            ):
                await db.execute(text(sql))
            await db.execute(
                text("INSERT INTO users VALUES (:start), (:end)"),
                {"start": start, "end": end},
            )
            await db.execute(
                text("INSERT INTO questions VALUES ('pending'), ('published'), (NULL)")
            )
            await db.execute(
                text("INSERT INTO question_imports VALUES ('pending'), ('approved')")
            )
            await db.execute(
                text(
                    "INSERT INTO audit_logs VALUES ('critical', :start), ('critical', :end), ('normal', :start)"
                ),
                {"start": start, "end": end},
            )
            statements = []
            event.listen(
                engine.sync_engine,
                "before_cursor_execute",
                lambda conn, cursor, statement, params, context, many: (
                    statements.append(statement)
                ),
            )
            result = await compute_dashboard_overview(db)
            assert len(statements) == 4
            assert {key: value for key, value in result.items() if key != "cache"} == {
                "users_total": 2,
                "users_new_today": 1,
                "questions_total": 3,
                "questions_pending_review": 1,
                "imports_total": 2,
                "imports_pending": 1,
                "audit_critical_today": 1,
            }
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_question_stats_cache_avoids_repeating_grouped_scans(monkeypatch):
    import app.services.admin_dashboard_service as service

    store = {}

    async def get(key):
        return store.get(key)

    async def set_value(key, value, ttl):
        assert ttl == 120
        store[key] = value

    monkeypatch.setattr(service.cache, "get", get)
    monkeypatch.setattr(service.cache, "set", set_value)
    compute = AsyncMock(
        return_value={"by_subject": [], "by_review_status": [], "by_difficulty": []}
    )
    monkeypatch.setattr(service, "_compute_dashboard_question_stats", compute)
    assert await service.get_dashboard_question_stats(
        MagicMock()
    ) == await service.get_dashboard_question_stats(MagicMock())
    compute.assert_awaited_once()

    await service.get_dashboard_question_stats(MagicMock(), refresh=True)
    assert compute.await_count == 2
