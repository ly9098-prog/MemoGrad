"""Outbox fairness, missing-state classification and dispatcher coordination."""

from __future__ import annotations

import asyncio
from datetime import timedelta
from types import SimpleNamespace

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core import database
from app.core.time_utils import utcnow
from app.models.task_outbox import TaskOutbox
from app.services import outbox_service
from app.services.outbox_runtime import REDIS_BACKOFF_INITIAL_SEC
from app.services.outbox_service import (
    _coordinate_duplicate_publish,
    mark_outbox_published_for_task,
    reconcile,
    run_outbox_dispatcher,
)
from app.services.task_queue_contract import EnqueueResult

pytestmark = pytest.mark.asyncio


class FakeQueue:
    def __init__(
        self,
        *,
        states=None,
        receipts=(),
        idempotency=(),
        clear_result=True,
        retry_result=True,
    ):
        self.states = dict(states or {})
        self.receipts = set(receipts)
        self.idempotency = set(idempotency)
        self.clear_result = clear_result
        self.retry_result = retry_result
        self.calls: list[str] = []
        self.cleared: list[str] = []
        self.retried: list[tuple[str, str]] = []

    async def get_task_v2(self, task_id: str):
        self.calls.append(task_id)
        return self.states.get(task_id)

    async def has_completion_receipt_v2(self, task_id: str) -> bool:
        return task_id in self.receipts

    async def has_idempotency_v2(self, task_id: str) -> bool:
        return task_id in self.idempotency

    async def clear_stale_idempotency_v2(self, task_id: str) -> bool:
        self.cleared.append(task_id)
        if self.clear_result and task_id in self.idempotency:
            self.idempotency.discard(task_id)
            return True
        return False

    async def retry_from_dead_v2(self, task_type: str, task_id: str) -> bool:
        self.retried.append((task_type, task_id))
        return self.retry_result


@pytest_asyncio.fixture
async def outbox_db(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'outbox.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(lambda sync: TaskOutbox.__table__.create(sync))
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        yield engine, factory
    finally:
        await engine.dispose()


async def add_row(
    factory,
    task_id: str,
    status: str,
    *,
    updated_at=None,
    published_at=None,
    lease_token=None,
    lease_expires_at=None,
    retry_count=0,
) -> TaskOutbox:
    now = updated_at or utcnow()
    expiry = lease_expires_at
    if lease_token and expiry is None:
        expiry = now + timedelta(minutes=5)
    async with factory() as db:
        row = TaskOutbox(
            task_id=task_id,
            task_type="owned_recovery",
            payload={"synthetic": True},
            schema_version=2,
            status=status,
            lease_token=lease_token,
            lease_expires_at=expiry,
            published_at=published_at,
            retry_count=retry_count,
            created_at=now,
            updated_at=now,
        )
        db.add(row)
        await db.commit()
        await db.refresh(row)
        return row


async def load_row(factory, task_id: str) -> TaskOutbox:
    async with factory() as db:
        row = await db.scalar(
            select(TaskOutbox).where(TaskOutbox.task_id == task_id)
        )
        assert row is not None
        return row


async def test_reconcile_services_leased_rows_before_published_head(
    outbox_db, monkeypatch
):
    _, factory = outbox_db
    monkeypatch.setattr(outbox_service, "_reconcile_published_cursor", 0)
    now = utcnow()
    for index in range(60):
        await add_row(
            factory,
            f"published-{index:02d}",
            "published",
            updated_at=now - timedelta(days=1),
            published_at=now - timedelta(days=1),
        )
    for index in range(2):
        await add_row(
            factory,
            f"leased-{index}",
            "leased",
            updated_at=now - timedelta(hours=1),
            lease_token=f"lease-{index}",
        )
    states = {f"published-{index:02d}": {"status": "pending"} for index in range(60)}
    states.update({f"leased-{index}": {"status": "processing"} for index in range(2)})
    queue = FakeQueue(states=states)

    async with factory() as db:
        stats = await reconcile(db, queue, batch_size=50)

    assert stats["fixed_publish"] == 2
    assert (await load_row(factory, "leased-0")).status == "published"
    assert (await load_row(factory, "leased-1")).status == "published"


async def test_reconcile_published_rotation_covers_more_than_one_batch(
    outbox_db, monkeypatch
):
    _, factory = outbox_db
    monkeypatch.setattr(outbox_service, "_reconcile_published_cursor", 0)
    now = utcnow()
    for index in range(60):
        await add_row(
            factory,
            f"published-{index:02d}",
            "published",
            updated_at=now - timedelta(days=1),
            published_at=now - timedelta(days=1),
        )
    queue = FakeQueue(
        states={
            f"published-{index:02d}": {"status": "pending"} for index in range(60)
        }
    )

    async with factory() as db:
        first = await reconcile(db, queue, batch_size=50)
    first_ids = {item for item in queue.calls if item != "__outbox_reconcile_health_probe__"}
    queue.calls.clear()
    async with factory() as db:
        second = await reconcile(db, queue, batch_size=50)
    second_ids = {item for item in queue.calls if item != "__outbox_reconcile_health_probe__"}

    assert first["checked"] == 50 and second["checked"] == 50
    assert first_ids != second_ids
    assert first_ids | second_ids == {f"published-{index:02d}" for index in range(60)}


async def test_reconcile_distinguishes_receipt_legacy_and_lost_task(
    outbox_db, monkeypatch
):
    _, factory = outbox_db
    monkeypatch.setattr(outbox_service, "_reconcile_published_cursor", 0)
    now = utcnow()
    await add_row(
        factory,
        "receipt-task",
        "published",
        updated_at=now - timedelta(hours=2),
        published_at=now - timedelta(hours=2),
    )
    await add_row(
        factory,
        "legacy-task",
        "published",
        updated_at=now - timedelta(days=2),
        published_at=now - timedelta(days=2),
    )
    await add_row(
        factory,
        "stale-task",
        "published",
        updated_at=now - timedelta(hours=1),
        published_at=now - timedelta(hours=1),
    )
    await add_row(
        factory,
        "lost-task",
        "published",
        updated_at=now - timedelta(hours=1),
        published_at=now - timedelta(hours=1),
    )
    await add_row(
        factory,
        "leased-receipt",
        "leased",
        updated_at=now - timedelta(minutes=10),
        lease_token="lease-receipt",
    )
    await add_row(
        factory,
        "leased-pending",
        "leased",
        updated_at=now - timedelta(minutes=10),
        lease_token="lease-pending",
    )
    queue = FakeQueue(
        receipts={"receipt-task", "leased-receipt"},
        idempotency={"receipt-task", "legacy-task", "stale-task"},
    )

    async with factory() as db:
        stats = await reconcile(db, queue, batch_size=50)

    assert stats["errors"] == 0
    assert (await load_row(factory, "receipt-task")).status == "published"
    assert (await load_row(factory, "legacy-task")).status == "published"
    assert (await load_row(factory, "stale-task")).status == "pending"
    assert (await load_row(factory, "lost-task")).status == "pending"
    assert (await load_row(factory, "leased-receipt")).status == "published"
    assert (await load_row(factory, "leased-pending")).status == "leased"
    assert queue.cleared == ["stale-task"]
    assert "stale-task" not in queue.idempotency


async def test_duplicate_publish_coordination_handles_dead_and_missing_states():
    now = utcnow()

    def outbox(task_id):
        return SimpleNamespace(
            task_id=task_id,
            task_type="owned_recovery",
            published_at=now,
            updated_at=now,
        )

    dead = FakeQueue(states={"dead-task": {"status": "dead"}})
    assert await _coordinate_duplicate_publish(
        dead, outbox("dead-task")
    ) == "accepted"
    assert dead.retried == [("owned_recovery", "dead-task")]

    corrupt = FakeQueue(states={"bad-task": {"status": "corrupt"}})
    assert await _coordinate_duplicate_publish(
        corrupt, outbox("bad-task")
    ) == "terminal"

    stale = FakeQueue(idempotency={"stale-task"})
    assert await _coordinate_duplicate_publish(
        stale, outbox("stale-task")
    ) == "retry_stale"
    assert stale.cleared == ["stale-task"]

    completed = FakeQueue(receipts={"completed-task"})
    assert await _coordinate_duplicate_publish(
        completed,
        outbox("completed-task"),
    ) == "accepted"


async def test_mark_outbox_published_for_task_fences_terminal_states(outbox_db):
    _, factory = outbox_db
    for status in ("pending", "leased", "failed", "published", "cancelled"):
        await add_row(factory, f"align-{status}", status)

    async with factory() as db:
        for status in ("pending", "leased", "failed", "published", "cancelled"):
            await mark_outbox_published_for_task(db, f"align-{status}")

    assert (await load_row(factory, "align-pending")).status == "published"
    assert (await load_row(factory, "align-leased")).status == "published"
    assert (await load_row(factory, "align-failed")).status == "published"
    assert (await load_row(factory, "align-published")).status == "published"
    assert (await load_row(factory, "align-cancelled")).status == "cancelled"


async def test_mark_outbox_published_for_task_preserves_active_lease(outbox_db):
    _, factory = outbox_db
    now = utcnow()
    await add_row(
        factory,
        "active-lease",
        "leased",
        lease_token="active-token",
        lease_expires_at=now + timedelta(minutes=5),
    )
    await add_row(
        factory,
        "expired-lease",
        "leased",
        lease_token="expired-token",
        lease_expires_at=now - timedelta(minutes=1),
    )
    await add_row(factory, "pending-align", "pending")
    await add_row(factory, "failed-align", "failed")

    async with factory() as db:
        assert await mark_outbox_published_for_task(db, "active-lease") == 0
        assert await mark_outbox_published_for_task(db, "expired-lease") == 1
        assert await mark_outbox_published_for_task(db, "pending-align") == 1
        assert await mark_outbox_published_for_task(db, "failed-align") == 1

    active = await load_row(factory, "active-lease")
    assert active.status == "leased"
    assert active.lease_token == "active-token"
    assert active.lease_expires_at is not None
    for task_id in ("expired-lease", "pending-align", "failed-align"):
        row = await load_row(factory, task_id)
        assert row.status == "published"
        assert row.lease_token is None
        assert row.lease_expires_at is None
        assert row.published_at is not None

    async with factory() as db:
        row = await db.scalar(
            select(TaskOutbox).where(TaskOutbox.task_id == "active-lease")
        )
        assert row is not None
        row.lease_expires_at = now - timedelta(seconds=1)
        await db.commit()
    async with factory() as db:
        assert await mark_outbox_published_for_task(db, "active-lease") == 1
    assert (await load_row(factory, "active-lease")).status == "published"


async def _run_dispatcher_once(monkeypatch, factory, enqueue_fn, task_queue):
    sleeps = []

    async def stop_after_sleep(seconds):
        sleeps.append(seconds)
        raise asyncio.CancelledError

    monkeypatch.setattr(database, "async_session", factory)
    monkeypatch.setattr(outbox_service.asyncio, "sleep", stop_after_sleep)
    await run_outbox_dispatcher(
        enqueue_fn,
        poll_interval=0,
        batch_size=1,
        task_queue=task_queue,
    )
    return sleeps


async def test_dispatcher_pauses_infrastructure_failure_without_retry_budget(
    outbox_db, monkeypatch
):
    _, factory = outbox_db
    await add_row(factory, "infra-task", "pending")

    async def enqueue(*_args, **_kwargs):
        return EnqueueResult(
            accepted=False,
            task_id=None,
            reason="redis_unavailable",
            retry_after=30,
        )

    sleeps = await _run_dispatcher_once(
        monkeypatch, factory, enqueue, FakeQueue()
    )

    row = await load_row(factory, "infra-task")
    assert row.status == "pending"
    assert row.retry_count == 0
    assert "redis_unavailable" in (row.error_message or "")
    assert sleeps and sleeps[0] == REDIS_BACKOFF_INITIAL_SEC


async def test_dispatcher_requeues_dead_duplicate_and_publishes_outbox(
    outbox_db, monkeypatch
):
    _, factory = outbox_db
    await add_row(factory, "dead-task", "pending")
    queue = FakeQueue(states={"dead-task": {"status": "dead"}})

    async def enqueue(*_args, **_kwargs):
        return EnqueueResult(
            accepted=True,
            task_id="dead-task",
            reason="duplicate",
        )

    sleeps = await _run_dispatcher_once(monkeypatch, factory, enqueue, queue)

    assert (await load_row(factory, "dead-task")).status == "published"
    assert queue.retried == [("owned_recovery", "dead-task")]
    assert sleeps
