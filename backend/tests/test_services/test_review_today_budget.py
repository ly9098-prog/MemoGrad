"""Isolated regressions for today's soft review budget and completion state."""

from datetime import timedelta

import pytest
from sqlalchemy import select

from app.core.time_utils import shanghai_today, shanghai_today_boundaries, utcnow
from app.models.admin import QuestionVersion
from app.models.question import Question
from app.models.review_scheduler import ReviewRecord, ReviewSchedule
from app.models.study_plan import StudyPlan
from app.models.wrong_question import WrongQuestion
from app.services import review_scheduler as service
from app.services.review_exam_planning import order_review_schedules
from tests.review_batch_helpers import schedules

pytest_plugins = ["tests.review_concurrency_support"]


async def _extend_to_50_due(db):
    db.add_all(
        [
            Question(
                id=qid,
                subject_id=1 if qid % 2 else 2,
                content={"text": f"question {qid}"},
                answer="A",
                question_type="single_choice",
                is_active=True,
                review_status="approved",
            )
            for qid in range(5, 51)
        ]
    )
    await db.flush()
    db.add_all(
        [
            QuestionVersion(
                id=100 + qid,
                question_id=qid,
                version=1,
                subject_id=1 if qid % 2 else 2,
                question_type="single_choice",
                content={"text": f"question {qid}"},
                answer="A",
                difficulty=3,
                is_active=True,
            )
            for qid in range(5, 51)
        ]
    )
    await db.flush()
    db.add_all(
        [
            ReviewSchedule(
                id=qid,
                user_id=1,
                question_id=qid,
                question_version_id=100 + qid,
                subject_id=1 if qid % 2 else 2,
                algorithm_version="retention_v2",
                next_review_at=utcnow() - timedelta(days=1),
            )
            for qid in range(5, 51)
        ]
    )
    await db.commit()


async def _seed_budget_setup(db, *, daily_minutes=90, target_date=None):
    await _extend_to_50_due(db)
    db.add(
        StudyPlan(
            user_id=1,
            target_date=target_date or shanghai_today() + timedelta(days=200),
            daily_minutes=daily_minutes,
            weekly_days=6,
            is_active=True,
        )
    )
    await db.commit()


async def _complete_today(
    db,
    question_ids,
    *,
    reviewed_at=None,
    next_review_at=None,
):
    stamp = reviewed_at or utcnow()
    for qid in question_ids:
        db.add(
            ReviewRecord(
                user_id=1,
                question_id=qid,
                question_version_id=100 + qid,
                request_id=f"today-completed-{qid}",
                occurrence_seq=0,
                user_answer="A",
                is_correct=True,
                schedule_id=qid,
                rating=4,
                algorithm_version="retention_v2",
                interval_after=2,
                ease_factor_after=2.5,
                reviewed_at=stamp,
            )
        )
        schedule = await db.get(ReviewSchedule, qid)
        schedule.next_review_at = next_review_at or (stamp + timedelta(days=2))
        schedule.last_reviewed_at = stamp
        schedule.occurrence_seq = 1
    await db.commit()


async def _master_today(db, question_ids, *, stamp=None):
    stamp = stamp or utcnow()
    for qid in question_ids:
        wq = await db.scalar(
            select(WrongQuestion).where(
                WrongQuestion.user_id == 1,
                WrongQuestion.question_id == qid,
            )
        )
        if wq is None:
            wq = WrongQuestion(
                user_id=1,
                question_id=qid,
                question_version_id=100 + qid,
                wrong_answer="B",
                review_count=1,
                last_review_at=stamp,
                is_active=True,
            )
            db.add(wq)
        wq.mastered = True
        wq.mastered_at = stamp
        schedule = await db.get(ReviewSchedule, qid)
        schedule.mastered = True
        # The schedule owns the mastery event; the overview reads this column.
        schedule.mastered_at = stamp
    await db.commit()


@pytest.mark.asyncio
async def test_overview_budget_subtracts_today_completed_and_matches_next_batch(
    review_db_factory,
):
    async with review_db_factory() as db:
        await _seed_budget_setup(db)
    async with review_db_factory() as db:
        await _complete_today(db, range(1, 11))
    async with review_db_factory() as db:
        overview = await service.get_today_review_overview(db, 1)
        assert overview["today_due_count"] == 50
        assert overview["today_completed_count"] == 10
        assert overview["today_remaining_count"] == 40
        assert overview["budget_source"] == "study_plan"
        assert overview["recommended_today_count"] == 35
        assert overview["beyond_recommended_count"] == 5
        batch = await service.get_next_today_review_batch(db, 1, batch_size=10)
        assert batch["today_due_count"] == overview["today_due_count"]
        assert batch["today_completed_count"] == overview["today_completed_count"]
        assert batch["today_remaining_count"] == overview["today_remaining_count"]
        today_start, _ = shanghai_today_boundaries()
        completed_ids = set(range(1, 11))
        pending = [
            schedule
            for schedule in await schedules(db)
            if schedule.question_id not in completed_ids
        ]
        expected = order_review_schedules(
            pending,
            weak_question_ids=set(),
            today_start=today_start,
            rotation=10,
            interleave=True,
        )
        assert [question["question_id"] for question in batch["questions"]] == [
            schedule.question_id for schedule in expected[:10]
        ]


@pytest.mark.asyncio
async def test_overview_budget_exhausted_beyond_still_serves_batches(
    review_db_factory,
):
    async with review_db_factory() as db:
        await _seed_budget_setup(db)
    async with review_db_factory() as db:
        await _complete_today(db, range(1, 46))
    async with review_db_factory() as db:
        overview = await service.get_today_review_overview(db, 1)
        assert overview["today_completed_count"] == 45
        assert overview["today_remaining_count"] == 5
        assert overview["recommended_today_count"] == 0
        assert overview["beyond_recommended_count"] == 5
        batch = await service.get_next_today_review_batch(db, 1, batch_size=10)
        assert batch["today_completed_count"] == 45
        assert batch["today_remaining_count"] == 5
        assert [question["question_id"] for question in batch["questions"]] == [
            46,
            47,
            48,
            49,
            50,
        ]
        assert [question["priority_reason"] for question in batch["questions"]] == [
            "逾期优先"
        ] * 5
    async with review_db_factory() as db:
        await _complete_today(db, [46, 47, 48])
    async with review_db_factory() as db:
        overview = await service.get_today_review_overview(db, 1)
        assert overview["today_completed_count"] == 48
        assert overview["today_remaining_count"] == 2
        assert overview["recommended_today_count"] == 0
        assert overview["beyond_recommended_count"] == 2


@pytest.mark.asyncio
async def test_overview_budget_manual_mastery_dedup_and_shanghai_day_boundary(
    review_db_factory,
):
    today_start, _ = shanghai_today_boundaries()
    async with review_db_factory() as db:
        await _seed_budget_setup(db)
    async with review_db_factory() as db:
        await _complete_today(db, list(range(1, 11)) + [49])
        await _complete_today(
            db,
            [50],
            reviewed_at=today_start - timedelta(seconds=1),
            next_review_at=today_start + timedelta(hours=1),
        )
        await _master_today(db, [1, 11])
    async with review_db_factory() as db:
        overview = await service.get_today_review_overview(db, 1)
        assert overview["today_due_count"] == 50
        assert overview["today_completed_count"] == 12
        assert overview["today_remaining_count"] == 38
        assert overview["recommended_today_count"] == 33
        assert overview["beyond_recommended_count"] == 5
        assert 50 in overview["remaining_question_ids"]
        assert 49 not in overview["remaining_question_ids"]


@pytest.mark.asyncio
async def test_mastery_completion_requires_shanghai_event_timestamp_and_dedupes(
    review_db_factory,
):
    today_start, today_end = shanghai_today_boundaries()
    async with review_db_factory() as db:
        await _seed_budget_setup(db)
    async with review_db_factory() as db:
        await _complete_today(
            db,
            [1],
            reviewed_at=today_start,
            next_review_at=today_end + timedelta(seconds=1),
        )
        current = today_end - timedelta(microseconds=1)
        await _master_today(db, [1, 2], stamp=current)
        # q3/q4 keep a stale/missing schedule event even though the wrong-book
        # row claims today: the review schedule owns the mastery event.
        stale = await db.get(ReviewSchedule, 3)
        stale.mastered = True
        stale.mastered_at = today_start - timedelta(microseconds=1)
        missing = await db.get(ReviewSchedule, 4)
        missing.mastered = True
        missing.mastered_at = None
        # q5 is an orphan schedule mastered today: it must count the completion.
        orphan = await db.get(ReviewSchedule, 5)
        orphan.mastered = True
        orphan.mastered_at = current
        db.add_all(
            [
                WrongQuestion(
                    user_id=1,
                    question_id=3,
                    question_version_id=103,
                    wrong_answer="B",
                    review_count=1,
                    last_review_at=current,
                    mastered=True,
                    mastered_at=today_start - timedelta(microseconds=1),
                    is_active=True,
                ),
                WrongQuestion(
                    user_id=1,
                    question_id=4,
                    question_version_id=104,
                    wrong_answer="B",
                    review_count=1,
                    last_review_at=current,
                    mastered=True,
                    mastered_at=None,
                    is_active=True,
                ),
            ]
        )
        await db.commit()
    async with review_db_factory() as db:
        overview = await service.get_today_review_overview(db, 1)
        # q3/q4 were mastered before today (or carry no legacy event), so they
        # belong to an earlier day's work and must not pad today's denominator.
        assert overview["today_due_count"] == 48
        assert overview["today_completed_count"] == 3
        assert overview["today_remaining_count"] == 45
        assert set(overview["completed_question_ids"]) == {1, 2, 5}


@pytest.mark.asyncio
async def test_overview_budget_sprint_reduction_and_default_without_plan(
    review_db_factory,
):
    today = shanghai_today()
    async with review_db_factory() as db:
        await _seed_budget_setup(db, target_date=today + timedelta(days=10))
    async with review_db_factory() as db:
        await _complete_today(db, range(1, 11))
    async with review_db_factory() as db:
        overview = await service.get_today_review_overview(db, 1)
        assert overview["exam_phase"] == "sprint"
        assert overview["budget_source"] == "study_plan"
        assert overview["recommended_today_count"] == 24
        assert overview["beyond_recommended_count"] == 16
        plan = await db.scalar(select(StudyPlan).where(StudyPlan.user_id == 1))
        plan.is_active = False
        await db.commit()
    async with review_db_factory() as db:
        overview = await service.get_today_review_overview(db, 1)
        assert overview["budget_source"] == "default"
        assert overview["recommended_today_count"] == 30
        assert overview["beyond_recommended_count"] == 10
