from datetime import date, datetime, timedelta

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time_utils import utcnow
from app.models.admin import Subject
from app.models.practice_record import PracticeRecord
from app.models.review_scheduler import ReviewSchedule
from app.models.wrong_question import WrongQuestion
from app.schemas.admin_learning_analytics import (
    LearningDailyPoint,
    LearningOverview,
    LearningSubjectPoint,
)
from app.services.admin_learning_analytics_common import (
    accuracy,
    learning_range,
    practice_window,
    require_learning_user,
)
from app.services.learning_time_projection import china_date_expr


async def get_learning_overview(
    db: AsyncSession,
    *,
    user_id: int,
    start: datetime,
    end: datetime,
    subject_id: int | None = None,
) -> LearningOverview:
    user = await require_learning_user(db, user_id)
    day_expr = await china_date_expr(db, PracticeRecord.answered_at)
    conditions = [
        PracticeRecord.user_id == user_id,
        *practice_window(start, end, subject_id),
    ]
    totals = (
        await db.execute(
            select(
                func.count(PracticeRecord.id),
                func.count(func.distinct(PracticeRecord.question_id)),
                func.coalesce(
                    func.sum(case((PracticeRecord.is_correct.is_(True), 1), else_=0)),
                    0,
                ),
                func.count(PracticeRecord.used_time),
                func.coalesce(func.sum(PracticeRecord.used_time), 0),
                func.count(func.distinct(day_expr)),
                func.max(PracticeRecord.answered_at),
            ).where(*conditions)
        )
    ).one()
    answered = int(totals[0] or 0)
    correct = int(totals[2] or 0)
    daily_rows = (
        await db.execute(
            select(
                day_expr,
                func.count(PracticeRecord.id),
                func.coalesce(
                    func.sum(case((PracticeRecord.is_correct.is_(True), 1), else_=0)),
                    0,
                ),
            )
            .where(*conditions)
            .group_by(day_expr)
            .order_by(day_expr)
        )
    ).all()
    daily_map = {
        str(row[0]): (int(row[1] or 0), int(row[2] or 0)) for row in daily_rows
    }
    daily = _fill_daily_points(start, end, daily_map)
    subject_rows = (
        await db.execute(
            select(
                PracticeRecord.subject_id,
                Subject.name,
                func.count(PracticeRecord.id),
                func.coalesce(
                    func.sum(case((PracticeRecord.is_correct.is_(True), 1), else_=0)),
                    0,
                ),
            )
            .outerjoin(Subject, Subject.id == PracticeRecord.subject_id)
            .where(*conditions)
            .group_by(PracticeRecord.subject_id, Subject.name)
            .order_by(func.count(PracticeRecord.id).desc())
        )
    ).all()
    subjects = [
        LearningSubjectPoint(
            subject_id=row[0],
            subject_name=row[1] or f"科目 #{row[0]}",
            answered=int(row[2] or 0),
            correct=int(row[3] or 0),
            accuracy=accuracy(int(row[3] or 0), int(row[2] or 0)),
        )
        for row in subject_rows
    ]
    wrong_count = await db.scalar(
        select(func.count(WrongQuestion.id)).where(
            WrongQuestion.user_id == user_id,
            WrongQuestion.is_active.is_(True),
            WrongQuestion.mastered.is_(False),
        )
    )
    due_count = await db.scalar(
        select(func.count(ReviewSchedule.id)).where(
            ReviewSchedule.user_id == user_id,
            ReviewSchedule.is_active.is_(True),
            ReviewSchedule.mastered.is_(False),
            ReviewSchedule.next_review_at.is_not(None),
            ReviewSchedule.next_review_at <= utcnow(),
        )
    )
    duration_samples = int(totals[3] or 0)
    return LearningOverview(
        user_id=user_id,
        nickname=user.nickname,
        avatar_url=user.avatar_url,
        is_banned=user.is_banned,
        lifecycle_status=user.lifecycle_status,
        range=learning_range(start, end),
        practice_count=answered,
        unique_question_count=int(totals[1] or 0),
        correct_count=correct,
        wrong_count=answered - correct,
        accuracy=accuracy(correct, answered),
        valid_duration_samples=duration_samples,
        valid_duration_sec=int(totals[4] or 0),
        duration_sample_rate=accuracy(duration_samples, answered),
        active_days=int(totals[5] or 0),
        recent_answered_at=totals[6],
        current_unmastered_wrong_count=int(wrong_count or 0),
        current_due_review_count=int(due_count or 0),
        daily=daily,
        subjects=subjects,
        generated_at=utcnow(),
    )


def _fill_daily_points(
    start: datetime,
    end: datetime,
    values: dict[str, tuple[int, int]],
) -> list[LearningDailyPoint]:
    first_day = (start + timedelta(hours=8)).date()
    last_day = (end - timedelta(microseconds=1) + timedelta(hours=8)).date()
    points = []
    cursor: date = first_day
    while cursor <= last_day:
        answered, correct = values.get(cursor.isoformat(), (0, 0))
        points.append(
            LearningDailyPoint(
                date=cursor.isoformat(),
                answered=answered,
                correct=correct,
                accuracy=accuracy(correct, answered),
            )
        )
        cursor += timedelta(days=1)
    return points
