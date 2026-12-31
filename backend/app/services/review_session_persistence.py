"""Atomic timing claims and per-subject session upserts for review batches."""

from __future__ import annotations

from collections import defaultdict

from sqlalchemy import case, func, select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.question import Question
from app.models.review_scheduler import (
    ReviewRecord,
    ReviewSchedule,
    ReviewSession,
    ReviewSessionOccurrence,
)

# Pre-v40 ReviewRecord rows have no recoverable segment identity. The v40
# migration writes one sentinel claim per legacy record with this marker so a
# later replay (even after new claims exist for the same segment key) can never
# claim or re-count an occurrence that was already owned before the ledger.
LEGACY_SESSION_REQUEST_ID = "__legacy_pre_v40__"


def allocate_session_duration(
    groups: list[tuple[int | None, int]], duration_sec: int
) -> list[int]:
    total = sum(count for _, count in groups)
    shares = [duration_sec * count // total for _, count in groups]
    remainder = duration_sec - sum(shares)
    order = sorted(
        range(len(groups)),
        key=lambda index: (
            -groups[index][1],
            groups[index][0] is None,
            groups[index][0] or 0,
        ),
    )
    for index in order[:remainder]:
        shares[index] += 1
    return shares


def _record_duration_shares(rows: list, duration_sec: int) -> dict[int, int]:
    groups: dict[int | None, list[int]] = defaultdict(list)
    for record, subject_id in rows:
        groups[subject_id].append(int(record.id))
    counts = [
        (subject_id, len(record_ids)) for subject_id, record_ids in groups.items()
    ]
    shares = allocate_session_duration(counts, duration_sec)
    by_record = {}
    for record_ids, share in zip(groups.values(), shares):
        quotient, remainder = divmod(share, len(record_ids))
        for index, record_id in enumerate(record_ids):
            by_record[record_id] = quotient + (index < remainder)
    return by_record


async def _claim_record(db: AsyncSession, record: ReviewRecord, window: dict) -> bool:
    insert = (
        postgres_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
    )
    result = await db.execute(
        insert(ReviewSessionOccurrence)
        .values(
            review_record_id=record.id,
            user_id=record.user_id,
            session_request_id=window["request_id"],
        )
        .on_conflict_do_nothing(index_elements=["review_record_id"])
        .returning(ReviewSessionOccurrence.review_record_id)
    )
    return result.scalar_one_or_none() is not None


async def _upsert_subject(
    db: AsyncSession, user_id: int, subject_id: int | None, window: dict, bucket: dict
) -> None:
    insert = (
        postgres_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
    )
    statement = insert(ReviewSession).values(
        user_id=user_id,
        subject_id=subject_id,
        request_id=f"{window['request_id']}:{subject_id if subject_id is not None else 'none'}",
        started_at=window["started_at"],
        finished_at=window["finished_at"],
        status="completed",
        **bucket,
    )
    await db.execute(
        statement.on_conflict_do_update(
            index_elements=["user_id", "request_id"],
            set_={
                **{
                    name: getattr(ReviewSession, name)
                    + getattr(statement.excluded, name)
                    for name in (
                        "duration_sec",
                        "question_count",
                        "correct_count",
                        "wrong_count",
                    )
                },
                "started_at": case(
                    (
                        ReviewSession.started_at < statement.excluded.started_at,
                        ReviewSession.started_at,
                    ),
                    else_=statement.excluded.started_at,
                ),
                "finished_at": case(
                    (
                        ReviewSession.finished_at > statement.excluded.finished_at,
                        ReviewSession.finished_at,
                    ),
                    else_=statement.excluded.finished_at,
                ),
            },
        )
    )


async def persist_review_session(
    db: AsyncSession, user_id: int, window: dict, succeeded: list[dict]
) -> None:
    """Claim each occurrence once; commit claims, timing and grades together.

    Only newly claimed occurrences receive the current segment's duration;
    replayed items never take time from new work. Reusing a segment for
    disjoint work adds atomically instead of losing the second request's time.
    """
    await db.flush()
    request_ids = {str(item["request_id"]) for item in succeeded}
    rows = (
        await db.execute(
            select(
                ReviewRecord,
                func.coalesce(ReviewSchedule.subject_id, Question.subject_id),
            )
            .join(ReviewSchedule, ReviewSchedule.id == ReviewRecord.schedule_id)
            .join(Question, Question.id == ReviewRecord.question_id)
            .where(
                ReviewRecord.user_id == user_id,
                ReviewRecord.request_id.in_(request_ids),
            )
            .order_by(ReviewRecord.id)
        )
    ).all()
    if not rows:
        return
    claimed_rows = []
    for record, subject_id in rows:
        if await _claim_record(db, record, window):
            claimed_rows.append((record, subject_id))
    if not claimed_rows:
        return
    shares = _record_duration_shares(claimed_rows, window["duration_sec"])
    buckets: dict[int | None, dict] = defaultdict(
        lambda: dict(duration_sec=0, question_count=0, correct_count=0, wrong_count=0)
    )
    for record, subject_id in claimed_rows:
        bucket = buckets[subject_id]
        bucket["duration_sec"] += shares[int(record.id)]
        bucket["question_count"] += 1
        bucket["correct_count" if record.is_correct else "wrong_count"] += 1
    for subject_id in sorted(buckets, key=lambda value: (value is None, value or 0)):
        await _upsert_subject(db, user_id, subject_id, window, buckets[subject_id])
