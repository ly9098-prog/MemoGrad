"""Regression coverage for queue corruption, permanent fencing and capacity errors."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, Mock

import pytest
import redis.exceptions as redis_exc

from app.services import outbox_runtime
from app.services import task_queue_service as queue_service
from app.services import task_queue_worker as worker
from app.services.db_fencing import (
    FencingRejectedError,
    PermanentFencingRejectedError,
)
from app.services.task_queue_contract import Task
from app.services.task_queue_service import QueueHealthError
from app.services.task_queue_v2_claim_contract import build_v2_claimed_task
from app.services.worker_claimed_outcome import supervise_claimed_task
from app.services.worker_claimed_state import ClaimedTaskState


def test_corrupt_claim_keeps_colon_bearing_task_id_structured():
    task = Task(task_id="answer_projection:42", task_type="demo", payload={})
    result = build_v2_claimed_task(
        [task.task_id, "{invalid", "owner", "1", "2"],
        task_type="demo",
        owner_token="owner",
    )

    assert result.task is None
    assert result.corrupt_task_id == "answer_projection:42"
    assert result.corrupt_error
    assert not result.corrupt_error.startswith("answer_projection:")


async def _supervise_failure(error, *, owner_lost=False):
    fail = AsyncMock(return_value=2)
    complete = AsyncMock(return_value=1)
    namespace = {
        "asyncio": asyncio,
        "PermanentFencingRejectedError": PermanentFencingRejectedError,
        "FencingRejectedError": FencingRejectedError,
        "_PROCESS_HARD_DEADLINE_SEC": 3600,
        "logger": Mock(),
        "queue_metrics": {
            "owner_fencing_rejected": 0,
            "permanent_fencing_rejected": 0,
        },
        "_fail_with_retry_v2": fail,
        "_complete_with_retry_v2": complete,
    }
    task = Task(
        task_id="fence-task",
        task_type="demo",
        payload={},
        owner_token="owner-1",
        generation=3,
    )
    state = ClaimedTaskState(task, 60, None, namespace)
    state.owner_lost = asyncio.Event()
    if owner_lost:
        state.owner_lost.set()

    async def raise_error():
        raise error

    state.process_task = asyncio.create_task(raise_error())
    await supervise_claimed_task(state)
    return fail, complete, state


@pytest.mark.asyncio
async def test_permanent_fencing_rejection_dead_letters_owned_task():
    fail, complete, state = await _supervise_failure(
        PermanentFencingRejectedError("Task owner is no longer active: user_id=9")
    )

    complete.assert_not_awaited()
    fail.assert_awaited_once()
    assert fail.await_args.kwargs["force_dead"] is True
    assert "user_id=9" in fail.await_args.args[1]
    assert state.namespace["queue_metrics"]["owner_fencing_rejected"] == 0
    assert state.namespace["queue_metrics"]["permanent_fencing_rejected"] == 1


@pytest.mark.asyncio
async def test_lost_ownership_still_skips_complete_and_fail():
    fail, complete, state = await _supervise_failure(
        FencingRejectedError("stale worker lost the fence")
    )

    complete.assert_not_awaited()
    fail.assert_not_awaited()
    assert state.namespace["queue_metrics"]["owner_fencing_rejected"] == 1


@pytest.mark.asyncio
async def test_owner_loss_blocks_permanent_fencing_fail_transition():
    fail, complete, _ = await _supervise_failure(
        PermanentFencingRejectedError("Task owner is no longer active: user_id=9"),
        owner_lost=True,
    )

    complete.assert_not_awaited()
    fail.assert_not_awaited()


@pytest.mark.parametrize(
    "error",
    [
        redis_exc.OutOfMemoryError("command not allowed when used memory > 'maxmemory'"),
        redis_exc.ReadOnlyError("READONLY You can't write against a read only replica."),
        redis_exc.ResponseError("MISCONF Redis is configured to save RDB snapshots"),
        redis_exc.ResponseError("command not allowed when used memory > 'maxmemory'"),
        QueueHealthError("Redis error fetching task"),
    ],
)
def test_redis_capacity_and_unavailability_are_infrastructure(error):
    assert outbox_runtime.is_redis_infrastructure_exception(error) is True


def test_deterministic_redis_protocol_errors_remain_business_errors():
    assert (
        outbox_runtime.is_redis_infrastructure_exception(
            redis_exc.ResponseError(
                "WRONGTYPE Operation against a key holding the wrong kind of value"
            )
        )
        is False
    )


def test_capacity_classification_does_not_require_redis_module_type():
    assert outbox_runtime.is_redis_infrastructure_exception(
        RuntimeError("redis unavailable: connection refused")
    )
    assert outbox_runtime.is_redis_infrastructure_exception(
        RuntimeError("synthetic protocol failure")
    ) is False


def test_worker_and_service_share_unified_queue_metrics_registry():
    assert worker.queue_metrics is queue_service.queue_metrics
    for key in (
        "owner_fencing_rejected",
        "permanent_fencing_rejected",
        "reaper_reclaimed",
        "dead_purge_count",
        "queue_redis_failure",
        "hard_deadline_exceeded",
    ):
        assert key in worker.queue_metrics


@pytest.mark.asyncio
async def test_worker_snapshot_publishes_unified_service_counters(monkeypatch):
    published = {}

    async def capture(metrics, *, environment, store=None):
        published["metrics"] = metrics
        published["environment"] = environment

    snapshot = dict(worker.queue_metrics)
    snapshot["reaper_reclaimed"] = 4
    snapshot["dead_purge_count"] = 2
    monkeypatch.setattr(worker, "queue_metrics", snapshot)
    monkeypatch.setattr(worker, "publish_worker_fencing_metrics", capture)

    await worker._publish_worker_fencing_snapshot()

    assert published["metrics"] is snapshot
    assert published["metrics"]["reaper_reclaimed"] == 4
    assert published["metrics"]["dead_purge_count"] == 2


@pytest.mark.asyncio
async def test_reaper_purges_dead_entries_on_configured_cadence(monkeypatch):
    calls = {"reclaim": 0, "purge": 0}
    sleeps = 0
    publish = AsyncMock()

    async def reclaim(_task_type):
        calls["reclaim"] += 1

    async def purge(_task_type):
        calls["purge"] += 1

    async def stop_after_three_cycles(_seconds):
        nonlocal sleeps
        sleeps += 1
        if sleeps >= 3:
            worker._v2_reaper_running = False

    monkeypatch.setattr(worker.task_queue, "_reclaim_expired_v2", reclaim)
    monkeypatch.setattr(worker.task_queue, "purge_dead_v2", purge)
    monkeypatch.setattr(worker.asyncio, "sleep", stop_after_three_cycles)
    monkeypatch.setattr(worker, "_publish_worker_fencing_snapshot", publish)

    await worker.run_reaper_loop_v2(
        ["owned_recovery"], interval=1, purge_every_cycles=2
    )

    assert calls["reclaim"] == 3
    assert calls["purge"] == 2
    assert publish.await_count == 3
