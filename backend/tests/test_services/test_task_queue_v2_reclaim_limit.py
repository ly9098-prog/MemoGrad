"""Reaper re-admission budget and admission-state hash TTL.

A task whose worker is killed (OOM, SIGKILL, pod eviction) never reaches
``fail_v2``, so ``retry_count`` stays flat and the reaper used to re-admit it
forever. These tests drive the real Lua scripts through ``DurableTaskQueue``
against fakeredis: the reaper must stop after ``max_retries + 2`` re-admissions
and park the task in the existing dead-letter list.
"""

from __future__ import annotations

import json

import fakeredis
import fakeredis.aioredis
import pytest

from app.services.task_queue_keys import (
    _V2_IDEMPOTENCY_PREFIX,
    _v2_dead_key,
    _v2_heartbeat_key,
    _v2_p_key,
    _v2_q_key,
    _v2_task_hash_key,
)
from app.services.task_queue_script_bindings import SCRIPT_BINDINGS
from app.services.task_queue_service import (
    _PENDING_HASH_TTL,
    _RECLAIM_LIMIT_DEFAULT,
    DurableTaskQueue,
)

_TASK_TYPE = "import_pipeline"
_SCRIPTS = dict(SCRIPT_BINDINGS)


class _FakeQueue:
    def __init__(self, queue: DurableTaskQueue, server) -> None:
        self.queue = queue
        self.server = server

    def client(self):
        return fakeredis.aioredis.FakeRedis(server=self.server, decode_responses=True)


@pytest.fixture
def fake_queue(monkeypatch):
    server = fakeredis.FakeServer()
    queue = DurableTaskQueue(redis_url="redis://synthetic.invalid:6379/0")
    queue._redis_enabled = True

    async def get_client():
        return fakeredis.aioredis.FakeRedis(server=server, decode_responses=True)

    async def load_scripts(_client):
        return None

    async def evaluate(client, name, num_keys, *args):
        # Execute the shipped script text so key order and ARGV layout are real.
        return await client.eval(_SCRIPTS[name], num_keys, *args)

    monkeypatch.setattr(queue, "_get_client", get_client)
    monkeypatch.setattr(queue, "_get_script_client", get_client)
    monkeypatch.setattr(queue, "_load_scripts", load_scripts)
    monkeypatch.setattr(queue, "_evalsha_or_reload", evaluate)
    return _FakeQueue(queue, server)


async def _kill_worker(fake: _FakeQueue, task_id: str) -> None:
    """Simulate a worker that died without reporting failure."""
    redis_client = fake.client()
    try:
        await redis_client.delete(_v2_heartbeat_key(task_id))
        await redis_client.zadd(_v2_p_key(_TASK_TYPE), {task_id: 1})
    finally:
        await redis_client.aclose()


@pytest.mark.asyncio
async def test_idempotent_enqueue_sets_admission_state_hash_ttl(fake_queue):
    result = await fake_queue.queue.enqueue_v2(
        _TASK_TYPE, {"pipeline_id": "p-1"}, task_id="t-ttl"
    )

    assert result.accepted is True
    redis_client = fake_queue.client()
    try:
        hash_ttl = await redis_client.ttl(_v2_task_hash_key("t-ttl"))
        idem_ttl = await redis_client.ttl(f"{_V2_IDEMPOTENCY_PREFIX}:t-ttl")
    finally:
        await redis_client.aclose()
    assert hash_ttl == _PENDING_HASH_TTL
    # Both keys must die together, otherwise a later enqueue under the same id
    # would create a second hash while the first one lingers. Allow one second
    # of slack: the two TTLs are read by separate commands and fakeredis derives
    # each from its own clock read.
    assert abs(hash_ttl - idem_ttl) <= 1


@pytest.mark.asyncio
async def test_non_idempotent_enqueue_sets_admission_state_hash_ttl(fake_queue):
    result = await fake_queue.queue.enqueue_v2(
        _TASK_TYPE, {"pipeline_id": "p-2"}, idempotent=False
    )

    assert result.accepted is True
    redis_client = fake_queue.client()
    try:
        hash_ttl = await redis_client.ttl(_v2_task_hash_key(result.task_id))
    finally:
        await redis_client.aclose()
    assert hash_ttl == _PENDING_HASH_TTL


@pytest.mark.asyncio
async def test_reaper_parks_task_in_dead_after_reclaim_budget(fake_queue):
    max_retries = 1
    budget = max_retries + 2
    await fake_queue.queue.enqueue_v2(
        _TASK_TYPE,
        {"pipeline_id": "p-3"},
        task_id="t-reclaim",
        max_retries=max_retries,
    )

    for attempt in range(budget):
        claimed = await fake_queue.queue.dequeue_v2(_TASK_TYPE, lease_sec=30)
        assert claimed is not None, f"claim {attempt} lost the task"
        await _kill_worker(fake_queue, "t-reclaim")
        assert await fake_queue.queue._reclaim_expired_v2(_TASK_TYPE) == 1

    redis_client = fake_queue.client()
    try:
        assert await redis_client.hget(
            _v2_task_hash_key("t-reclaim"), "reclaim_count"
        ) == str(budget)
        ready_after_budget = await redis_client.lrange(_v2_q_key(_TASK_TYPE), 0, -1)
    finally:
        await redis_client.aclose()
    assert ready_after_budget == ["t-reclaim"]

    # Next re-admission exceeds the budget: the task must land in dead-letter,
    # not loop again.
    claimed = await fake_queue.queue.dequeue_v2(_TASK_TYPE, lease_sec=30)
    assert claimed is not None
    await _kill_worker(fake_queue, "t-reclaim")

    assert await fake_queue.queue._reclaim_expired_v2(_TASK_TYPE) == 0

    redis_client = fake_queue.client()
    try:
        data = await redis_client.hgetall(_v2_task_hash_key("t-reclaim"))
        dead_ids = await redis_client.lrange(_v2_dead_key(_TASK_TYPE), 0, -1)
        processing = await redis_client.zrange(_v2_p_key(_TASK_TYPE), 0, -1)
        ready = await redis_client.lrange(_v2_q_key(_TASK_TYPE), 0, -1)
    finally:
        await redis_client.aclose()

    assert data["status"] == "dead"
    assert data["dead_reason"] == "reclaim_limit_exceeded"
    assert data["owner_token"] == ""
    assert "reclaim_limit_exceeded" in data["error"]
    # The payload JSON must agree with the hash: the other failure paths rewrite
    # `data` before parking a task in dead-letter, and consumers of the payload
    # (duplicate-publish coordination, diagnostics) would otherwise see a task
    # whose hash says dead while its payload still says pending.
    payload = json.loads(data["data"])
    assert payload["status"] == "dead"
    assert payload["dead_reason"] == "reclaim_limit_exceeded"
    assert payload["owner_token"] == ""
    assert payload["lease_expires_at"] == 0
    assert "reclaim_limit_exceeded" in payload["error"]
    assert dead_ids == ["t-reclaim"]
    assert "t-reclaim" not in processing
    assert "t-reclaim" not in ready


@pytest.mark.asyncio
async def test_admin_retry_restores_the_reclaim_budget(fake_queue):
    """An operator retry must hand the task a full re-admission budget again.

    Without resetting ``reclaim_count`` the next reclaim after the fix sends the
    task straight back to dead, which silently defeats the only manual recovery
    path the reaper offers.
    """
    max_retries = 1
    budget = max_retries + 2
    await fake_queue.queue.enqueue_v2(
        _TASK_TYPE,
        {"pipeline_id": "p-5"},
        task_id="t-retried",
        max_retries=max_retries,
    )

    async def kill_once() -> int:
        claimed = await fake_queue.queue.dequeue_v2(_TASK_TYPE, lease_sec=30)
        assert claimed is not None
        await _kill_worker(fake_queue, "t-retried")
        return await fake_queue.queue._reclaim_expired_v2(_TASK_TYPE)

    for _ in range(budget):
        assert await kill_once() == 1
    # One more kill exceeds the budget and parks the task in dead-letter.
    assert await kill_once() == 0

    redis_client = fake_queue.client()
    try:
        assert await redis_client.hget(_v2_task_hash_key("t-retried"), "status") == "dead"
    finally:
        await redis_client.aclose()

    assert await fake_queue.queue.retry_from_dead_v2(_TASK_TYPE, "t-retried") is True

    redis_client = fake_queue.client()
    try:
        reset = await redis_client.hgetall(_v2_task_hash_key("t-retried"))
        ttl = await redis_client.ttl(_v2_task_hash_key("t-retried"))
    finally:
        await redis_client.aclose()
    assert reset["status"] == "pending"
    assert "reclaim_count" not in reset
    # The dead hash held the short terminal TTL; a retry must restore the
    # admission-state window or a late retry returns a hash about to expire.
    assert abs(ttl - _PENDING_HASH_TTL) <= 1

    for attempt in range(budget):
        assert await kill_once() == 1, f"reclaim {attempt} lost the restored budget"
    assert await kill_once() == 0

    redis_client = fake_queue.client()
    try:
        after = await redis_client.hgetall(_v2_task_hash_key("t-retried"))
    finally:
        await redis_client.aclose()
    assert after["status"] == "dead"
    assert after["dead_reason"] == "reclaim_limit_exceeded"


@pytest.mark.asyncio
async def test_reaper_uses_default_budget_for_envelopes_without_max_retries(
    fake_queue,
):
    """A legacy envelope that cannot supply ``max_retries`` gets the default."""
    await fake_queue.queue.enqueue_v2(
        _TASK_TYPE, {"pipeline_id": "p-4"}, task_id="t-legacy", max_retries=0
    )

    async def expire_lease() -> None:
        redis_client = fake_queue.client()
        try:
            await redis_client.hset(
                _v2_task_hash_key("t-legacy"),
                "data",
                '{"task_type": "import_pipeline"}',
            )
            await redis_client.zadd(_v2_p_key(_TASK_TYPE), {"t-legacy": 1})
        finally:
            await redis_client.aclose()

    for _ in range(_RECLAIM_LIMIT_DEFAULT):
        await expire_lease()
        assert await fake_queue.queue._reclaim_expired_v2(_TASK_TYPE) == 1

    await expire_lease()
    assert await fake_queue.queue._reclaim_expired_v2(_TASK_TYPE) == 0

    redis_client = fake_queue.client()
    try:
        data = await redis_client.hgetall(_v2_task_hash_key("t-legacy"))
    finally:
        await redis_client.aclose()
    assert data["status"] == "dead"
    assert data["dead_reason"] == "reclaim_limit_exceeded"
