"""Delivery history must not permanently block account unification."""

import pytest
from sqlalchemy import select

from app.models.practice_record import PracticeRecord
from app.models.task_outbox import TaskOutbox
from app.models.user import User
from tests.test_api import test_user_mini_binding as fixtures
from tests.test_api.test_user_mini_binding import MINI, bearer, decide, start

binding = fixtures.binding


async def lookup(binding, row):
    return await binding[0].post(
        MINI + "/lookup",
        json={"locator": row["code"], "supports_user_unification": True},
        headers=bearer(binding[3]),
    )


async def seed(
    binding, side, status, *, pending_record=False, task_type="answer_projection"
):
    _, factory, web, mini, _ = binding
    owner = web if side == "web" else mini
    async with factory() as db:
        task = TaskOutbox(
            task_id="binding-projection-fixture",
            task_type=task_type,
            owner_user_id=owner.id,
            payload={"practice_record_id": 1},
            status=status,
        )
        db.add(task)
        record = PracticeRecord(
            user_id=owner.id,
            question_id=1,
            question_version_id=1,
            subject_id=1,
            user_answer="A",
            is_correct=True,
            projection_state="pending" if pending_record else "completed",
        )
        db.add(record)
        await db.commit()
        return task.id, record.id, owner.id


@pytest.mark.asyncio
@pytest.mark.parametrize("side", ["web", "miniprogram"])
@pytest.mark.parametrize("status", ["published", "completed", "failed", "cancelled"])
async def test_terminal_delivery_history_allows_merge_without_replaying_tasks(
    binding, side, status
):
    row = (await start(binding)).json()
    task_id, record_id, original_owner = await seed(binding, side, status)
    preview = await lookup(binding, row)
    assert preview.status_code == 200, preview.text
    response = await decide(binding, row)
    assert response.status_code == 200, response.text
    async with binding[1]() as db:
        task = await db.get(TaskOutbox, task_id)
        record = await db.get(PracticeRecord, record_id)
        assert task.status == status and task.owner_user_id == original_owner
        assert record.user_id == binding[3].id
        assert len(list(await db.scalars(select(PracticeRecord)))) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("side", ["web", "miniprogram"])
@pytest.mark.parametrize("status", ["pending", "leased", "unrecognized"])
async def test_undelivered_or_unknown_tasks_still_block_preview_and_final_merge(
    binding, side, status
):
    row = (await start(binding)).json()
    await seed(binding, side, status)
    for response in [await lookup(binding, row), await decide(binding, row)]:
        assert response.status_code == 409
        assert "ACCOUNT_SYNC_PENDING" in response.text
    async with binding[1]() as db:
        assert (await db.get(User, binding[2].id)).lifecycle_status == "active"


@pytest.mark.asyncio
@pytest.mark.parametrize("side", ["web", "miniprogram"])
async def test_published_delivery_does_not_bypass_pending_business_projection(
    binding, side
):
    row = (await start(binding)).json()
    await seed(binding, side, "published", pending_record=True)
    for response in [await lookup(binding, row), await decide(binding, row)]:
        assert response.status_code == 409
        assert "ACCOUNT_SYNC_PENDING" in response.text


@pytest.mark.asyncio
async def test_finished_unknown_source_task_domain_still_requires_migration_policy(
    binding,
):
    row = (await start(binding)).json()
    await seed(binding, "web", "published", task_type="unreviewed_task")
    for response in [await lookup(binding, row), await decide(binding, row)]:
        assert response.status_code == 409
        assert "ACCOUNT_DATA_UNSUPPORTED" in response.text
