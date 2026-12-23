import asyncio
from datetime import date, datetime, timedelta
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import cache
from app.core.time_utils import shanghai_date_utc_range, shanghai_today
from app.models.admin import AuditLog, Subject
from app.models.practice_record import PracticeRecord
from app.models.question import Question
from app.models.question_import import QuestionImport
from app.models.user import User
from app.services.learning_time_projection import china_date_expr, coerce_date


def _day_bounds(day: date) -> tuple[datetime, datetime]:
    return shanghai_date_utc_range(day)


def _normalize_daily_range(
    created_from: date | None, created_to: date | None
) -> tuple[date, date]:
    end = created_to or shanghai_today()
    start = created_from or end - timedelta(days=6)
    if start > end:
        raise ValueError("开始日期不能晚于结束日期")
    if end - start > timedelta(days=365):
        raise ValueError("统计查询跨度不能超过 1 年")
    return start, end


async def compute_dashboard_overview(db: AsyncSession) -> dict:
    today_start, tomorrow_start = _day_bounds(shanghai_today())
    users = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(
                    (User.created_at >= today_start)
                    & (User.created_at < tomorrow_start)
                ),
            ).select_from(User)
        )
    ).one()
    questions = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(Question.review_status == "pending"),
            ).select_from(Question)
        )
    ).one()
    imports = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(QuestionImport.status == "pending"),
            ).select_from(QuestionImport)
        )
    ).one()
    critical = await db.scalar(
        select(func.count())
        .select_from(AuditLog)
        .where(
            AuditLog.severity == "critical",
            AuditLog.created_at >= today_start,
            AuditLog.created_at < tomorrow_start,
        )
    )
    return {
        "users_total": int(users[0]),
        "users_new_today": int(users[1]),
        "questions_total": int(questions[0]),
        "questions_pending_review": int(questions[1]),
        "imports_total": int(imports[0]),
        "imports_pending": int(imports[1]),
        "audit_critical_today": int(critical or 0),
        "cache": cache.get_stats(),
    }


async def get_dashboard_overview(db: AsyncSession) -> dict:
    key = f"admin:dashboard:overview:{shanghai_today().isoformat()}"
    cached_data = await cache.get(key)
    if cached_data is not None:
        return cached_data

    lock_key = f"{key}:lock"
    lock_value = uuid4().hex
    locked = await cache.acquire_lock(lock_key, lock_value, ttl=10)
    if not locked:
        await asyncio.sleep(0.1)
        cached_data = await cache.get(key)
        if cached_data is not None:
            return cached_data
        return await compute_dashboard_overview(db)

    try:
        data = await compute_dashboard_overview(db)
        await cache.set(key, data, ttl=cache.jitter_ttl(300, 0.1))
        return data
    finally:
        await cache.release_lock(lock_key, lock_value)


async def get_dashboard_daily(
    db: AsyncSession, created_from: date | None, created_to: date | None
) -> list[dict]:
    start, end = _normalize_daily_range(created_from, created_to)

    # Cache the annual dashboard window too. Older cached rows lack practice counts.
    if (end - start).days <= 31 or (end - start).days == 364:
        stats_key = f"admin:stats:daily:v2:{start.isoformat()}:{end.isoformat()}"
        try:
            cached_daily = await cache.get(stats_key)
        except Exception:
            cached_daily = None
        if cached_daily is not None:
            return [
                {**item, "date": date.fromisoformat(item["date"])}
                for item in cached_daily
            ]
    else:
        stats_key = None

    items = await _compute_dashboard_daily(db, start, end)

    if stats_key is not None:
        try:
            await cache.set(
                stats_key,
                [{**item, "date": item["date"].isoformat()} for item in items],
                ttl=cache.jitter_ttl(300, 0.1),
            )
        except Exception:
            pass
    return items


async def _compute_dashboard_daily(
    db: AsyncSession, start: date, end: date
) -> list[dict]:
    start_dt = shanghai_date_utc_range(start)[0]
    end_dt = shanghai_date_utc_range(end)[1]

    async def grouped(model):
        bucket = await china_date_expr(db, model.created_at)
        result = await db.execute(
            select(bucket, func.count())
            .where(model.created_at >= start_dt, model.created_at < end_dt)
            .group_by(bucket)
        )
        return {coerce_date(day): count for day, count in result.all()}

    users = await grouped(User)
    questions = await grouped(Question)
    imports = await grouped(QuestionImport)
    audits = await grouped(AuditLog)

    # Count answers, not sessions. One learner may contribute on multiple days.
    answer_day = await china_date_expr(db, PracticeRecord.answered_at)
    result = await db.execute(
        select(
            answer_day,
            func.count(PracticeRecord.user_id.distinct()),
            func.count(),
            func.count().filter(PracticeRecord.is_correct.is_(True)),
        )
        .where(
            PracticeRecord.answered_at >= start_dt,
            PracticeRecord.answered_at < end_dt,
            PracticeRecord.question_id.is_not(None),
        )
        .group_by(answer_day)
    )
    practice = {
        coerce_date(day): (learners, answers, correct)
        for day, learners, answers, correct in result.all()
    }

    items = []
    current = start
    while current <= end:
        learners, answers, correct = practice.get(current, (0, 0, 0))
        items.append(
            {
                "date": current,
                "practice_users": learners,
                "practice_answers": answers,
                "practice_correct": correct,
                "users_new": users.get(current, 0),
                "questions_new": questions.get(current, 0),
                "imports_new": imports.get(current, 0),
                "audits_total": audits.get(current, 0),
            }
        )
        current += timedelta(days=1)
    return items


async def get_dashboard_question_stats(db: AsyncSession, *, refresh: bool = False) -> dict:
    key = "admin:dashboard:question-stats:v1"
    cached = None if refresh else await cache.get(key)
    if cached is not None:
        return cached
    result = await _compute_dashboard_question_stats(db)
    await cache.set(key, result, ttl=120)
    return result


async def _compute_dashboard_question_stats(db: AsyncSession) -> dict:
    async def grouped(column):
        result = await db.execute(
            select(column, func.count())
            .select_from(Question)
            .group_by(column)
            .order_by(func.count().desc())
        )
        return [
            {
                "name": str(row[0]) if row[0] is not None else "unknown",
                "count": int(row[1]),
            }
            for row in result.all()
        ]

    subject_result = await db.execute(
        select(Subject.name, func.count())
        .select_from(Question)
        .join(Subject, Question.subject_id == Subject.id)
        .group_by(Subject.id, Subject.name)
        .order_by(func.count().desc())
    )

    return {
        "by_subject": [
            {"name": row[0] or "未知科目", "count": int(row[1])}
            for row in subject_result.all()
        ],
        "by_review_status": await grouped(Question.review_status),
        "by_difficulty": await grouped(Question.difficulty),
    }
