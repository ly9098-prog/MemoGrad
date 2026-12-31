"""Small payload builders for isolated review batch regressions."""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from app.core.time_utils import utcnow
from app.models.review_scheduler import (
    ReviewRecord,
    ReviewSchedule,
    ReviewSession,
    ReviewSessionOccurrence,
)
from app.services.review_session_persistence import LEGACY_SESSION_REQUEST_ID


def review_item(question_id=1, **overrides):
    return {
        "schedule_id": question_id,
        "question_id": question_id,
        "question_version_id": 100 + question_id,
        "occurrence_seq": 0,
        "request_id": f"review-request-{question_id}",
        "user_answer": "A",
        **overrides,
    }


def timing(request_id="isolated-session", duration_sec=60):
    return {"request_id": request_id, "duration_sec": duration_sec}


async def schedules(db):
    return list(
        (await db.scalars(select(ReviewSchedule).order_by(ReviewSchedule.id))).all()
    )


def legacy_review_item(
    question_id=1,
    *,
    session_request_id="legacy-session",
    version_id=None,
    occurrence_seq=0,
):
    return review_item(
        question_id,
        question_version_id=version_id or 100 + question_id,
        occurrence_seq=occurrence_seq,
        request_id=f"{session_request_id}-item-{question_id}",
    )


async def seed_legacy_review(
    db,
    *,
    user_id=1,
    question_id=1,
    version_id=None,
    session_request_id="legacy-session",
    subject_id=1,
    duration_sec=60,
):
    """Seed a pre-v40 graded occurrence plus the sentinel claim v40 backfills.

    Mirrors a database that graded this occurrence with the legacy segment
    semantics and then ran the v40 migration. The sentinel claim is keyed by
    the immutable ReviewRecord so old replays can never be counted again.
    """

    version_id = version_id or 100 + question_id
    finished_at = utcnow()
    started_at = finished_at - timedelta(seconds=duration_sec)
    record = ReviewRecord(
        user_id=user_id,
        question_id=question_id,
        question_version_id=version_id,
        request_id=f"{session_request_id}-item-{question_id}",
        occurrence_seq=0,
        user_answer="A",
        is_correct=True,
        schedule_id=question_id,
        rating=4,
        algorithm_version="retention_v2",
        interval_after=1,
        ease_factor_after=2.5,
        mastery_percent=40,
        mastered=False,
        reviewed_at=finished_at,
    )
    db.add(record)
    await db.flush()
    db.add(
        ReviewSession(
            user_id=user_id,
            subject_id=subject_id,
            request_id=(
                f"{session_request_id}:{subject_id if subject_id is not None else 'none'}"
            ),
            started_at=started_at,
            finished_at=finished_at,
            duration_sec=duration_sec,
            question_count=1,
            correct_count=1,
            wrong_count=0,
            status="completed",
        )
    )
    db.add(
        ReviewSessionOccurrence(
            review_record_id=record.id,
            user_id=user_id,
            session_request_id=LEGACY_SESSION_REQUEST_ID,
        )
    )
    schedule = await db.get(ReviewSchedule, question_id)
    if schedule is not None:
        schedule.occurrence_seq = 1
        schedule.last_reviewed_at = finished_at - timedelta(days=1)
    return record
