from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time_utils import utcnow
from app.models.review_scheduler import ReviewRecord, ReviewSchedule
from app.schemas.admin_learning_analytics import (
    LearningReviewResponse,
    ReviewHistoryItem,
    ReviewScheduleItem,
)
from app.services.admin_learning_analytics_common import require_learning_user
from app.services.admin_learning_analytics_records import question_snapshot
from app.services.question_revision_service import load_revision_views


async def get_learning_reviews(
    db: AsyncSession, *, user_id: int
) -> LearningReviewResponse:
    await require_learning_user(db, user_id)
    now = utcnow()
    schedules = list(
        (
            await db.execute(
                select(ReviewSchedule)
                .where(
                    ReviewSchedule.user_id == user_id,
                    ReviewSchedule.is_active.is_(True),
                    ReviewSchedule.mastered.is_(False),
                )
                .order_by(
                    ReviewSchedule.next_review_at.asc().nulls_last(),
                    ReviewSchedule.id.desc(),
                )
                .limit(100)
            )
        )
        .scalars()
        .all()
    )
    history_rows = list(
        (
            await db.execute(
                select(ReviewRecord)
                .where(ReviewRecord.user_id == user_id)
                .order_by(ReviewRecord.reviewed_at.desc(), ReviewRecord.id.desc())
                .limit(50)
            )
        )
        .scalars()
        .all()
    )
    revisions = await load_revision_views(
        db,
        [row.question_version_id for row in schedules]
        + [row.question_version_id for row in history_rows],
    )
    active_condition = (
        ReviewSchedule.user_id == user_id,
        ReviewSchedule.is_active.is_(True),
        ReviewSchedule.mastered.is_(False),
    )
    schedule_total = int(
        await db.scalar(
            select(func.count(ReviewSchedule.id)).where(*active_condition)
        )
        or 0
    )
    due_count = int(
        await db.scalar(
            select(func.count(ReviewSchedule.id)).where(
                *active_condition,
                ReviewSchedule.next_review_at.is_not(None),
                ReviewSchedule.next_review_at <= now,
            )
        )
        or 0
    )
    overdue_count = int(
        await db.scalar(
            select(func.count(ReviewSchedule.id)).where(
                *active_condition,
                ReviewSchedule.next_review_at.is_not(None),
                ReviewSchedule.next_review_at < now,
            )
        )
        or 0
    )
    return LearningReviewResponse(
        user_id=user_id,
        schedule_total=schedule_total,
        due_count=due_count,
        overdue_count=overdue_count,
        schedules=[
            ReviewScheduleItem(
                id=row.id,
                next_review_at=row.next_review_at,
                last_reviewed_at=row.last_reviewed_at,
                interval=row.interval,
                repetitions=row.repetitions,
                ease_factor=row.ease_factor,
                mastered=row.mastered,
                is_active=row.is_active,
                occurrence_seq=row.occurrence_seq,
                overdue=row.next_review_at is not None and row.next_review_at < now,
                question=question_snapshot(
                    row.question_id, row.question_version_id, revisions
                ),
            )
            for row in schedules
        ],
        history=[
            ReviewHistoryItem(
                id=row.id,
                reviewed_at=row.reviewed_at,
                user_answer=row.user_answer,
                is_correct=row.is_correct,
                rating=row.rating,
                mastery_percent=row.mastery_percent,
                mastered=row.mastered,
                next_review_at=row.next_review_at,
                question=question_snapshot(
                    row.question_id, row.question_version_id, revisions
                ),
            )
            for row in history_rows
        ],
        generated_at=now,
    )
