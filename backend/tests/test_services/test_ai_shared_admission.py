"""Provider capacity is shared while foreground work retains reserved room."""

from __future__ import annotations

import asyncio
import json
import threading
import time
from unittest.mock import AsyncMock

import fakeredis.aioredis
import pytest

from app.core import ai_shared_admission as admission
from app.core.config import settings
from app.core.resource_guard import ResourceGuard


@pytest.fixture
def shared(monkeypatch):
    server = fakeredis.FakeServer()
    guard = ResourceGuard()
    clients = []

    async def client():
        result = fakeredis.aioredis.FakeRedis(server=server, decode_responses=True)
        clients.append(result)
        return result

    monkeypatch.setattr(settings, "APP_ENV", "production")
    monkeypatch.setattr(settings, "REDIS_URL", "redis://isolated-test")
    monkeypatch.setattr(settings, "AI_GLOBAL_MAX_CONCURRENCY", 2)
    monkeypatch.setattr(settings, "AI_INTERACTIVE_RESERVED_SLOTS", 1)
    monkeypatch.setattr(settings, "AI_QUEUE_WAIT_TIMEOUT_SEC", 0.08)
    monkeypatch.setattr(settings, "PROCESS_ROLE", "web")
    monkeypatch.setattr(guard, "_get_redis_client", client)
    monkeypatch.setattr(admission, "resource_guard", guard)
    return guard, server


async def acquire(endpoint="https://vendor.example"):
    return await admission.acquire_shared_ai_lease(endpoint, time.monotonic() + 5)


@pytest.mark.asyncio
async def test_independent_guard_instances_share_capacity_and_release(
    shared, monkeypatch
):
    guard, _ = shared
    first = await acquire()
    second_guard = ResourceGuard()
    monkeypatch.setattr(second_guard, "_get_redis_client", guard._get_redis_client)
    monkeypatch.setattr(admission, "resource_guard", second_guard)
    second = await acquire()
    try:
        with pytest.raises(admission.SharedAdmissionRejectedError):
            await acquire()
        await first.close()
        replacement = await acquire()
        await first.close()
        with pytest.raises(admission.SharedAdmissionRejectedError):
            await acquire()
        await replacement.close()
    finally:
        await first.close()
        await second.close()


@pytest.mark.asyncio
async def test_background_saturation_leaves_interactive_capacity(shared, monkeypatch):
    monkeypatch.setattr(settings, "PROCESS_ROLE", "worker")
    background = await acquire()
    try:
        with pytest.raises(admission.SharedAdmissionRejectedError):
            await acquire()
        monkeypatch.setattr(settings, "PROCESS_ROLE", "web")
        foreground = await acquire()
        await foreground.close()
    finally:
        await background.close()


@pytest.mark.asyncio
async def test_cancellation_releases_partially_acquired_background_lease(
    shared, monkeypatch
):
    first, second = await acquire(), await acquire()
    monkeypatch.setattr(settings, "PROCESS_ROLE", "worker")
    monkeypatch.setattr(settings, "AI_QUEUE_WAIT_TIMEOUT_SEC", 2)
    pending = asyncio.create_task(acquire())
    await asyncio.sleep(0.03)
    pending.cancel()
    with pytest.raises(asyncio.CancelledError):
        await pending
    await first.close()
    await second.close()
    replacement = await acquire()
    await replacement.close()


@pytest.mark.asyncio
async def test_redis_failure_is_bounded_and_does_not_fall_back_in_production(
    shared, monkeypatch
):
    guard, _ = shared
    monkeypatch.setattr(guard, "_get_redis_client", AsyncMock(return_value=None))
    started = time.monotonic()
    with pytest.raises(admission.SharedAdmissionRejectedError):
        await acquire()
    assert time.monotonic() - started < 0.5


@pytest.mark.asyncio
async def test_lease_expiry_and_owner_fencing(shared):
    guard, _ = shared
    token = await guard.acquire_reservation(
        "ai_expiry", "old", owner_token="old", ttl_sec=1, capacity=1
    )
    assert token
    assert not await guard.release_reservation(token, "ai_expiry", owner_token="wrong")
    client = await guard._get_redis_client()
    try:
        await client.zadd(guard._zset_key("ai_expiry"), {token: time.time() - 1})
    finally:
        await client.aclose()
    replacement = await guard.acquire_reservation(
        "ai_expiry", "new", owner_token="new", capacity=1
    )
    assert replacement and replacement != token
    assert not await guard.release_reservation(token, "ai_expiry", owner_token="old")
    assert await guard.acquire_reservation("ai_expiry", "third", capacity=1) is None
    assert await guard.release_reservation(replacement, "ai_expiry", owner_token="new")


@pytest.mark.asyncio
async def test_distinct_providers_have_independent_capacity(shared):
    first, second = await acquire(), await acquire()
    try:
        independent = await acquire("https://other.example")
        await independent.close()
    finally:
        await first.close()
        await second.close()


@pytest.mark.asyncio
async def test_default_port_and_model_path_cannot_split_provider_capacity(shared):
    first = await acquire()
    second = await acquire("https://VENDOR.example:443/compatible/v1")
    try:
        with pytest.raises(admission.SharedAdmissionRejectedError):
            await acquire("https://vendor.example/v2")
    finally:
        await first.close()
        await second.close()


@pytest.mark.asyncio
async def test_script_cache_flush_recovers_without_capacity_leak(shared):
    guard, _ = shared
    first = await acquire()
    client = await guard._get_redis_client()
    try:
        await client.script_flush()
        second = await acquire()
        await first.close()
        await client.script_flush()
        await second.close()
    finally:
        await client.aclose()
    replacement = await acquire()
    await replacement.close()


@pytest.mark.asyncio
async def test_cancelled_gateway_holds_shared_slot_until_transport_finishes(
    shared, monkeypatch
):
    from app.ai import client as client_module
    from app.core.ai_runtime_guard import AIRuntimeGuard
    from app.services.safe_remote_fetch import RemoteResponse

    monkeypatch.setattr(settings, "AI_GLOBAL_MAX_CONCURRENCY", 1)
    monkeypatch.setattr(settings, "AI_INTERACTIVE_RESERVED_SLOTS", 0)
    local = AIRuntimeGuard()
    monkeypatch.setattr(local, "enforce_rate_limit", AsyncMock())
    monkeypatch.setattr(client_module, "ai_runtime_guard", local)
    started = asyncio.Event()
    finish = threading.Event()
    loop = asyncio.get_running_loop()

    def transport(*args, **kwargs):
        kwargs["on_dispatch"]()
        loop.call_soon_threadsafe(started.set)
        assert finish.wait(2)
        return RemoteResponse(
            200,
            json.dumps(
                {
                    "choices": [{"message": {"content": "ok"}}],
                    "usage": {"total_tokens": 5},
                }
            ).encode(),
            "application/json",
            "https://vendor.example/v1/chat/completions",
        )

    monkeypatch.setattr(client_module, "request_remote_bytes", transport)
    pending = asyncio.create_task(
        client_module.OpenAICompatibleClient().chat(
            [],
            api_key=str(1),
            model="synthetic",
            base_url="https://vendor.example/v1",
            timeout=2,
        )
    )
    try:
        await asyncio.wait_for(started.wait(), 1)
        pending.cancel()
        await asyncio.sleep(0)
        assert not pending.done()
        with pytest.raises(admission.SharedAdmissionRejectedError):
            await acquire()
        assert local.metrics_snapshot()["in_flight"] == 1
    finally:
        finish.set()
        with pytest.raises(asyncio.CancelledError):
            await pending
    assert local.metrics_snapshot()["in_flight"] == 0
    replacement = await acquire()
    await replacement.close()
