"""Task-flow counts stay complete while question hydration stays bounded."""

from datetime import datetime, timedelta
from unittest.mock import AsyncMock

import pytest

from app.models.admin import QuestionVersion
from app.models.question import Question
from app.models.review_scheduler import ReviewSchedule
from app.models.wrong_question import WrongQuestion
from app.services import wrong_question_service as service
from tests.test_features.test_wrong_question_batch import _add_user, _close_db, _make_db


@pytest.mark.asyncio
async def test_recent_question_moves_into_rest_after_fourteen_days(monkeypatch):
    engine, db, path = await _make_db()
    clock = [datetime(2026, 11, 30, 3)]
    created = clock[0] - timedelta(days=14)
    monkeypatch.setattr(service, "utcnow", lambda: clock[0])
    monkeypatch.setattr(service, "shanghai_today_boundaries", lambda: (clock[0], clock[0]))
    monkeypatch.setattr(service, "load_question_kps", AsyncMock(return_value={}))
    try:
        await _add_user(db, 1)
        db.add(Question(
            id=1, subject_id=1, content={"text": "boundary"}, answer="A",
            is_active=True, review_status="approved", current_version_id=900001,
        ))
        db.add(QuestionVersion(
            id=900001, question_id=1, version=1,
            content={"text": "boundary"}, answer="A", difficulty=3,
        ))
        db.add(WrongQuestion(
            id=1, user_id=1, question_id=1, question_version_id=900001,
            wrong_answer="B", review_count=1, mastered=False, is_active=True,
            created_at=created, updated_at=created,
        ))
        await db.commit()
        for advance, recent_total, rest_total in [(0, 1, 0), (1, 0, 1)]:
            clock[0] += timedelta(seconds=advance)
            flow = await service.get_task_flow(db, 1)
            groups = {group["key"]: group for group in flow["groups"]}
            assert groups["recent_added"]["total"] == recent_total
            assert sum(groups[key]["total"] for key in ("today_due", "to_consolidate")) == rest_total
            assert flow["summary"]["total_count"] == 1
            queue = await service.get_navigation_ids(db, 1, group="rest")
            assert queue == {"ids": [1] if rest_total else [], "total": rest_total}
            assert [row["id"] for row in groups["to_consolidate"]["items"]] == queue["ids"]
    finally:
        await _close_db(engine, db, path)


@pytest.mark.asyncio
async def test_large_book_counts_all_rows_but_only_hydrates_group_previews(monkeypatch):
    engine, db, path = await _make_db()
    now = datetime(2026, 11, 19, 3)
    monkeypatch.setattr(service, "utcnow", lambda: now)
    monkeypatch.setattr(service, "shanghai_today_boundaries", lambda: (now, now))
    kp_loader = AsyncMock(return_value={})
    monkeypatch.setattr(service, "load_question_kps", kp_loader)
    projected = []
    real_project = service._wrong_list_item

    def project(row, kp_map):
        projected.append(row[0].id)
        return real_project(row, kp_map)

    monkeypatch.setattr(service, "_wrong_list_item", project)
    try:
        await _add_user(db, 1)
        await _add_user(db, 2)
        expected = {key: [] for key, _ in service._TASK_FLOW_GROUPS}
        for index in range(604):
            qid, revision = 1000 + index, 901000 + index
            bucket = index % 5
            db.add(Question(
                id=qid, subject_id=1, content={"text": f"question {index}"}, answer="A",
                is_active=index != 600,
                review_status="draft" if index == 601 else "approved",
                current_version_id=revision,
            ))
            db.add(QuestionVersion(
                id=revision, question_id=qid, version=1,
                content={"text": "revision"}, answer="A", difficulty=3,
            ))
            db.add(WrongQuestion(
                id=qid, user_id=2 if index == 602 else 1,
                question_id=qid, question_version_id=revision, wrong_answer="B",
                review_count=5 if bucket in (0, 1) else 1, mastered=bucket == 4,
                is_active=index != 603, updated_at=now,
                created_at=now - timedelta(days=60 if bucket == 3 else 1),
            ))
            if index < 600:
                expected[service._TASK_FLOW_GROUPS[bucket][0]].append(qid)
            if bucket == 0:
                db.add(ReviewSchedule(
                    user_id=1, question_id=qid, question_version_id=revision,
                    next_review_at=now - timedelta(hours=1), mastered=False,
                ))
        await db.commit()

        flow = await service.get_task_flow(db, 1, preview_size=2)

        assert flow["summary"] == {
            "total_count": 600, "mastered_count": 120,
            "high_frequency_count": 240, "today_due_count": 120,
        }
        assert len(projected) == 10
        assert len(kp_loader.await_args.args[1]) == 10
        for group in flow["groups"]:
            assert group["total"] == 120
            assert [item["id"] for item in group["items"]] == sorted(
                expected[group["key"]], reverse=True
            )[:2]

        # Detail queues contain all IDs, and never hydrate another question body.
        all_ids = sorted(sum(expected.values(), []), reverse=True)
        result = await service.get_navigation_ids(db, 1)
        assert result == {"ids": all_ids, "total": 600}
        for key in ("high_frequency", "recent_added", "mastered", "rest"):
            expected_ids = (expected["today_due"] + expected["to_consolidate"]
                            if key == "rest" else expected[key])
            queue = await service.get_navigation_ids(db, 1, group=key)
            assert queue == {"ids": sorted(expected_ids, reverse=True), "total": len(expected_ids)}
        assert len(projected) == 10
        assert kp_loader.await_count == 1
        assert await service.get_navigation_ids(db, 1, allowed_subject_ids=set()) == {"ids": [], "total": 0}
        assert await service.get_navigation_ids(db, 1, error_type="careless") == {"ids": [], "total": 0}
        assert await service.get_navigation_ids(db, 1, subject_id=999) == {"ids": [], "total": 0}
        assert await service.get_navigation_ids(db, 1, topic="不存在的知识点") == {"ids": [], "total": 0}
        recent = await service.get_navigation_ids(db, 1, date_from=now.date())
        assert recent == {"ids": [], "total": 0}
        older = await service.get_navigation_ids(db, 1, date_to=(now - timedelta(days=30)).date())
        assert older["ids"] == sorted(expected["to_consolidate"], reverse=True)
        with pytest.raises(ValueError):
            await service.get_navigation_ids(db, 1, group="unknown")
    finally:
        await _close_db(engine, db, path)
