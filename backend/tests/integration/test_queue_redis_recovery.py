"""Actual private Redis SIGKILL/restart acceptance, without external services."""

from __future__ import annotations

import asyncio
import json
import os
import sys
import time
from datetime import timedelta
from pathlib import Path

import pytest
from redis.exceptions import NoScriptError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core import database
from app.core.cache import CacheClient
from app.core.config import settings
from app.core.time_utils import utcnow
from app.models.task_outbox import TaskOutbox
from app.services import outbox_service, worker_fencing_metrics
from app.services.outbox_queue_adapter import build_outbox_enqueue
from app.services.task_queue_keys import (
    _v2_corrupt_key,
    _v2_dead_key,
    _v2_dead_trimmed_key,
    _v2_fencing_key,
    _v2_heartbeat_key,
    _v2_idempotent_key,
    _v2_p_key,
    _v2_q_key,
    _v2_task_hash_key,
)
from app.services.task_queue_script_bindings import SCRIPT_BINDINGS
from app.services.task_queue_service import (
    DurableTaskQueue,
    QueueHealthError,
    TaskQueueUnavailableError,
)
from tests.integration.owned_redis import OwnedRedis

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]
TASK_TYPE = "owned_recovery"
PAYLOAD = {"synthetic": True, "nested": {"question_ids": [1, 2]}}


@pytest.fixture(params=["explicit", "inferred"])
def owned_queue(request, monkeypatch):
    # Exercise valid explicit and APP_ENV-inferred production/cloud configurations.
    profile = "cloud_api" if request.param == "explicit" else ""
    monkeypatch.setenv("DEPLOYMENT_PROFILE", profile)
    monkeypatch.setattr(settings, "APP_ENV", "production")
    monkeypatch.setattr(settings, "DEPLOYMENT_PROFILE", profile)
    monkeypatch.setattr(settings, "DEPLOY_PROFILE", "")
    monkeypatch.setattr(settings, "ALLOW_IN_MEMORY_TASK_QUEUE", True)
    server = OwnedRedis()
    try:
        server.start()
        queue = DurableTaskQueue(redis_url=server.url)
        assert queue._is_restricted and not queue._allow_local_fallback
        yield server, queue
    finally:
        server.stop()
        print(f"Retained owned Redis evidence: {server.directory}")


async def seed(queue, task_id, lease_sec=None):
    result = await queue.enqueue_v2(TASK_TYPE, PAYLOAD, task_id=task_id)
    assert result.accepted and result.task_id == task_id
    if lease_sec is None:
        assert await queue.dequeue_v2("empty_recovery") is None
        return None
    task = await queue.dequeue_v2(TASK_TYPE, lease_sec=lease_sec)
    assert task is not None and task.payload == PAYLOAD
    return task


async def assert_outage(queue):
    for enqueue in (queue.enqueue_v2, queue.enqueue):
        result = await enqueue(
            TASK_TYPE, PAYLOAD, task_id=f"rejected-{enqueue.__name__}"
        )
        assert not result.accepted and result.task_id is None
        assert result.reason == "redis_unavailable" and result.retry_after == 30
    with pytest.raises(TaskQueueUnavailableError) as unavailable:
        await queue.dequeue_v2(TASK_TYPE)
    assert unavailable.value.retry_after == 30
    with pytest.raises(QueueHealthError):
        await queue.queue_length_v2(TASK_TYPE)
    with pytest.raises(QueueHealthError):
        await queue.get_task_v2("ready")
    assert queue._local_tasks == {}


async def assert_completed(server, queue, task):
    assert await queue.complete_v2(task) == 1
    state = await queue.get_task_v2(task.task_id)
    assert state["status"] == "completed"
    assert await queue.has_idempotency_v2(task.task_id)
    duplicate = await queue.enqueue_v2(TASK_TYPE, PAYLOAD, task_id=task.task_id)
    assert duplicate.accepted
    assert await retry_after_restart(server, queue.dequeue_v2, TASK_TYPE) is None
    client = await queue._get_client()
    assert await client.zcard(_v2_p_key(TASK_TYPE)) == 0
    assert await client.llen(_v2_q_key(TASK_TYPE)) == 0


async def observe_reload(queue, monkeypatch):
    client = await queue._get_client()
    assert client is not None
    original = type(client).evalsha
    misses = []

    async def observed(instance, *args, **kwargs):
        try:
            return await original(instance, *args, **kwargs)
        except NoScriptError:
            misses.append(args[0])
            raise

    monkeypatch.setattr(type(client), "evalsha", observed)
    return client, misses


async def retry_after_restart(server, operation, *args, **kwargs):
    # redis-py may surface one stale socket failure before reconnecting on next call.
    for attempt in range(3):
        try:
            return await operation(*args, **kwargs)
        except (QueueHealthError, TaskQueueUnavailableError) as error:
            server.record(
                "reconnect-error",
                operation=operation.__name__,
                attempt=attempt + 1,
                error=type(error).__name__,
            )
            if attempt == 2:
                raise
            await asyncio.sleep(0.05)


async def lease_snapshot(client, task):
    state = {
        "hash": await client.hgetall(_v2_task_hash_key(task.task_id)),
        "processing": await client.zscore(_v2_p_key(TASK_TYPE), task.task_id),
        "owner": await client.get(_v2_heartbeat_key(task.task_id)),
        "fencing": await client.hgetall(_v2_fencing_key(task.task_id)),
    }
    state["ttl_start"] = time.monotonic()
    state["ttl"] = await client.pttl(_v2_heartbeat_key(task.task_id))
    state["ttl_end"] = time.monotonic()
    return state


async def assert_stale_owner_fenced(queue, old, current):
    client = await queue._get_client()
    for operation, args in (
        (queue.heartbeat_v2, (old,)),
        (queue.complete_v2, (old,)),
        (queue.fail_v2, (old, "stale synthetic owner")),
    ):
        before = await lease_snapshot(client, current)
        assert await operation(*args) in (0, -1)
        after = await lease_snapshot(client, current)
        for field in ("hash", "processing", "owner", "fencing"):
            assert after[field] == before[field], (operation.__name__, field)
        elapsed_ms = (after["ttl_end"] - before["ttl_start"]) * 1000
        assert 0 < before["ttl"] - elapsed_ms - 100 <= after["ttl"] <= before["ttl"]


async def assert_lease_renewed(server, queue, task):
    client = await queue._get_client()
    # Reconnect a dormant persistent socket before measuring actual Redis state.
    assert await retry_after_restart(server, queue.dequeue_v2, "empty_recovery") is None
    before = await lease_snapshot(client, task)
    start = (await client.time())[0]
    renewal_started = time.monotonic()
    assert await queue.heartbeat_v2(task, lease_sec=300) == 1
    after = await lease_snapshot(client, task)
    end = (await client.time())[0]
    assert start + 300 <= after["processing"] <= end + 300
    assert after["processing"] > before["processing"] + 150
    assert float(after["hash"]["lease_expires_at"]) == after["processing"]
    elapsed_ms = (after["ttl_end"] - renewal_started) * 1000
    assert after["ttl"] + elapsed_ms > before["ttl"] + 150_000
    assert 0 < after["ttl"] <= 300_000
    assert after["ttl"] >= 300_000 - elapsed_ms - 100
    assert after["owner"] == before["owner"] == task.owner_token
    assert after["fencing"] == before["fencing"]
    assert {k: v for k, v in after["hash"].items() if k != "lease_expires_at"} == {
        k: v for k, v in before["hash"].items() if k != "lease_expires_at"
    }


async def test_ready_reconnects_and_reloads_real_scripts(owned_queue, monkeypatch):
    server, queue = owned_queue
    try:
        await seed(queue, "ready")
        client, misses = await observe_reload(queue, monkeypatch)
        pool = queue._pool
        cached = [getattr(queue, attr) for attr, _ in SCRIPT_BINDINGS]
        assert all(cached) and await client.script_exists(*cached) == [True] * len(
            cached
        )
        server.crash()
        await assert_outage(queue)
        await server.restart()
        assert await client.script_exists(*cached) == [False] * len(cached)
        assert [getattr(queue, attr) for attr, _ in SCRIPT_BINDINGS] == cached
        assert await client.lrange(_v2_q_key(TASK_TYPE), 0, -1) == ["ready"]
        task = await queue.dequeue_v2(TASK_TYPE)
        assert task is not None and task.task_id == "ready" and task.payload == PAYLOAD
        assert await client.llen(_v2_q_key(TASK_TYPE)) == 0
        assert misses == [queue._lua_claim_v2]
        assert await client.script_exists(*cached) == [True] * len(cached)
        assert queue._redis is client and queue._pool is pool
        assert await queue.get_task_v2("rejected-enqueue_v2") is None
        assert await client.exists("taskq:task:rejected-enqueue") == 0
        await assert_completed(server, queue, task)
        next_task = await seed(queue, "after-restart", lease_sec=120)
        await assert_completed(server, queue, next_task)
        server.record("verified", scenario="ready-reconnect", noscript=misses)
    finally:
        await queue.close()


async def test_live_processing_owner_survives_restart(owned_queue):
    server, queue = owned_queue
    try:
        task = await seed(queue, "live", lease_sec=120)
        before = await queue.get_task_v2(task.task_id)
        server.crash()
        await server.restart()
        after = await retry_after_restart(server, queue.get_task_v2, task.task_id)
        assert after == before
        assert await queue._reclaim_expired_v2(TASK_TYPE) == 0
        await assert_lease_renewed(server, queue, task)
        await assert_completed(server, queue, task)
        server.record("verified", scenario="live-owner", generation=task.generation)
    finally:
        await queue.close()


async def test_expired_owner_is_fenced_after_recovery(owned_queue):
    server, queue = owned_queue
    try:
        old = await seed(queue, "expired", lease_sec=1)
        server.crash()
        await server.restart(minimum_downtime=2.1)
        state = await retry_after_restart(server, queue.get_task_v2, old.task_id)
        assert state["status"] == "processing"
        assert await queue._reclaim_expired_v2(TASK_TYPE) == 1
        assert await queue._reclaim_expired_v2(TASK_TYPE) == 0
        new = await retry_after_restart(
            server, queue.dequeue_v2, TASK_TYPE, lease_sec=120
        )
        assert new is not None and new.task_id == old.task_id and new.payload == PAYLOAD
        assert new.generation > old.generation and new.owner_token != old.owner_token
        before = await queue.get_task_v2(new.task_id)
        await assert_stale_owner_fenced(queue, old, new)
        assert await queue.get_task_v2(new.task_id) == before
        assert before["data"]["payload"] == PAYLOAD
        await assert_lease_renewed(server, queue, new)
        await assert_completed(server, queue, new)
        server.record(
            "verified",
            scenario="expired-owner",
            old_generation=old.generation,
            new_generation=new.generation,
        )
    finally:
        await queue.close()


async def test_corrupt_payload_quarantines_exact_colon_task_id(owned_queue):
    server, queue = owned_queue
    try:
        task_id = "answer_projection:42"
        result = await queue.enqueue_v2(TASK_TYPE, PAYLOAD, task_id=task_id)
        assert result.accepted
        client = await queue._get_client()
        await client.hset(_v2_task_hash_key(task_id), "data", "{not-json")

        assert await queue.dequeue_v2(TASK_TYPE) is None

        assert await client.zscore(_v2_corrupt_key(TASK_TYPE), task_id) is not None
        assert await client.lrange(_v2_q_key(TASK_TYPE), 0, -1) == []
        assert (await queue.get_task_v2(task_id))["status"] == "corrupt"
        assert await queue._reclaim_expired_v2(TASK_TYPE) == 0
        assert await queue._reclaim_expired_v2(TASK_TYPE) == 0
        entries = await queue.list_corrupt_v2(TASK_TYPE)
        assert [entry["task_id"] for entry in entries] == [task_id]
        server.record("verified", scenario="corrupt-exact-id", task_id=task_id)
    finally:
        await queue.close()


async def test_permanent_fencing_rejection_dead_letters_with_reason(owned_queue):
    server, queue = owned_queue
    try:
        await queue.enqueue_v2(TASK_TYPE, PAYLOAD, task_id="permanent-fence")
        task = await queue.dequeue_v2(TASK_TYPE)
        assert task is not None

        assert (
            await queue.fail_v2(
                task,
                "Task owner is no longer active: user_id=9001",
                force_dead=True,
            )
            == 1
        )

        state = await queue.get_task_v2(task.task_id)
        assert state["status"] == "dead"
        assert state["dead_reason"] == "permanent_fencing_rejected"
        assert state["data"]["dead_reason"] == "permanent_fencing_rejected"
        assert task.task_id in [
            entry["task_id"] for entry in await queue.list_dead_v2(TASK_TYPE)
        ]
        server.record("verified", scenario="permanent-fence-dead")
    finally:
        await queue.close()


async def test_dead_trim_and_retry_full_are_traceable_and_recoverable(
    owned_queue, monkeypatch
):
    server, queue = owned_queue
    monkeypatch.setattr(settings, "TASK_QUEUE_DEAD_MAX", 2)
    monkeypatch.setattr(settings, "TASK_QUEUE_RETRY_MAX", 1)
    try:
        for index in range(3):
            task_id = f"trim-{index}"
            await queue.enqueue_v2(
                TASK_TYPE, PAYLOAD, task_id=task_id, max_retries=0
            )
            task = await queue.dequeue_v2(TASK_TYPE)
            assert task is not None and task.task_id == task_id
            assert await queue.fail_v2(task, f"error-{index}") == 1

        client = await queue._get_client()
        assert len(await client.lrange(_v2_dead_key(TASK_TYPE), 0, -1)) == 2
        trimmed_ids = await client.zrange(_v2_dead_trimmed_key(TASK_TYPE), 0, -1)
        assert len(trimmed_ids) == 1
        trimmed_id = trimmed_ids[0]
        listed = await queue.list_dead_v2(TASK_TYPE)
        assert any(
            entry["task_id"] == trimmed_id and entry.get("trimmed") is True
            for entry in listed
        )
        assert await queue.retry_from_dead_v2(TASK_TYPE, trimmed_id) is True
        assert (
            await client.zscore(_v2_dead_trimmed_key(TASK_TYPE), trimmed_id)
            is None
        )
        requeued = await queue.dequeue_v2(TASK_TYPE)
        assert requeued is not None and requeued.task_id == trimmed_id
        assert await queue.complete_v2(requeued) == 1

        await queue.enqueue_v2(TASK_TYPE, PAYLOAD, task_id="retry-a", max_retries=2)
        await queue.enqueue_v2(TASK_TYPE, PAYLOAD, task_id="retry-b", max_retries=2)
        first = await queue.dequeue_v2(TASK_TYPE)
        second = await queue.dequeue_v2(TASK_TYPE)
        assert first is not None and second is not None
        assert {first.task_id, second.task_id} == {"retry-a", "retry-b"}
        assert await queue.fail_v2(first, "retryable") == 1
        assert await queue.fail_v2(second, "retry full") == 2
        full_state = await queue.get_task_v2(second.task_id)
        assert full_state["status"] == "dead"
        assert full_state["dead_reason"] == "retry_zset_full"
        assert await queue.retry_from_dead_v2(TASK_TYPE, second.task_id) is True
        recovered = await queue.dequeue_v2(TASK_TYPE)
        assert recovered is not None and recovered.task_id == second.task_id
        assert await queue.complete_v2(recovered) == 1
        server.record("verified", scenario="dead-trim-retry-full")
    finally:
        await queue.close()


async def _sqlite_outbox(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'outbox.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(lambda sync: TaskOutbox.__table__.create(sync))
    return engine, async_sessionmaker(
        engine, class_=AsyncSession, expire_on_commit=False
    )


async def test_completion_receipt_distinguishes_lost_state_from_legacy(
    owned_queue, tmp_path, monkeypatch
):
    server, queue = owned_queue
    monkeypatch.setattr(outbox_service, "_reconcile_published_cursor", 0)
    engine, factory = await _sqlite_outbox(tmp_path)
    try:
        await queue.enqueue_v2(TASK_TYPE, PAYLOAD, task_id="receipt-task")
        task = await queue.dequeue_v2(TASK_TYPE)
        assert task is not None
        assert await queue.complete_v2(task) == 1
        assert await queue.has_completion_receipt_v2("receipt-task")
        client = await queue._get_client()
        await client.delete(_v2_task_hash_key("receipt-task"))
        await client.setex(_v2_idempotent_key("legacy-task"), 3600, "1")
        await client.setex(_v2_idempotent_key("stale-task"), 3600, "1")
        now = utcnow()
        async with factory() as db:
            db.add_all(
                [
                    TaskOutbox(
                        task_id="receipt-task",
                        task_type=TASK_TYPE,
                        payload=PAYLOAD,
                        schema_version=2,
                        status="published",
                        published_at=now - timedelta(hours=1),
                        updated_at=now - timedelta(hours=1),
                    ),
                    TaskOutbox(
                        task_id="legacy-task",
                        task_type=TASK_TYPE,
                        payload=PAYLOAD,
                        schema_version=2,
                        status="published",
                        published_at=now - timedelta(days=2),
                        updated_at=now - timedelta(days=2),
                    ),
                    TaskOutbox(
                        task_id="stale-task",
                        task_type=TASK_TYPE,
                        payload=PAYLOAD,
                        schema_version=2,
                        status="published",
                        published_at=now - timedelta(hours=1),
                        updated_at=now - timedelta(hours=1),
                    ),
                    TaskOutbox(
                        task_id="lost-task",
                        task_type=TASK_TYPE,
                        payload=PAYLOAD,
                        schema_version=2,
                        status="published",
                        published_at=now - timedelta(hours=1),
                        updated_at=now - timedelta(hours=1),
                    ),
                ]
            )
            await db.commit()

        async with factory() as db:
            stats = await outbox_service.reconcile(db, queue, batch_size=50)

        async with factory() as db:
            rows = {
                row.task_id: row
                for row in (await db.scalars(select(TaskOutbox))).all()
            }
        assert stats["errors"] == 0
        assert rows["receipt-task"].status == "published"
        assert rows["legacy-task"].status == "published"
        assert rows["stale-task"].status == "pending"
        assert rows["lost-task"].status == "pending"
        assert await queue.has_completion_receipt_v2("receipt-task")
        assert await queue.has_idempotency_v2("legacy-task")
        assert not await queue.has_idempotency_v2("stale-task")
        server.record("verified", scenario="receipt-legacy-lost")
    finally:
        await engine.dispose()
        await queue.close()


async def test_outbox_dispatcher_requeues_dead_duplicate(
    owned_queue, tmp_path, monkeypatch
):
    server, queue = owned_queue
    engine, factory = await _sqlite_outbox(tmp_path)
    try:
        await queue.enqueue_v2(TASK_TYPE, PAYLOAD, task_id="dead-dup", max_retries=0)
        task = await queue.dequeue_v2(TASK_TYPE)
        assert task is not None
        assert await queue.fail_v2(task, "dead before outbox retry") == 1
        now = utcnow()
        async with factory() as db:
            db.add(
                TaskOutbox(
                    task_id="dead-dup",
                    task_type=TASK_TYPE,
                    payload=PAYLOAD,
                    schema_version=2,
                    status="pending",
                    created_at=now,
                    updated_at=now,
                )
            )
            await db.commit()

        sleeps = []

        async def stop_after_sleep(seconds):
            sleeps.append(seconds)
            raise asyncio.CancelledError

        monkeypatch.setattr(database, "async_session", factory)
        monkeypatch.setattr(outbox_service.asyncio, "sleep", stop_after_sleep)
        await outbox_service.run_outbox_dispatcher(
            build_outbox_enqueue(queue),
            poll_interval=0,
            batch_size=1,
            task_queue=queue,
        )

        async with factory() as db:
            row = await db.scalar(
                select(TaskOutbox).where(TaskOutbox.task_id == "dead-dup")
            )
        assert row is not None and row.status == "published"
        assert (await queue.get_task_v2("dead-dup"))["status"] == "pending"
        claimed = await queue.dequeue_v2(TASK_TYPE)
        assert claimed is not None and claimed.task_id == "dead-dup"
        assert await queue.complete_v2(claimed) == 1
        assert sleeps
        server.record("verified", scenario="outbox-dead-duplicate")
    finally:
        await engine.dispose()
        await queue.close()


async def test_concurrent_claims_are_unique(owned_queue):
    server, queue = owned_queue
    workers = [DurableTaskQueue(redis_url=server.url) for _ in range(4)]
    try:
        for index in range(30):
            result = await queue.enqueue_v2(
                TASK_TYPE, PAYLOAD, task_id=f"race-{index:02d}"
            )
            assert result.accepted

        async def claim_one(worker):
            return await worker.dequeue_v2(TASK_TYPE, lease_sec=120)

        claims = await asyncio.gather(
            *(claim_one(workers[index % len(workers)]) for index in range(40))
        )
        claimed = [task for task in claims if task is not None]
        assert len(claimed) == 30
        assert {task.task_id for task in claimed} == {
            f"race-{index:02d}" for index in range(30)
        }
        assert all(task.generation == 1 for task in claimed)
        for task in claimed:
            assert await queue.complete_v2(task) == 1
        server.record("verified", scenario="concurrent-claims", claimed=len(claimed))
    finally:
        for worker in workers:
            await worker.close()
        await queue.close()


async def test_real_redis_oom_is_classified_as_infrastructure():
    server = OwnedRedis()
    server.start()
    queue = DurableTaskQueue(redis_url=server.url)
    try:
        client = await queue._get_client()
        await client.config_set("maxmemory", "2mb")
        await client.config_set("maxmemory-policy", "noeviction")
        result = await queue.enqueue_v2(
            TASK_TYPE,
            {"blob": "x" * (4 * 1024 * 1024)},
            task_id="oom-task",
        )
        assert result.accepted is False
        assert result.reason == "redis_unavailable"
        assert await client.keys("taskq:v2:*") == []
        await client.config_set("maxmemory", "0")
        retry = await queue.enqueue_v2(TASK_TYPE, PAYLOAD, task_id="oom-task")
        assert retry.accepted
        server.record("verified", scenario="real-oom")
    finally:
        await queue.close()
        server.stop()


async def test_real_redis_misconf_is_classified_as_infrastructure():
    server = OwnedRedis()
    server.start()
    queue = DurableTaskQueue(redis_url=server.url)
    try:
        client = await queue._get_client()
        await client.config_set("appendonly", "no")
        await client.config_set("save", "1 1")
        os.chmod(server.directory, 0o500)
        await client.bgsave()
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            info = await client.info("persistence")
            if (
                info.get("rdb_bgsave_in_progress") == 0
                and info.get("rdb_last_bgsave_status") == "err"
            ):
                break
            await asyncio.sleep(0.05)
        else:
            raise AssertionError("RDB bgsave did not fail as intended")
        result = await queue.enqueue_v2(TASK_TYPE, PAYLOAD, task_id="misconf-task")
        assert result.accepted is False
        assert result.reason == "redis_unavailable"
        server.record("verified", scenario="real-misconf")
    finally:
        os.chmod(server.directory, 0o700)
        await queue.close()
        server.stop()


async def test_dead_trimmed_index_is_bounded_and_recoverable(owned_queue, monkeypatch):
    server, queue = owned_queue
    monkeypatch.setattr(settings, "TASK_QUEUE_DEAD_MAX", 2)
    try:
        for index in range(7):
            task_id = f"bounded-{index}"
            await queue.enqueue_v2(
                TASK_TYPE, PAYLOAD, task_id=task_id, max_retries=0
            )
            task = await queue.dequeue_v2(TASK_TYPE)
            assert task is not None and task.task_id == task_id
            assert await queue.fail_v2(task, f"error-{index}") == 1

        client = await queue._get_client()
        assert await client.llen(_v2_dead_key(TASK_TYPE)) == 2
        assert await client.zcard(_v2_dead_trimmed_key(TASK_TYPE)) == 2
        listed = await queue.list_dead_v2(TASK_TYPE)
        assert len(listed) == 4
        trimmed_entries = [entry for entry in listed if entry.get("trimmed")]
        assert len(trimmed_entries) == 2
        for entry in trimmed_entries:
            state = await queue.get_task_v2(entry["task_id"])
            assert state is not None and state["status"] == "dead"

        recovered_id = trimmed_entries[0]["task_id"]
        await client.hset(
            _v2_task_hash_key(recovered_id), "cancel_requested", "1"
        )
        assert await queue.retry_from_dead_v2(TASK_TYPE, recovered_id) is True
        assert (
            await client.zscore(_v2_dead_trimmed_key(TASK_TYPE), recovered_id)
            is None
        )
        assert (
            await client.hget(_v2_task_hash_key(recovered_id), "cancel_requested")
            is None
        )
        requeued = await queue.dequeue_v2(TASK_TYPE)
        assert requeued is not None and requeued.task_id == recovered_id
        assert await queue.complete_v2(requeued) == 1
        server.record("verified", scenario="dead-trimmed-bounded")
    finally:
        await queue.close()


async def test_purge_dead_v2_removes_hash_ghosts_and_expired_entries(owned_queue):
    server, queue = owned_queue
    try:
        for task_id in ("ghost", "live", "old"):
            await queue.enqueue_v2(
                TASK_TYPE, PAYLOAD, task_id=task_id, max_retries=0
            )
            task = await queue.dequeue_v2(TASK_TYPE)
            assert task is not None and task.task_id == task_id
            assert await queue.fail_v2(task, "boom") == 1

        client = await queue._get_client()
        # A trimmed overflow entry whose task hash already expired after 7d.
        await client.lrem(_v2_dead_key(TASK_TYPE), 0, "ghost")
        await client.zadd(_v2_dead_trimmed_key(TASK_TYPE), {"ghost": 1})
        await client.delete(_v2_task_hash_key("ghost"))
        # A dead entry whose payload is older than the 7d retention window.
        raw = await client.hget(_v2_task_hash_key("old"), "data")
        data = json.loads(raw)
        data["updated_at"] = time.time() - 8 * 86400
        await client.hset(_v2_task_hash_key("old"), "data", json.dumps(data))

        assert await queue.purge_dead_v2(TASK_TYPE) == 2
        assert await client.zscore(_v2_dead_trimmed_key(TASK_TYPE), "ghost") is None
        assert await client.lpos(_v2_dead_key(TASK_TYPE), "live") is not None
        assert await queue.get_task_v2("live") is not None
        assert await client.lpos(_v2_dead_key(TASK_TYPE), "old") is None
        assert await client.exists(_v2_task_hash_key("old")) == 0
        server.record("verified", scenario="dead-purge-ghost-old")
    finally:
        await queue.close()


async def test_concurrent_retry_from_dead_has_single_winner(owned_queue):
    server, queue = owned_queue
    workers = [DurableTaskQueue(redis_url=server.url) for _ in range(4)]
    try:
        await queue.enqueue_v2(
            TASK_TYPE, PAYLOAD, task_id="race-retry", max_retries=0
        )
        task = await queue.dequeue_v2(TASK_TYPE)
        assert task is not None and task.task_id == "race-retry"
        assert await queue.fail_v2(task, "dead") == 1

        results = await asyncio.gather(
            *(worker.retry_from_dead_v2(TASK_TYPE, "race-retry") for worker in workers),
            queue.retry_from_dead_v2(TASK_TYPE, "race-retry"),
        )

        assert results.count(True) == 1
        client = await queue._get_client()
        assert await client.llen(_v2_q_key(TASK_TYPE)) == 1
        assert await client.lpos(_v2_dead_key(TASK_TYPE), "race-retry") is None
        assert (
            await client.zscore(_v2_dead_trimmed_key(TASK_TYPE), "race-retry")
            is None
        )
        claimed = await queue.dequeue_v2(TASK_TYPE)
        assert claimed is not None and claimed.task_id == "race-retry"
        assert await queue.complete_v2(claimed) == 1
        server.record("verified", scenario="concurrent-dead-retry")
    finally:
        for worker in workers:
            await worker.close()
        await queue.close()


async def test_worker_fencing_metrics_round_trip_real_redis(monkeypatch):
    server = OwnedRedis()
    server.start()
    cache_client = None
    try:
        monkeypatch.setattr(settings, "REDIS_URL", server.url)
        cache_client = CacheClient()
        assert cache_client._enabled
        worker_fencing_metrics.reset_worker_fencing_metrics_state()
        owner_key = worker_fencing_metrics.worker_fencing_counter_key(
            "production", "owner_fencing_rejected"
        )
        permanent_key = worker_fencing_metrics.worker_fencing_counter_key(
            "production", "permanent_fencing_rejected"
        )
        reaper_key = worker_fencing_metrics.worker_fencing_counter_key(
            "production", "reaper_reclaimed"
        )
        purge_key = worker_fencing_metrics.worker_fencing_counter_key(
            "production", "dead_purge_count"
        )
        counters = {
            "owner_fencing_rejected": 5,
            "permanent_fencing_rejected": 3,
            "reaper_reclaimed": 2,
            "dead_purge_count": 1,
        }

        await worker_fencing_metrics.publish_worker_fencing_metrics(
            counters,
            environment="production",
            store=cache_client,
        )
        values = await worker_fencing_metrics.read_worker_fencing_metrics(
            environment="production", store=cache_client
        )
        assert values["owner_fencing_rejected"] == 5
        assert values["permanent_fencing_rejected"] == 3
        assert values["reaper_reclaimed"] == 2
        assert values["dead_purge_count"] == 1
        client = await cache_client._ensure_client()
        assert client is not None
        for key, expected in (
            (owner_key, 5),
            (permanent_key, 3),
            (reaper_key, 2),
            (purge_key, 1),
        ):
            assert int(await client.get(key)) == expected
            assert await client.ttl(key) == -1

        # A legacy 7-day TTL must be cleared by an idle reaper publish so the
        # first new event after a long idle period stays monotonic.
        await client.pexpire(owner_key, 150)
        assert 0 < await client.pttl(owner_key) <= 150
        await worker_fencing_metrics.publish_worker_fencing_metrics(
            counters,
            environment="production",
            store=cache_client,
        )
        assert await client.ttl(owner_key) == -1
        await asyncio.sleep(0.2)
        assert await client.exists(owner_key) == 1
        assert int(await client.get(owner_key)) == 5

        counters["owner_fencing_rejected"] = 6
        await worker_fencing_metrics.publish_worker_fencing_metrics(
            counters,
            environment="production",
            store=cache_client,
        )
        assert int(await client.get(owner_key)) == 6
        assert await client.ttl(owner_key) == -1

        # Continuous activity under another injected TTL stays monotonic.
        await client.pexpire(owner_key, 150)
        counters["owner_fencing_rejected"] = 8
        await worker_fencing_metrics.publish_worker_fencing_metrics(
            counters,
            environment="production",
            store=cache_client,
        )
        assert int(await client.get(owner_key)) == 8
        assert await client.ttl(owner_key) == -1
        await asyncio.sleep(0.2)
        assert int(await client.get(owner_key)) == 8
        counters["owner_fencing_rejected"] = 9
        await worker_fencing_metrics.publish_worker_fencing_metrics(
            counters,
            environment="production",
            store=cache_client,
        )
        assert int(await client.get(owner_key)) == 9

        # Force real expiry, then rebuild the key with concurrent atomic
        # increments to verify no updates are lost during creation.
        await client.pexpire(owner_key, 80)
        deadline = time.monotonic() + 2
        while await client.exists(owner_key) and time.monotonic() < deadline:
            await asyncio.sleep(0.02)
        assert await client.exists(owner_key) == 0
        rebuilt = await asyncio.gather(
            *(cache_client.increment_by_strict(owner_key, 1) for _ in range(16))
        )
        assert sorted(rebuilt) == list(range(1, 17))
        assert int(await client.get(owner_key)) == 16
        assert await client.ttl(owner_key) == -1

        worker_fencing_metrics.reset_worker_fencing_metrics_state()
        await worker_fencing_metrics.publish_worker_fencing_metrics(
            {
                "owner_fencing_rejected": 2,
                "permanent_fencing_rejected": 1,
                "reaper_reclaimed": 1,
                "dead_purge_count": 0,
            },
            environment="production",
            store=cache_client,
        )
        values = await worker_fencing_metrics.read_worker_fencing_metrics(
            environment="production", store=cache_client
        )
        assert values["owner_fencing_rejected"] == 18
        assert values["permanent_fencing_rejected"] == 4
        assert values["reaper_reclaimed"] == 3
        assert values["dead_purge_count"] == 1
        server.record(
            "verified",
            scenario="worker-metrics-ttl-idle-active-rebuild",
            owner_key=owner_key,
            ttl=await client.ttl(owner_key),
        )
    finally:
        worker_fencing_metrics.reset_worker_fencing_metrics_state()
        if cache_client is not None:
            raw = getattr(cache_client, "_client", None)
            if raw is not None:
                await raw.aclose()
        server.stop()


WORKER_METRICS_CHILD = r"""
import asyncio
import json
import time
from dataclasses import replace

from app.core.config import settings
from app.services import task_queue_service as service
from app.services import task_queue_worker as worker
from app.services import worker_task_types
from app.services.task_queue_keys import _v2_task_hash_key

TASK_TYPE = "owned_worker_metrics"
REAP_TYPE = "owned_worker_metrics_reap"
# A child process does not inherit the parent's monkeypatch, so it registers the
# synthetic namespaces it drives itself. The production whitelist is unchanged.
worker_task_types.ENQUEUE_TASK_TYPES = worker_task_types.ENQUEUE_TASK_TYPES | {
    TASK_TYPE,
    REAP_TYPE,
}


async def main():
    assert worker.queue_metrics is service.queue_metrics
    queue = service.DurableTaskQueue(redis_url=settings.REDIS_URL)
    try:
        await queue.enqueue_v2(
            TASK_TYPE, {"synthetic": True}, task_id="metrics-complete"
        )
        claimed = await queue.dequeue_v2(TASK_TYPE)
        assert claimed is not None
        stale = replace(claimed, owner_token="stale-owner")
        assert await queue.complete_v2(stale) == 0

        await queue.enqueue_v2(TASK_TYPE, {"synthetic": True}, task_id="metrics-fail")
        claimed = await queue.dequeue_v2(TASK_TYPE)
        assert claimed is not None
        stale = replace(claimed, owner_token="stale-owner")
        assert await queue.fail_v2(stale, "stale fail") == 0

        await queue.enqueue_v2(REAP_TYPE, {"synthetic": True}, task_id="metrics-reap")
        claimed = await queue.dequeue_v2(REAP_TYPE, lease_sec=1)
        assert claimed is not None
        deadline = time.monotonic() + 6
        reclaimed = 0
        while time.monotonic() < deadline:
            reclaimed = await queue._reclaim_expired_v2(REAP_TYPE)
            if reclaimed:
                break
            await asyncio.sleep(0.2)
        assert reclaimed == 1, reclaimed

        await queue.enqueue_v2(
            TASK_TYPE,
            {"synthetic": True},
            task_id="metrics-dead",
            max_retries=0,
        )
        claimed = await queue.dequeue_v2(TASK_TYPE)
        assert claimed is not None
        assert await queue.fail_v2(claimed, "dead for purge") == 1
        client = await queue._get_client()
        raw = await client.hget(_v2_task_hash_key("metrics-dead"), "data")
        data = json.loads(raw)
        data["updated_at"] = time.time() - 8 * 86400
        await client.hset(
            _v2_task_hash_key("metrics-dead"), "data", json.dumps(data)
        )
        assert await queue.purge_dead_v2(TASK_TYPE) == 1

        await worker._publish_worker_fencing_snapshot()
        print(
            json.dumps(
                {
                    name: int(worker.queue_metrics.get(name, 0))
                    for name in (
                        "owner_fencing_rejected",
                        "permanent_fencing_rejected",
                        "reaper_reclaimed",
                        "dead_purge_count",
                    )
                }
            )
        )
    finally:
        await queue.close()


asyncio.run(main())
"""


async def test_worker_queue_metrics_bridge_from_independent_process_real_redis(
    monkeypatch,
):
    server = OwnedRedis()
    server.start()
    cache_client = None
    try:
        monkeypatch.setattr(settings, "REDIS_URL", server.url)
        worker_fencing_metrics.reset_worker_fencing_metrics_state()
        backend = Path(__file__).resolve().parents[2]
        paths = [
            str(backend),
            *(
                path
                for path in os.environ.get("PYTHONPATH", "").split(os.pathsep)
                if path
            ),
        ]
        environment = {
            **os.environ,
            "APP_ENV": "test",
            "DEPLOYMENT_PROFILE": "local_import",
            "PROCESS_ROLE": "worker",
            "REDIS_URL": server.url,
            "ALLOW_IN_MEMORY_TASK_QUEUE": "false",
            "PYTHONPATH": os.pathsep.join(dict.fromkeys(paths)),
        }
        process = await asyncio.create_subprocess_exec(
            sys.executable,
            "-c",
            WORKER_METRICS_CHILD,
            cwd=backend,
            env=environment,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(process.communicate(), timeout=30)
        assert process.returncode == 0, stderr.decode()
        counters = json.loads(stdout.decode().splitlines()[-1])
        assert counters == {
            "owner_fencing_rejected": 2,
            "permanent_fencing_rejected": 0,
            "reaper_reclaimed": 1,
            "dead_purge_count": 1,
        }

        cache_client = CacheClient()
        values = await worker_fencing_metrics.read_worker_fencing_metrics(
            environment="test", store=cache_client
        )
        assert values["owner_fencing_rejected"] == 2
        assert values["reaper_reclaimed"] == 1
        assert values["dead_purge_count"] == 1
        lines: list[str] = []
        await worker_fencing_metrics.append_worker_fencing_metrics(
            lines, environment="test", store=cache_client
        )
        assert "task_queue_worker_owner_fencing_rejected 2" in lines
        assert "task_queue_worker_reaper_reclaimed 1" in lines
        assert "task_queue_worker_dead_purge_count 1" in lines
        assert "task_queue_worker_queue_redis_failure 0" in lines
        assert not any(line.startswith("task_queue_owner_") for line in lines)
        server.record(
            "verified",
            scenario="worker-metrics-independent-process",
            counters=counters,
        )
    finally:
        worker_fencing_metrics.reset_worker_fencing_metrics_state()
        if cache_client is not None:
            raw = getattr(cache_client, "_client", None)
            if raw is not None:
                await raw.aclose()
        server.stop()


SCHEDULER_METRICS_CHILD = r"""
import asyncio
import json

from app.core.config import settings
from app.services import task_queue_service as service
from app.services import worker_fencing_metrics
from app.services import worker_task_types

TASK_TYPE = "owned_scheduler_metrics"
# See WORKER_METRICS_CHILD: a child process registers its own synthetic
# namespace; the production producer whitelist is not widened.
worker_task_types.ENQUEUE_TASK_TYPES = worker_task_types.ENQUEUE_TASK_TYPES | {
    TASK_TYPE
}


async def main():
    queue = service.DurableTaskQueue(redis_url=settings.REDIS_URL)
    try:
        first = await queue.enqueue_v2(
            TASK_TYPE, {"synthetic": True}, task_id="scheduler-duplicate"
        )
        assert first.accepted and first.reason == "", first
        duplicate = await queue.enqueue_v2(
            TASK_TYPE, {"synthetic": True}, task_id="scheduler-duplicate"
        )
        assert duplicate.accepted and duplicate.reason == "duplicate", duplicate

        metrics = {
            name: int(service.queue_metrics.get(name, 0))
            for name in worker_fencing_metrics.WORKER_QUEUE_COUNTERS
        }
        assert metrics["duplicate_enqueue_prevented"] == 1, metrics
        await worker_fencing_metrics.publish_queue_role_metrics(
            metrics, role="scheduler", environment="test"
        )
        # Publishing an unchanged snapshot must not double count the delta.
        await worker_fencing_metrics.publish_queue_role_metrics(
            metrics, role="scheduler", environment="test"
        )
        print(json.dumps(metrics))
    finally:
        await queue.close()


asyncio.run(main())
"""


async def test_scheduler_queue_metrics_bridge_is_isolated_from_worker_real_redis(
    monkeypatch,
):
    """Outbox dispatcher counters must reach the scrape without touching worker keys."""
    server = OwnedRedis()
    server.start()
    cache_client = None
    try:
        monkeypatch.setattr(settings, "REDIS_URL", server.url)
        worker_fencing_metrics.reset_worker_fencing_metrics_state()
        backend = Path(__file__).resolve().parents[2]
        paths = [
            str(backend),
            *(
                path
                for path in os.environ.get("PYTHONPATH", "").split(os.pathsep)
                if path
            ),
        ]
        environment = {
            **os.environ,
            "APP_ENV": "test",
            "DEPLOYMENT_PROFILE": "local_import",
            "PROCESS_ROLE": "scheduler",
            "REDIS_URL": server.url,
            "ALLOW_IN_MEMORY_TASK_QUEUE": "false",
            "PYTHONPATH": os.pathsep.join(dict.fromkeys(paths)),
        }
        process = await asyncio.create_subprocess_exec(
            sys.executable,
            "-c",
            SCHEDULER_METRICS_CHILD,
            cwd=backend,
            env=environment,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(process.communicate(), timeout=30)
        assert process.returncode == 0, stderr.decode()
        counters = json.loads(stdout.decode().splitlines()[-1])
        assert counters["duplicate_enqueue_prevented"] == 1

        cache_client = CacheClient()
        scheduler_values = await worker_fencing_metrics.read_queue_role_metrics(
            role="scheduler", environment="test", store=cache_client
        )
        worker_values = await worker_fencing_metrics.read_worker_fencing_metrics(
            environment="test", store=cache_client
        )
        assert scheduler_values["duplicate_enqueue_prevented"] == 1
        assert scheduler_values["enqueue_rejected"] == 0
        # The worker series is an independent namespace and stays untouched.
        assert worker_values["duplicate_enqueue_prevented"] == 0
        assert worker_values["owner_fencing_rejected"] == 0

        client = await cache_client._ensure_client()
        assert client is not None
        scheduler_key = worker_fencing_metrics.queue_role_counter_key(
            "test", "scheduler", "duplicate_enqueue_prevented"
        )
        worker_key = worker_fencing_metrics.worker_fencing_counter_key(
            "test", "duplicate_enqueue_prevented"
        )
        assert scheduler_key != worker_key
        assert int(await client.get(scheduler_key)) == 1
        assert await client.get(worker_key) is None
        assert await client.ttl(scheduler_key) == -1

        lines: list[str] = []
        await worker_fencing_metrics.append_queue_role_metrics(
            lines, role="scheduler", environment="test", store=cache_client
        )
        assert "task_queue_scheduler_duplicate_enqueue_prevented 1" in lines
        assert "task_queue_scheduler_enqueue_rejected 0" in lines
        assert not any(line.startswith("task_queue_worker_") for line in lines)
        server.record(
            "verified",
            scenario="scheduler-metrics-independent-process",
            counters=counters,
        )
    finally:
        worker_fencing_metrics.reset_worker_fencing_metrics_state()
        if cache_client is not None:
            raw = getattr(cache_client, "_client", None)
            if raw is not None:
                await raw.aclose()
        server.stop()
