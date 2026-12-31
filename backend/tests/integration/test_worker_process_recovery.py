"""Unmodified worker_main, private migrated PostgreSQL and Redis, actual signals."""

from __future__ import annotations

import asyncio
import signal
import sys
import time
from contextlib import AsyncExitStack

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.services.practice.answer_projection_service import project_practice_answer
from app.services.task_queue_contract import Task, TaskStatus
from app.services.task_queue_keys import _v2_heartbeat_key, _v2_p_key
from app.services.task_queue_service import DurableTaskQueue
from tests.integration.owned_worker import OwnedWorker
from tests.integration.worker_projection_data import (
    FIRST,
    SECOND,
    assert_pending,
    assert_projected,
    database_engine,
    observe,
    seed_records,
)

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]
TASK_TYPE = "answer_projection"


@pytest_asyncio.fixture
async def worker_env():
    runtime = OwnedWorker()
    async with AsyncExitStack() as resources:
        resources.push_async_callback(runtime.stop)
        await runtime.start_services()
        engine = database_engine(runtime)
        resources.push_async_callback(engine.dispose)
        queue = DurableTaskQueue(redis_url=runtime.redis.url)
        resources.push_async_callback(queue.close)
        await seed_records(engine)
        try:
            yield runtime, engine, queue
        finally:
            print(f"Retained full worker evidence: {runtime.directory}")


async def enqueue_record(queue, identity, task_id=None):
    task_id = task_id or f"owned-projection-{identity}"
    result = await queue.enqueue_v2(
        TASK_TYPE,
        {"practice_record_id": identity},
        task_id=task_id,
    )
    assert result.accepted and result.task_id == task_id
    return task_id


async def wait_state(runtime, queue, task_id, expected):
    async def predicate():
        state = await queue.get_task_v2(task_id)
        return state if state and state["status"] == expected else None

    return await runtime.until(predicate)


async def held_claim(runtime, queue, child, lock, task_id):
    async def blocked():
        assert child.poll() is None, f"Worker exited; evidence: {runtime.directory}"
        await lock.execute(text("SELECT pg_stat_clear_snapshot()"))
        row = (
            (
                await lock.execute(
                    text(
                        "SELECT pid, query FROM pg_stat_activity WHERE "
                        "pg_backend_pid() = ANY(pg_blocking_pids(pid)) "
                        "AND wait_event_type = 'Lock'",
                    )
                )
            )
            .mappings()
            .one_or_none()
        )
        return dict(row) if row else None

    blocked_state = await runtime.until(blocked)
    assert "practice_records" in blocked_state["query"]
    assert child.poll() is None
    state = await wait_state(runtime, queue, task_id, "processing")
    runtime.record("blocked-real-projection", worker_pid=child.pid, **blocked_state)
    return Task(
        task_id=task_id,
        task_type=TASK_TYPE,
        payload=state["data"]["payload"],
        status=TaskStatus.PROCESSING,
        owner_token=state["owner_token"],
        generation=int(state["generation"]),
    )


async def lock_record(connection, identity):
    await connection.execute(
        text("SELECT id FROM practice_records WHERE id = :id FOR UPDATE"),
        {"id": identity},
    )


async def finish_and_replay(runtime, engine, queue, task_id, identity):
    await wait_state(runtime, queue, task_id, "completed")
    before = await observe(engine, identity)
    assert_projected(before, identity)
    duplicate = await enqueue_record(queue, identity, task_id=f"redelivery-{identity}")
    await wait_state(runtime, queue, duplicate, "completed")
    assert await observe(engine, identity) == before
    assert await queue.has_idempotency_v2(task_id)
    runtime.record("verified-projection", record_id=identity, state=before)


async def test_sigterm_drains_real_projection_and_preserves_pending(worker_env):
    runtime, engine, queue = worker_env
    first_id = await enqueue_record(queue, FIRST)
    async with engine.begin() as lock:
        await lock_record(lock, FIRST)
        child = runtime.spawn()
        await held_claim(runtime, queue, child, lock, first_id)
        second_id = await enqueue_record(queue, SECOND)
        assert_pending(await observe(engine, FIRST))
        child.send_signal(signal.SIGTERM)
        await runtime.log_contains(child, "v2 Graceful shutdown: draining set")
        assert (await queue.get_task_v2(second_id))["status"] == "pending"
    await runtime.wait_exit(child, 0)
    await wait_state(runtime, queue, first_id, "completed")
    assert_projected(await observe(engine, FIRST), FIRST)
    assert_pending(await observe(engine, SECOND))
    assert (await queue.get_task_v2(second_id))["status"] == "pending"
    replacement = runtime.spawn()
    await finish_and_replay(runtime, engine, queue, second_id, SECOND)
    await finish_and_replay(runtime, engine, queue, first_id, FIRST)
    replacement.send_signal(signal.SIGTERM)
    await runtime.wait_exit(replacement, 0)
    runtime.record("verified", scenario="sigterm-drain")


async def wait_natural_expiry(runtime, queue, old):
    client = await queue._get_client()
    deadline = time.monotonic() + 660
    next_report = 0
    while time.monotonic() < deadline:
        state = await queue.get_task_v2(old.task_id)
        remaining = await client.pttl(_v2_heartbeat_key(old.task_id))
        score = await client.zscore(_v2_p_key(TASK_TYPE), old.task_id)
        now = (await client.time())[0]
        assert state["status"] == "processing" and score is not None
        if remaining == -2 and score <= now:
            runtime.record("natural-lease-expiry", score=score, redis_time=now)
            return
        if time.monotonic() >= next_report:
            runtime.record("waiting-real-lease", remaining_ms=remaining, score=score)
            print(f"Real worker lease remaining: {remaining}ms", flush=True)
            next_report = time.monotonic() + 30
        await asyncio.sleep(1)
    raise AssertionError(f"Lease did not expire; evidence: {runtime.directory}")


async def recover_after_kill(runtime, engine, queue, old):
    await wait_natural_expiry(runtime, queue, old)
    async with engine.begin() as lock:
        await lock_record(lock, FIRST)
        replacement = runtime.spawn()
        new = await held_claim(runtime, queue, replacement, lock, old.task_id)
        assert new.generation > old.generation and new.owner_token != old.owner_token
        before = await queue.get_task_v2(old.task_id)
        client = await queue._get_client()
        score = await client.zscore(_v2_p_key(TASK_TYPE), old.task_id)
        for method, args in (
            (queue.heartbeat_v2, (old,)),
            (queue.complete_v2, (old,)),
            (queue.fail_v2, (old, "killed synthetic owner")),
        ):
            assert await method(*args) in (0, -1)
            assert await queue.get_task_v2(old.task_id) == before
            assert await client.zscore(_v2_p_key(TASK_TYPE), old.task_id) == score
        assert_pending(await observe(engine, FIRST))
    await finish_and_replay(runtime, engine, queue, old.task_id, FIRST)
    replacement.send_signal(signal.SIGTERM)
    await runtime.wait_exit(replacement, 0)
    runtime.record(
        "verified",
        scenario="sigkill-recovery",
        old_generation=old.generation,
        new_generation=new.generation,
    )


async def test_sigkill_recovers_after_real_default_lease(worker_env):
    runtime, engine, queue = worker_env
    first_id = await enqueue_record(queue, FIRST)
    async with engine.begin() as lock:
        await lock_record(lock, FIRST)
        child = runtime.spawn()
        old = await held_claim(runtime, queue, child, lock, first_id)
        assert_pending(await observe(engine, FIRST))
        child.kill()
        await runtime.wait_exit(child, -signal.SIGKILL)
        assert_pending(await observe(engine, FIRST))
    await recover_after_kill(runtime, engine, queue, old)


COMMIT_BEFORE_ACK_CHILD = """
import asyncio
import os

from app.core.database import async_session
from app.services.practice.answer_projection_service import project_practice_answer
from app.services.task_queue_service import DurableTaskQueue


async def run():
    queue = DurableTaskQueue(redis_url=os.environ["REDIS_URL"])
    try:
        task = await queue.dequeue_v2("answer_projection", lease_sec=600)
        assert task is not None
        record_id = int(task.payload["practice_record_id"])
        async with async_session() as db:
            result = await project_practice_answer(
                db,
                practice_record_id=record_id,
                request_id="owned-commit-before-ack",
            )
        assert result["processed"] is True
        assert result["projection_state"] == "completed"
        print(
            f"committed {task.task_id} {task.owner_token} {task.generation}",
            flush=True,
        )
        await asyncio.sleep(3600)
    finally:
        await queue.close()


asyncio.run(run())
"""


async def test_sigkill_after_business_commit_before_ack_replays_idempotently(
    worker_env,
):
    runtime, engine, queue = worker_env
    task_id = await enqueue_record(queue, FIRST)
    child = await asyncio.create_subprocess_exec(
        sys.executable,
        "-c",
        COMMIT_BEFORE_ACK_CHILD,
        env=runtime.environment(),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        try:
            line = await asyncio.wait_for(child.stdout.readline(), 30)
        except TimeoutError as error:
            stderr = (await child.stderr.read()).decode(errors="replace")
            raise AssertionError(
                f"child did not commit; stderr={stderr}; evidence={runtime.directory}"
            ) from error
        assert line.startswith(b"committed "), (
            line,
            (await child.stderr.read()).decode(errors="replace"),
        )
        _, committed_id, old_owner, old_generation = line.decode().split()
        assert committed_id == task_id
        projected = await observe(engine, FIRST)
        assert_projected(projected, FIRST)
        state = await queue.get_task_v2(task_id)
        assert state is not None and state["status"] == "processing"

        child.kill()
        await child.wait()
        assert child.returncode == -signal.SIGKILL

        client = await queue._get_client()
        await client.delete(_v2_heartbeat_key(task_id))
        await client.zadd(_v2_p_key(TASK_TYPE), {task_id: 0})
        assert await queue._reclaim_expired_v2(TASK_TYPE) == 1
        new_task = await queue.dequeue_v2(TASK_TYPE)
        assert new_task is not None and new_task.task_id == task_id
        assert new_task.generation > int(old_generation)
        assert new_task.owner_token != old_owner

        factory = async_sessionmaker(
            engine, class_=AsyncSession, expire_on_commit=False
        )
        async with factory() as db:
            replay = await project_practice_answer(
                db,
                practice_record_id=FIRST,
                request_id="owned-replay-after-crash",
            )
        assert replay["processed"] is False and replay["duplicate"] is True
        assert await observe(engine, FIRST) == projected

        old_task = Task(
            task_id=task_id,
            task_type=TASK_TYPE,
            payload={"practice_record_id": FIRST},
            status=TaskStatus.PROCESSING,
            owner_token=old_owner,
            generation=int(old_generation),
        )
        before_late_ack = await queue.get_task_v2(task_id)
        assert await queue.complete_v2(old_task) == 0
        assert await queue.get_task_v2(task_id) == before_late_ack
        assert await queue.complete_v2(new_task) == 1
        assert await queue.has_completion_receipt_v2(task_id)
        runtime.record(
            "verified",
            scenario="sigkill-after-commit-before-ack",
            old_generation=int(old_generation),
            new_generation=new_task.generation,
        )
    finally:
        if child.returncode is None:
            child.kill()
            await child.wait()
