"""First-attempt evidence for the 408 estimate, grouped by Beijing study day."""

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.subject_scope import EXAM408_CORE_CODES
from app.models.admin import Subject
from app.models.practice_record import PracticeRecord
from app.services.learning_time_projection import china_date_expr
from app.services.stats_query_service import load_active_408_subject_ids


async def load_exam408_first_attempts(db: AsyncSession, user_id: int):
    active_ids = await load_active_408_subject_ids(db)
    if not active_ids:
        return []

    # Rank within the learner's history before aggregating. A redo (even on a
    # newer question version) must never count as a second unseen question.
    attempts = (
        select(
            PracticeRecord.subject_id,
            PracticeRecord.answered_at,
            PracticeRecord.is_correct,
            func.row_number()
            .over(
                partition_by=PracticeRecord.question_id,
                order_by=(PracticeRecord.answered_at, PracticeRecord.id),
            )
            .label("position"),
        )
        .where(PracticeRecord.user_id == user_id)
        .subquery()
    )
    day = await china_date_expr(db, attempts.c.answered_at)
    result = await db.execute(
        select(
            Subject.code,
            day.label("study_day"),
            func.count().label("questions"),
            func.sum(case((attempts.c.is_correct, 1), else_=0)).label("correct"),
        )
        .join(Subject, attempts.c.subject_id == Subject.id)
        .where(
            attempts.c.position == 1,
            Subject.id.in_(active_ids),
            Subject.code.in_(EXAM408_CORE_CODES),
        )
        .group_by(Subject.code, day)
    )
    return result.all()
