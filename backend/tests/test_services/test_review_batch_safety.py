"""Real isolated regressions for batch locking, timing and error identity."""

import asyncio
from datetime import timedelta

import pytest
from sqlalchemy import func, select

from app.core.time_utils import utcnow
from app.models.admin import QuestionVersion
from app.models.question import Question
from app.models.review_scheduler import (
    ReviewRecord,
    ReviewSchedule,
    ReviewSession,
    ReviewSessionOccurrence,
)
from app.models.wrong_question import WrongQuestion
from app.schemas.review_scheduler import BatchGradeResponse
from app.services import review_scheduler as service
from app.services import wrong_question_service as wrong_service
from tests.review_batch_helpers import (
    legacy_review_item,
    review_item,
    schedules,
    seed_legacy_review,
    timing,
)

pytest_plugins = ["tests.review_concurrency_support"]


@pytest.mark.asyncio
@pytest.mark.parametrize("duplicate", ["exact", "occurrence", "request"])
async def test_batch_duplicate_is_stable_error_and_never_double_counts(
    review_db_factory, duplicate
):
    first = review_item()
    repeated = dict(first)
    if duplicate == "occurrence":
        repeated["request_id"] = "different-request-key"
    if duplicate == "request":
        repeated = review_item(2, request_id=first["request_id"])
    async with review_db_factory() as db:
        payload = await service.grade_batch_review(
            db, 1, [first, repeated], session_meta=timing()
        )
        assert [item["success"] for item in payload["results"]] == [True, False]
        assert payload["results"][1]["error_code"] == "REVIEW_BATCH_DUPLICATE"
        assert payload["results"][1]["algorithm_version"] == "retention_v2"
        assert payload["correct_count"] == 1
        assert payload["wrong_count"] == 0
        replay = await service.grade_batch_review(
            db, 1, [first, repeated], session_meta=timing()
        )
        assert replay == payload
        assert await db.scalar(select(func.count(ReviewRecord.id))) == 1
        rows = (await db.scalars(select(ReviewSession))).all()
        assert sum(row.question_count for row in rows) == 1
        assert sum(row.duration_sec for row in rows) == 60


@pytest.mark.asyncio
async def test_new_segment_replay_cannot_recount_occurrence(review_db_factory):
    async with review_db_factory() as db:
        await service.grade_batch_review(db, 1, [review_item()], session_meta=timing())
        records_before = (await db.execute(select(ReviewRecord.__table__))).all()
        await service.grade_batch_review(
            db,
            1,
            [review_item(), review_item(2)],
            session_meta=timing("another-session"),
        )
        rows = (await db.scalars(select(ReviewSession))).all()
        assert sum(row.question_count for row in rows) == 2
        assert sum(row.duration_sec for row in rows) == 120
        assert (
            await db.execute(select(ReviewRecord.__table__).where(ReviewRecord.id == 1))
        ).all() == records_before


@pytest.mark.asyncio
async def test_legacy_session_replay_is_noop_after_upgrade(review_db_factory):
    async with review_db_factory() as db:
        await seed_legacy_review(db, session_request_id="legacy-session")
        await db.commit()
    async with review_db_factory() as db:
        replay = await service.grade_batch_review(
            db,
            1,
            [legacy_review_item(1, session_request_id="legacy-session")],
            session_meta=timing("legacy-session", 180),
        )
        assert replay["correct_count"] == 1
    async with review_db_factory() as db:
        row = await db.scalar(select(ReviewSession))
        assert (row.question_count, row.duration_sec) == (1, 60)
        assert (
            await db.scalar(
                select(func.count(ReviewSessionOccurrence.review_record_id))
            )
            == 1
        )


@pytest.mark.asyncio
async def test_legacy_segment_mixed_batch_counts_only_new_occurrence(
    review_db_factory,
):
    async with review_db_factory() as db:
        await seed_legacy_review(db, session_request_id="legacy-mixed")
        await db.commit()
    items = [
        legacy_review_item(1, session_request_id="legacy-mixed"),
        review_item(3),
    ]
    async with review_db_factory() as db:
        payload = await service.grade_batch_review(
            db, 1, items, session_meta=timing("legacy-mixed", 60)
        )
        assert payload["correct_count"] == 2
    async with review_db_factory() as db:
        rows = (await db.scalars(select(ReviewSession))).all()
        assert [(row.question_count, row.duration_sec) for row in rows] == [(2, 120)]
        assert (
            await db.scalar(
                select(func.count(ReviewSessionOccurrence.review_record_id))
            )
            == 2
        )
        new_claims = await db.scalar(
            select(func.count(ReviewSessionOccurrence.review_record_id)).where(
                ReviewSessionOccurrence.session_request_id == "legacy-mixed"
            )
        )
        assert new_claims == 1
        assert await db.scalar(select(func.count(ReviewRecord.id))) == 2
    for segment in ("legacy-mixed", "legacy-mixed-other-key"):
        async with review_db_factory() as db:
            replay = await service.grade_batch_review(
                db, 1, items, session_meta=timing(segment, 60)
            )
            assert replay["correct_count"] == 2
    async with review_db_factory() as db:
        rows = (await db.scalars(select(ReviewSession))).all()
        assert [(row.question_count, row.duration_sec) for row in rows] == [(2, 120)]
        assert (
            await db.scalar(
                select(func.count(ReviewSessionOccurrence.review_record_id))
            )
            == 2
        )


@pytest.mark.asyncio
async def test_legacy_segment_new_claim_does_not_recount_old_replay(
    review_db_factory,
):
    async with review_db_factory() as db:
        await seed_legacy_review(db, session_request_id="legacy-order")
        await db.commit()
    async with review_db_factory() as db:
        payload = await service.grade_batch_review(
            db, 1, [review_item(3)], session_meta=timing("legacy-order", 60)
        )
        assert payload["correct_count"] == 1
    async with review_db_factory() as db:
        rows = (await db.scalars(select(ReviewSession))).all()
        assert [(row.question_count, row.duration_sec) for row in rows] == [(2, 120)]
    async with review_db_factory() as db:
        await service.grade_batch_review(
            db,
            1,
            [legacy_review_item(1, session_request_id="legacy-order")],
            session_meta=timing("legacy-order", 60),
        )
    async with review_db_factory() as db:
        rows = (await db.scalars(select(ReviewSession))).all()
        assert [(row.question_count, row.duration_sec) for row in rows] == [(2, 120)]
        assert (
            await db.scalar(
                select(func.count(ReviewSessionOccurrence.review_record_id))
            )
            == 2
        )


@pytest.mark.asyncio
async def test_legacy_segment_concurrent_new_batches_preserve_all_time(
    review_db_factory,
):
    async with review_db_factory() as db:
        await seed_legacy_review(db, session_request_id="legacy-concurrent")
        await db.commit()
    barrier = asyncio.Barrier(2)

    async def submit(question_id):
        async with review_db_factory() as db:
            await barrier.wait()
            return await service.grade_batch_review(
                db,
                1,
                [review_item(question_id)],
                session_meta=timing("legacy-concurrent", 60),
            )

    results = await asyncio.wait_for(asyncio.gather(submit(3), submit(4)), 10)
    assert all(result["correct_count"] == 1 for result in results)
    async with review_db_factory() as db:
        assert await db.scalar(select(func.sum(ReviewSession.question_count))) == 3
        assert await db.scalar(select(func.sum(ReviewSession.duration_sec))) == 180
        assert (
            await db.scalar(
                select(func.count(ReviewSessionOccurrence.review_record_id))
            )
            == 3
        )


@pytest.mark.asyncio
async def test_legacy_segment_failure_rolls_back_claim_and_allows_retry(
    review_db_factory, monkeypatch
):
    from app.services import review_session_persistence

    async with review_db_factory() as db:
        await seed_legacy_review(db, session_request_id="legacy-fail")
        await db.commit()

    original = review_session_persistence._upsert_subject

    async def fail(*args, **kwargs):
        raise RuntimeError("isolated timing persistence failure")

    monkeypatch.setattr(review_session_persistence, "_upsert_subject", fail)
    async with review_db_factory() as db:
        with pytest.raises(RuntimeError, match="isolated timing"):
            await service.grade_batch_review(
                db, 1, [review_item(3)], session_meta=timing("legacy-fail", 60)
            )
        await db.rollback()
    async with review_db_factory() as db:
        assert await db.scalar(select(func.count(ReviewRecord.id))) == 1
        assert (
            await db.scalar(
                select(func.count(ReviewSessionOccurrence.review_record_id))
            )
            == 1
        )
        rows = (await db.scalars(select(ReviewSession))).all()
        assert [(row.question_count, row.duration_sec) for row in rows] == [(1, 60)]
    monkeypatch.setattr(review_session_persistence, "_upsert_subject", original)
    async with review_db_factory() as db:
        payload = await service.grade_batch_review(
            db, 1, [review_item(3)], session_meta=timing("legacy-fail", 60)
        )
        assert payload["correct_count"] == 1
    async with review_db_factory() as db:
        rows = (await db.scalars(select(ReviewSession))).all()
        assert [(row.question_count, row.duration_sec) for row in rows] == [(2, 120)]


@pytest.mark.asyncio
async def test_mixed_session_replay_gives_full_duration_to_new_occurrence(
    review_db_factory,
):
    async with review_db_factory() as db:
        await service.grade_batch_review(
            db, 1, [review_item()], session_meta=timing("mixed-session", 100)
        )
        payload = await service.grade_batch_review(
            db,
            1,
            [review_item(), review_item(3)],
            session_meta=timing("mixed-session", 100),
        )
        assert payload["correct_count"] == 2
        row = await db.scalar(select(ReviewSession))
        assert (row.question_count, row.duration_sec) == (2, 200)


@pytest.mark.asyncio
@pytest.mark.parametrize("same_subject", [False, True])
async def test_concurrent_disjoint_batches_same_session_preserve_all_time(
    review_db_factory, same_subject
):
    barrier = asyncio.Barrier(2)

    async def submit(question_id):
        async with review_db_factory() as db:
            await barrier.wait()
            return await service.grade_batch_review(
                db, 1, [review_item(question_id)], session_meta=timing()
            )

    results = await asyncio.wait_for(
        asyncio.gather(submit(1), submit(3 if same_subject else 2)), 8
    )
    assert all(result["correct_count"] == 1 for result in results)
    async with review_db_factory() as db:
        rows = (await db.scalars(select(ReviewSession))).all()
        assert sum(row.question_count for row in rows) == 2
        assert sum(row.duration_sec for row in rows) == 120
        assert await db.scalar(select(func.count(ReviewRecord.id))) == 2


@pytest.mark.asyncio
async def test_concurrent_identical_batch_has_one_record_and_one_session(
    review_db_factory,
):
    async def submit():
        async with review_db_factory() as db:
            return await service.grade_batch_review(
                db, 1, [review_item(), review_item(2)], session_meta=timing()
            )

    results = await asyncio.wait_for(asyncio.gather(submit(), submit()), 8)
    assert [result["correct_count"] for result in results] == [2, 2]
    async with review_db_factory() as db:
        assert await db.scalar(select(func.count(ReviewRecord.id))) == 2
        assert await db.scalar(select(func.sum(ReviewSession.duration_sec))) == 60


@pytest.mark.asyncio
async def test_session_failure_rolls_back_grades_instead_of_losing_time(
    review_db_factory, monkeypatch
):
    from app.services import review_session_persistence

    async def fail(*args, **kwargs):
        raise RuntimeError("isolated timing persistence failure")

    monkeypatch.setattr(review_session_persistence, "_upsert_subject", fail)
    async with review_db_factory() as db:
        with pytest.raises(RuntimeError, match="isolated timing"):
            await service.grade_batch_review(
                db, 1, [review_item()], session_meta=timing()
            )
        await db.rollback()
    async with review_db_factory() as db:
        assert await db.scalar(select(func.count(ReviewRecord.id))) == 0
        assert (
            await db.scalar(
                select(func.count(ReviewSessionOccurrence.review_record_id))
            )
            == 0
        )
        assert await db.scalar(select(func.count(ReviewSession.id))) == 0
        assert (await db.get(ReviewSchedule, 1)).occurrence_seq == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", ["stale", "missing", "unauthorized"])
async def test_error_version_comes_only_from_owned_schedule(
    review_db_factory, monkeypatch, failure
):
    async with review_db_factory() as db:
        if failure == "stale":
            (await db.get(ReviewSchedule, 1)).question_version_id = 102
            await db.commit()
        if failure == "missing":

            async def missing(*args):
                return {}

            monkeypatch.setattr(service, "load_revision_views", missing)
        payload = await service.grade_batch_review(
            db, 2 if failure == "unauthorized" else 1, [review_item()]
        )
        result = BatchGradeResponse.model_validate(payload).results[0]
        assert result.success is False
        assert result.algorithm_version == (
            "unknown" if failure == "unauthorized" else "retention_v2"
        )
        assert result.correct_answer == ""
        assert result.analysis is None


@pytest.mark.asyncio
async def test_overlapping_rebind_batches_lock_canonically_but_keep_priority_order(
    review_db_factory, monkeypatch
):
    async with review_db_factory() as db:
        for question_id in (1, 2):
            db.add(
                QuestionVersion(
                    id=200 + question_id,
                    question_id=question_id,
                    version=2,
                    subject_id=question_id,
                    content={"text": "updated"},
                    answer="A",
                    difficulty=3,
                    is_active=True,
                )
            )
        await db.commit()
    entered = asyncio.Event()
    first_locked = asyncio.Event()
    original_lock = service.lock_question_review_state
    calls = {}
    first_db = None

    async def controlled_lock(db, **kwargs):
        nonlocal first_db
        calls[db] = calls.get(db, 0) + 1
        if calls[db] == 1:
            if first_db is None:
                first_db = db
            else:
                entered.set()
                await first_locked.wait()
        await original_lock(db, **kwargs)
        if db is first_db and calls[db] == 1:
            first_locked.set()
            await entered.wait()
            await asyncio.sleep(0.02)

    monkeypatch.setattr(service, "lock_question_review_state", controlled_lock)

    async def issue(reverse):
        async with review_db_factory() as db:
            selected = (await schedules(db))[:2]
            if reverse:
                selected.reverse()
            prepared = await service._prepare_latest_review_revisions(
                db, user_id=1, schedules=selected
            )
            await db.commit()
            return [
                (
                    schedule.question_id,
                    schedule.question_version_id,
                    schedule.occurrence_seq,
                )
                for schedule, _ in prepared
            ]

    batches = await asyncio.wait_for(asyncio.gather(issue(False), issue(True)), 8)
    assert batches == [[(1, 201, 1), (2, 202, 1)], [(2, 202, 1), (1, 201, 1)]]


@pytest.mark.asyncio
async def test_overlapping_grade_batches_do_not_deadlock_and_preserve_item_order(
    review_db_factory,
):
    barrier = asyncio.Barrier(2)

    async def submit(items):
        async with review_db_factory() as db:
            await barrier.wait()
            return await service.grade_batch_review(db, 1, items)

    left = await asyncio.wait_for(
        asyncio.gather(
            submit([review_item(2), review_item(1)]),
            submit(
                [review_item(3), review_item(2, request_id="review-request-2-other")]
            ),
        ),
        8,
    )
    assert [[item["question_id"] for item in result["results"]] for result in left] == [
        [2, 1],
        [3, 2],
    ]
    assert sum(result["correct_count"] for result in left) == 3
    assert (
        sum(1 for result in left for item in result["results"] if not item["success"])
        == 1
    )
    async with review_db_factory() as db:
        assert await db.scalar(select(func.count(ReviewRecord.id))) == 3


async def _seed_wrong_question_with_new_revision(db):
    db.add(
        WrongQuestion(
            id=1,
            user_id=1,
            question_id=1,
            question_version_id=101,
            wrong_answer="B",
            error_type="other",
            review_count=1,
            last_review_at=utcnow(),
            is_active=True,
            mastered=False,
        )
    )
    db.add(
        QuestionVersion(
            id=201,
            question_id=1,
            version=2,
            subject_id=1,
            question_type="single_choice",
            content={"text": "revision-two"},
            answer="A",
            difficulty=3,
            is_active=True,
        )
    )
    await db.commit()


@pytest.mark.asyncio
async def test_batch_add_to_review_reloads_version_under_lock(review_db_factory):
    async with review_db_factory() as db:
        await _seed_wrong_question_with_new_revision(db)
    # A batch request that preloaded the wrong-book row before taking any lock
    # (the path that used to race a concurrent record_wrong).
    async with review_db_factory() as batch_db:
        loaded, _ = await wrong_service._load_batch_wrong_questions(batch_db, 1, [1])
        stale = loaded[1]
        assert int(stale.question_version_id) == 101
        async with review_db_factory() as other_db:
            await wrong_service.record_wrong(
                other_db, 1, 1, "C", question_version_id=201, commit=True
            )
        changed = await wrong_service._add_wrong_question_to_review(batch_db, 1, stale)
        await batch_db.commit()
        assert changed is True
    async with review_db_factory() as db:
        wq = await db.get(WrongQuestion, 1)
        schedule = await db.scalar(
            select(ReviewSchedule).where(
                ReviewSchedule.user_id == 1,
                ReviewSchedule.question_id == 1,
            )
        )
        assert int(wq.question_version_id) == 201
        assert int(schedule.question_version_id) == 201
        assert wq.is_active is True and schedule.is_active is True
        assert schedule.mastered is False
        batch = await service.get_next_today_review_batch(db, 1, batch_size=10)
        served = [
            question
            for question in batch["questions"]
            if int(question["question_id"]) == 1
        ]
        assert [int(question["question_version_id"]) for question in served] == [201]
    async with review_db_factory() as db:
        repeated = await wrong_service.batch_operate(db, 1, "add_to_review", [1])
        assert repeated["updated_count"] == 0
        assert repeated["skipped_ids"] == [1]


@pytest.mark.asyncio
async def test_batch_add_to_review_and_record_wrong_interleave_keep_new_version(
    review_db_factory,
):
    async with review_db_factory() as db:
        await _seed_wrong_question_with_new_revision(db)
    barrier = asyncio.Barrier(2)

    async def add_batch():
        async with review_db_factory() as db:
            await barrier.wait()
            return await wrong_service.batch_operate(db, 1, "add_to_review", [1])

    async def record():
        async with review_db_factory() as db:
            await barrier.wait()
            await wrong_service.record_wrong(
                db, 1, 1, "C", question_version_id=201, commit=True
            )
            return True

    await asyncio.wait_for(asyncio.gather(add_batch(), record()), 10)
    async with review_db_factory() as db:
        wq = await db.get(WrongQuestion, 1)
        schedule = await db.scalar(
            select(ReviewSchedule).where(
                ReviewSchedule.user_id == 1,
                ReviewSchedule.question_id == 1,
            )
        )
        assert int(wq.question_version_id) == 201
        assert int(schedule.question_version_id) == 201
        assert wq.is_active is True and schedule.is_active is True


@pytest.mark.asyncio
async def test_stale_mark_mastered_after_remove_is_noop(review_db_factory, monkeypatch):
    async with review_db_factory() as db:
        db.add(
            WrongQuestion(
                id=1,
                user_id=1,
                question_id=1,
                question_version_id=101,
                wrong_answer="B",
                review_count=1,
                last_review_at=utcnow(),
                is_active=True,
                mastered=False,
            )
        )
        await db.commit()
    async with review_db_factory() as holder, review_db_factory() as stale:
        await service._lock_review_user(holder, 1)
        loaded, _ = await wrong_service._load_batch_wrong_questions(holder, 1, [1])
        await wrong_service._batch_remove_from_book(holder, 1, [(1, loaded[1])])
        await holder.flush()
        entered = asyncio.Event()
        original = service._lock_review_user
        calls = 0

        async def observed(db, user_id):
            nonlocal calls
            calls += 1
            if calls == 1:
                entered.set()
            await original(db, user_id)

        monkeypatch.setattr(service, "_lock_review_user", observed)

        async def stale_mark():
            return await service.mark_mastered(stale, 1, 1)

        async def release_removal():
            await entered.wait()
            await holder.commit()
            return True

        stale_result, _released = await asyncio.wait_for(
            asyncio.gather(stale_mark(), release_removal()), 10
        )
        schedule, changed = stale_result
        assert changed is False
        assert schedule is not None
        assert schedule.is_active is False
    async with review_db_factory() as db:
        wq = await db.get(WrongQuestion, 1)
        schedule = await db.get(ReviewSchedule, 1)
        assert wq.is_active is False
        assert wq.mastered is False and wq.mastered_at is None
        assert schedule.is_active is False
        assert schedule.mastered is False
        assert schedule.occurrence_seq == 1
        assert await db.scalar(select(func.count(ReviewRecord.id))) == 0


@pytest.mark.asyncio
async def test_stale_unmark_mastered_after_remove_is_noop(
    review_db_factory, monkeypatch
):
    async with review_db_factory() as db:
        db.add(
            WrongQuestion(
                id=1,
                user_id=1,
                question_id=1,
                question_version_id=101,
                wrong_answer="B",
                review_count=1,
                last_review_at=utcnow(),
                is_active=True,
                mastered=True,
                mastered_at=utcnow() - timedelta(days=1),
            )
        )
        schedule = await db.get(ReviewSchedule, 1)
        schedule.mastered = True
        await db.commit()
    async with review_db_factory() as holder, review_db_factory() as stale:
        await service._lock_review_user(holder, 1)
        loaded, _ = await wrong_service._load_batch_wrong_questions(holder, 1, [1])
        await wrong_service._batch_remove_from_book(holder, 1, [(1, loaded[1])])
        await holder.flush()
        entered = asyncio.Event()
        original = service._lock_review_user
        calls = 0

        async def observed(db, user_id):
            nonlocal calls
            calls += 1
            if calls == 1:
                entered.set()
            await original(db, user_id)

        monkeypatch.setattr(service, "_lock_review_user", observed)

        async def stale_unmark():
            return await service.unmark_mastered(stale, 1, 1)

        async def release_removal():
            await entered.wait()
            await holder.commit()
            return True

        stale_result, _released = await asyncio.wait_for(
            asyncio.gather(stale_unmark(), release_removal()), 10
        )
        schedule, changed = stale_result
        assert changed is False
        assert schedule is not None
        assert schedule.is_active is False
    async with review_db_factory() as db:
        wq = await db.get(WrongQuestion, 1)
        schedule = await db.get(ReviewSchedule, 1)
        assert wq.is_active is False
        assert wq.mastered is True and wq.mastered_at is not None
        assert schedule.is_active is False
        assert schedule.mastered is True
        assert schedule.occurrence_seq == 1
        assert await db.scalar(select(func.count(ReviewRecord.id))) == 0


@pytest.mark.asyncio
async def test_remeoved_wrong_question_can_be_readded_and_mastered(review_db_factory):
    async with review_db_factory() as db:
        db.add(
            WrongQuestion(
                id=1,
                user_id=1,
                question_id=1,
                question_version_id=101,
                wrong_answer="B",
                review_count=1,
                last_review_at=utcnow(),
                is_active=True,
                mastered=True,
                mastered_at=utcnow() - timedelta(days=1),
            )
        )
        schedule = await db.get(ReviewSchedule, 1)
        schedule.mastered = True
        await db.commit()
    async with review_db_factory() as db:
        removed = await wrong_service.batch_operate(db, 1, "remove_from_book", [1])
        assert removed["updated_count"] == 1
    async with review_db_factory() as db:
        blocked = await service.mark_mastered(db, 1, 1)
        assert blocked[1] is False
        assert blocked[0].mastered is True
    async with review_db_factory() as db:
        assert (
            await service.set_mastered_state(
                db, user_id=1, question_id=1, mastered=False
            )
            is False
        )
        await db.rollback()
    async with review_db_factory() as db:
        added = await wrong_service.batch_operate(db, 1, "add_to_review", [1])
        assert added["updated_count"] == 1
    async with review_db_factory() as db:
        schedule, changed = await service.mark_mastered(db, 1, 1)
        assert changed is True
        assert schedule.mastered is True
    async with review_db_factory() as db:
        schedule, changed = await service.unmark_mastered(db, 1, 1)
        assert changed is True
        assert schedule.mastered is False
    async with review_db_factory() as db:
        wq = await db.get(WrongQuestion, 1)
        schedule = await db.get(ReviewSchedule, 1)
        assert wq.is_active is True and schedule.is_active is True
        assert wq.mastered is False and schedule.mastered is False


@pytest.mark.asyncio
@pytest.mark.parametrize("endpoint", ["legacy-list", "next-batch"])
async def test_today_issue_refreshes_closed_rows_under_dual_connection_barrier(
    review_db_factory, monkeypatch, endpoint
):
    """Independent sessions close old candidates while issuance waits to lock."""
    factory = review_db_factory
    async with factory() as db:
        db.add_all(
            [
                WrongQuestion(
                    user_id=1,
                    question_id=question_id,
                    question_version_id=100 + question_id,
                    wrong_answer="B",
                    review_count=1,
                    last_review_at=utcnow(),
                    is_active=True,
                )
                for question_id in (1, 4)
            ]
        )
        db.add(
            Question(
                id=5,
                subject_id=1,
                content={"text": "backfill question"},
                answer="A",
                question_type="single_choice",
                is_active=True,
                review_status="approved",
            )
        )
        await db.flush()
        db.add(
            QuestionVersion(
                id=105,
                question_id=5,
                version=1,
                subject_id=1,
                content={"text": "backfill question"},
                answer="A",
                difficulty=3,
                is_active=True,
            )
        )
        await db.flush()
        db.add(
            ReviewSchedule(
                id=5,
                user_id=1,
                question_id=5,
                question_version_id=105,
                subject_id=1,
                algorithm_version="retention_v2",
                next_review_at=utcnow() - timedelta(days=1),
            )
        )
        await db.commit()

    original = service._lock_questions
    barrier = asyncio.Barrier(2)
    lock_requested = asyncio.Event()
    reader = None

    async def wait_before_locks(db, user_id, question_ids):
        if db is reader:
            lock_requested.set()
            await barrier.wait()
        return await original(db, user_id, question_ids)

    async def issue():
        nonlocal reader
        async with factory() as db:
            reader = db
            if endpoint == "legacy-list":
                return await service.get_today_review(db, 1, limit=10)
            return await service.get_next_today_review_batch(db, 1, batch_size=10)

    async def close_candidates():
        await lock_requested.wait()
        async with factory() as closer:
            removed = await wrong_service.batch_operate(
                closer, 1, "remove_from_book", [1]
            )
            assert removed["updated_count"] == 1
            graded = await service.grade_batch_review(closer, 1, [review_item(2)])
            assert graded["correct_count"] == 1
            await service.mark_mastered(closer, 1, 4)
            deferred = await closer.scalar(
                select(ReviewSchedule).where(ReviewSchedule.id == 3)
            )
            deferred.next_review_at = utcnow() + timedelta(days=5)
            await closer.commit()
        await barrier.wait()

    monkeypatch.setattr(service, "_lock_questions", wait_before_locks)
    issued, _closed = await asyncio.wait_for(
        asyncio.gather(issue(), close_candidates()), 15
    )
    if endpoint == "legacy-list":
        assert issued["total_today"] == 1
        assert [question["question_id"] for question in issued["questions"]] == [5]
    else:
        assert [question["question_id"] for question in issued["questions"]] == [5]
        assert issued["today_due_count"] == 3
        assert issued["today_completed_count"] == 2
        assert issued["today_remaining_count"] == 1


@pytest.mark.asyncio
async def test_orphan_schedule_mastery_completes_today_and_never_stalls(
    review_db_factory,
):
    """A schedule without a wrong-book row is still a real, completable task.

    Historical/manual data can leave the schedule behind after its wrong-book
    row is gone. Mastering it must consume the task and count the completion
    (schedule-owned ``mastered_at``) instead of shrinking the denominator or
    becoming a silent no-op that keeps today's window open forever.
    """
    async with review_db_factory() as db:
        reviewed = await service.grade_batch_review(db, 1, [review_item(2)])
        assert reviewed["correct_count"] == 1
    async with review_db_factory() as db:
        before = await service.get_today_review_overview(db, 1)
        assert before["today_due_count"] == 4
        assert before["today_completed_count"] == 1
        assert before["today_remaining_count"] == 3
        schedule, changed = await service.mark_mastered(db, 1, 1)
        assert schedule is not None
        assert changed is True
        assert schedule.mastered is True
        assert schedule.mastered_at is not None
        after_master = await service.get_today_review_overview(db, 1)
        assert after_master["today_due_count"] == before["today_due_count"]
        assert after_master["today_completed_count"] == 2
        assert after_master["today_remaining_count"] == 2
        assert 1 not in after_master["remaining_question_ids"]

    # No wrong-book row may be fabricated to close the task.
    async with review_db_factory() as db:
        assert (
            await db.scalar(
                select(func.count(WrongQuestion.id)).where(
                    WrongQuestion.user_id == 1, WrongQuestion.question_id == 1
                )
            )
            == 0
        )

    # A mastered orphan is no longer issuable, so it cannot reappear in a batch.
    async with review_db_factory() as db:
        batch = await service.get_next_today_review_batch(db, 1, batch_size=10)
        issued = [question["question_id"] for question in batch["questions"]]
        assert 1 not in issued
        assert batch["today_completed_count"] == 2
        assert batch["today_remaining_count"] == 2

    async with review_db_factory() as db:
        schedule, changed = await service.unmark_mastered(db, 1, 1)
        assert changed is True
        assert schedule.mastered is False
        assert schedule.mastered_at is None
        unmastered = await service.get_today_review_overview(db, 1)
        assert unmastered["today_due_count"] == before["today_due_count"]
        assert unmastered["today_completed_count"] == 1
        assert unmastered["today_remaining_count"] == 3
        assert 1 in unmastered["remaining_question_ids"]
