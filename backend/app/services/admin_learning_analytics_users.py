from datetime import datetime

from sqlalchemy import String, case, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.sql_like import escape_like
from app.core.time_utils import utcnow
from app.models.admin import Subject
from app.models.practice_record import PracticeRecord
from app.models.review_scheduler import ReviewSchedule
from app.models.user import User
from app.models.wrong_question import WrongQuestion
from app.schemas.admin_learning_analytics import (
    LearningSubjectOption,
    LearningUserListItem,
)
from app.services.admin_learning_analytics_common import (
    accuracy,
    practice_window,
)
from app.services.learning_time_projection import china_date_expr


async def list_learning_subjects(
    db: AsyncSession,
) -> list[LearningSubjectOption]:
    rows = (
        await db.execute(
            select(Subject.id, Subject.name)
            .join(PracticeRecord, PracticeRecord.subject_id == Subject.id)
            .distinct()
            .order_by(Subject.name, Subject.id)
        )
    ).all()
    return [
        LearningSubjectOption(id=int(subject_id), name=str(name))
        for subject_id, name in rows
    ]


async def list_learning_users(
    db: AsyncSession,
    *,
    page: int,
    page_size: int,
    start: datetime,
    end: datetime,
    keyword: str | None = None,
    subject_id: int | None = None,
    is_banned: bool | None = None,
) -> tuple[list[LearningUserListItem], int]:
    day_expr = await china_date_expr(db, PracticeRecord.answered_at)
    practice_agg = (
        select(
            PracticeRecord.user_id.label("user_id"),
            func.count(PracticeRecord.id).label("practice_count"),
            func.count(func.distinct(PracticeRecord.question_id)).label(
                "unique_question_count"
            ),
            func.coalesce(
                func.sum(case((PracticeRecord.is_correct.is_(True), 1), else_=0)),
                0,
            ).label("correct_count"),
            func.count(PracticeRecord.used_time).label("valid_duration_samples"),
            func.coalesce(func.sum(PracticeRecord.used_time), 0).label(
                "valid_duration_sec"
            ),
            func.count(func.distinct(day_expr)).label("active_days"),
            func.max(PracticeRecord.answered_at).label("recent_answered_at"),
        )
        .where(*practice_window(start, end, subject_id))
        .group_by(PracticeRecord.user_id)
        .subquery()
    )
    wrong_agg = (
        select(
            WrongQuestion.user_id.label("user_id"),
            func.count(WrongQuestion.id).label("wrong_count"),
        )
        .where(
            WrongQuestion.is_active.is_(True),
            WrongQuestion.mastered.is_(False),
        )
        .group_by(WrongQuestion.user_id)
        .subquery()
    )
    review_agg = (
        select(
            ReviewSchedule.user_id.label("user_id"),
            func.count(ReviewSchedule.id).label("due_count"),
        )
        .where(
            ReviewSchedule.is_active.is_(True),
            ReviewSchedule.mastered.is_(False),
            ReviewSchedule.next_review_at.is_not(None),
            ReviewSchedule.next_review_at <= utcnow(),
        )
        .group_by(ReviewSchedule.user_id)
        .subquery()
    )
    query = (
        select(
            User,
            func.coalesce(practice_agg.c.practice_count, 0),
            func.coalesce(practice_agg.c.unique_question_count, 0),
            func.coalesce(practice_agg.c.correct_count, 0),
            func.coalesce(practice_agg.c.valid_duration_samples, 0),
            func.coalesce(practice_agg.c.valid_duration_sec, 0),
            func.coalesce(practice_agg.c.active_days, 0),
            practice_agg.c.recent_answered_at,
            func.coalesce(wrong_agg.c.wrong_count, 0),
            func.coalesce(review_agg.c.due_count, 0),
        )
        .outerjoin(practice_agg, practice_agg.c.user_id == User.id)
        .outerjoin(wrong_agg, wrong_agg.c.user_id == User.id)
        .outerjoin(review_agg, review_agg.c.user_id == User.id)
    )
    count_query = select(func.count()).select_from(User)
    conditions = []
    if keyword:
        pattern = f"%{escape_like(keyword)}%"
        conditions.append(
            or_(
                User.nickname.ilike(pattern, escape="\\"),
                cast(User.id, String).ilike(pattern, escape="\\"),
            )
        )
    if is_banned is not None:
        conditions.append(User.is_banned.is_(is_banned))
    if conditions:
        query = query.where(*conditions)
        count_query = count_query.where(*conditions)
    total = int(await db.scalar(count_query) or 0)
    recent_sort = func.coalesce(
        practice_agg.c.recent_answered_at,
        User.last_active_at,
        User.created_at,
    )
    result = await db.execute(
        query.order_by(recent_sort.desc(), User.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    items = []
    for row in result.all():
        user: User = row[0]
        answered = int(row[1] or 0)
        correct = int(row[3] or 0)
        items.append(
            LearningUserListItem(
                user_id=user.id,
                nickname=user.nickname,
                avatar_url=user.avatar_url,
                is_banned=user.is_banned,
                lifecycle_status=user.lifecycle_status,
                registration_source=user.registration_source,
                last_active_client=user.last_active_client,
                last_active_at=user.last_active_at,
                practice_count=answered,
                unique_question_count=int(row[2] or 0),
                correct_count=correct,
                accuracy=accuracy(correct, answered),
                valid_duration_samples=int(row[4] or 0),
                valid_duration_sec=int(row[5] or 0),
                active_days=int(row[6] or 0),
                recent_answered_at=row[7],
                current_unmastered_wrong_count=int(row[8] or 0),
                current_due_review_count=int(row[9] or 0),
            )
        )
    return items, total
