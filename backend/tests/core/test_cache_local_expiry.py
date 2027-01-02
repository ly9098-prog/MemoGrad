import pytest

from app.core.cache import CacheClient, cache


def _clock(monkeypatch, start: float = 100.0) -> dict[str, float]:
    clock = {"now": start}
    monkeypatch.setattr("time.time", lambda: clock["now"])
    return clock


def test_idle_expired_local_entries_are_purged_before_new_write(monkeypatch):
    client = CacheClient()
    client._enabled = False
    monkeypatch.setattr("time.time", lambda: 10.0)
    client._local_set("expired", {"private": True}, ttl=1)
    client._local["expired"] = (9.0, {"private": True})
    monkeypatch.setattr("time.time", lambda: 20.0)

    client._local_set("current", {"ok": True}, ttl=30)

    assert "expired" not in client._local
    assert "current" in client._local


@pytest.mark.asyncio
async def test_local_increment_anchors_the_window_at_the_first_write(monkeypatch):
    """Retrying past the limit must not extend the fallback counter's expiry.

    ``increment`` mirrors ``INCR`` + ``EXPIRE``-on-create: the window starts at
    the first increment. Re-setting the TTL on every increment instead would let
    an over-limit caller keep its own window open forever, because each rejected
    request would push the expiry back.
    """
    clock = _clock(monkeypatch)
    client = CacheClient()
    client._enabled = False

    assert await client.increment("limit", ttl=60) == 1
    assert client._local["limit"] == (160.0, 1)

    clock["now"] = 150.0
    assert await client.increment("limit", ttl=60) == 2
    assert client._local["limit"] == (160.0, 2)

    # The window therefore clears on schedule even though the caller kept going.
    clock["now"] = 161.0
    assert await client.increment("limit", ttl=60) == 1
    assert client._local["limit"] == (221.0, 1)


@pytest.mark.asyncio
async def test_degraded_write_limit_recovers_when_its_window_elapses(monkeypatch):
    """A Redis outage must not turn the admin write limit into a sliding window."""
    from app.core.admin_redis import check_admin_ratelimit

    clock = _clock(monkeypatch)
    monkeypatch.setattr(cache, "_enabled", False)
    path = "/api/admin/v1/imports/x/approve"  # default class: 60 per minute

    allowed = []
    for second in range(61):
        clock["now"] = 100.0 + second
        allowed.append(await check_admin_ratelimit(501, path, fail_open=False))

    assert all(allowed[:60])
    assert allowed[60] is False

    # One window after the first attempt, the caller is served again. Extending
    # the fallback expiry on each increment would still report a full window
    # here (the last rejection would have moved the expiry to 220).
    clock["now"] = 200.0
    assert await check_admin_ratelimit(501, path, fail_open=False) is True
