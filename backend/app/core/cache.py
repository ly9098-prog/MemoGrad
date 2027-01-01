import hashlib
import json
import logging
import random
from collections.abc import Callable, Sequence
from functools import wraps
from typing import Any

from app.core.config import settings

logger = logging.getLogger("postgraduate-ai.cache")

_DEFAULT_TTL = 300


def _safe_ttl(ttl: int) -> int:
    """Clamp non-positive TTLs to the default.

    redis-py passes ``ex=0`` through as ``EX 0``, which creates a key that
    never expires (and a lock that is never released). Callers only pass
    positive TTLs today, so this is purely defensive.
    """
    return ttl if ttl and ttl > 0 else _DEFAULT_TTL


_COMPARE_AND_DELETE_SCRIPT = """
if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
end
return 0
"""

_COMPARE_AND_SET_SCRIPT = """
if redis.call("GET", KEYS[1]) == ARGV[1] then
    redis.call("SET", KEYS[1], ARGV[2], "EX", ARGV[3])
    return 1
end
return 0
"""

_GUARDED_MUTATION_SCRIPT = """
local plan = cjson.decode(ARGV[1])
for _, check in ipairs(plan.checks) do
    if redis.call('GET', KEYS[check[1]]) ~= check[2] then return 0 end
end
for _, counter in ipairs(plan.increments) do
    local value = redis.call('INCR', KEYS[counter[1]])
    if value == 1 then redis.call('EXPIRE', KEYS[counter[1]], counter[2]) end
end
for _, entry in ipairs(plan.values) do
    redis.call('SET', KEYS[entry[1]], entry[2], 'EX', entry[3])
end
for _, index in ipairs(plan.deletes) do redis.call('DEL', KEYS[index]) end
return 1
"""

_ADVANCE_INTEGER_MARKER_SCRIPT = """
local current = tonumber(redis.call("GET", KEYS[1]) or "0")
local candidate = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
if candidate <= current then
    candidate = current + 1
end
redis.call("SET", KEYS[1], candidate, "EX", ttl)
return candidate
"""

_RENEW_LOCK_SCRIPT = """
if redis.call("GET", KEYS[1]) == ARGV[1] then
    redis.call("EXPIRE", KEYS[1], ARGV[2])
    return 1
end
return 0
"""

_RESERVE_TOKEN_BUDGET_SCRIPT = """
local charged_daily = math.max(tonumber(redis.call("GET", KEYS[1]) or "0"), tonumber(ARGV[1]))
local charged_monthly = math.max(tonumber(redis.call("GET", KEYS[2]) or "0"), tonumber(ARGV[2]))
local requested = tonumber(ARGV[3])
local daily_limit = tonumber(ARGV[4])
local monthly_limit = tonumber(ARGV[5])
local daily_ttl = tonumber(ARGV[6])
local monthly_ttl = tonumber(ARGV[7])
if daily_limit > 0 and charged_daily + requested > daily_limit then
    return 0
end
if monthly_limit > 0 and charged_monthly + requested > monthly_limit then
    return 0
end
redis.call("SET", KEYS[1], charged_daily + requested, "EX", daily_ttl)
redis.call("SET", KEYS[2], charged_monthly + requested, "EX", monthly_ttl)
return 1
"""

_RELEASE_TOKEN_BUDGET_SCRIPT = """
local requested = tonumber(ARGV[1])
local daily = tonumber(redis.call("GET", KEYS[1]) or "0")
local monthly = tonumber(redis.call("GET", KEYS[2]) or "0")
if daily > 0 then
    redis.call("DECRBY", KEYS[1], math.min(daily, requested))
end
if monthly > 0 then
    redis.call("DECRBY", KEYS[2], math.min(monthly, requested))
end
return 1
"""

_RESERVE_RATE_LIMITS_SCRIPT = """
for i, key in ipairs(KEYS) do
    if tonumber(redis.call('GET', key) or '0') >= tonumber(ARGV[2 * i - 1]) then
        return 0
    end
end
for i, key in ipairs(KEYS) do
    local value = redis.call('INCR', key)
    if value == 1 then redis.call('EXPIRE', key, ARGV[2 * i]) end
end
return 1
"""


class CacheUnavailableError(RuntimeError):
    """Raised when a security-sensitive Redis operation cannot be completed."""


class CacheClient:
    """Redis 缓存客户端封装。

    Redis 不可用时静默降级为进程内缓存，不影响核心功能。
    """

    def __init__(self):
        self._client: Redis | None = None  # noqa: F821
        self._enabled = bool(settings.REDIS_URL)
        self._stats: dict[str, int] = {"hits": 0, "misses": 0}
        # 进程内缓存后备（Redis 不可用时使用）
        self._local: dict[str, tuple[float, Any]] = {}
        self._local_max_size = 512

    # ── 进程内缓存后备 ──

    def _local_get(self, key: str) -> Any | None:
        entry = self._local.get(key)
        if entry is None:
            self._stats["misses"] += 1
            return None
        expiry, value = entry
        if expiry is not None and expiry < __import__("time").time():
            self._local.pop(key, None)
            self._stats["misses"] += 1
            return None
        self._stats["hits"] += 1
        return value

    def _local_set(self, key: str, value: Any, ttl: int | None = 300) -> None:
        self.purge_expired_local()
        if key not in self._local and len(self._local) >= self._local_max_size:
            # 简单清理：清空过期条目
            now = __import__("time").time()
            stale = [
                k
                for k, (exp, _) in self._local.items()
                if exp is not None and exp < now
            ]
            for k in stale:
                self._local.pop(k, None)
            # 如果仍然超出容量，放弃缓存此条目
            if len(self._local) >= self._local_max_size:
                return
        expiry = None if ttl is None else __import__("time").time() + _safe_ttl(ttl)
        self._local[key] = (expiry, value)

    def _local_increment(self, key: str, ttl: int) -> int:
        """Increment a process-local counter without extending its window.

        Mirrors the Redis path, which runs ``INCR`` and sets ``EXPIRE`` only when
        the counter was created: the window is anchored at the first increment
        and later increments inside it only add to the value. Refreshing the
        expiry on every write instead would let a caller whose requests are
        already over the limit keep pushing the end of its own window back, so a
        client that keeps retrying stays blocked until it goes quiet for a full
        window rather than recovering when the window elapses.
        """
        now = __import__("time").time()
        entry = self._local.get(key)
        if entry is not None and (entry[0] is None or entry[0] >= now):
            expiry, stored = entry
            self._stats["hits"] += 1
            value = int(stored) + 1
            # Keep the original expiry, including ``None`` for a persistent key.
            self._local[key] = (expiry, value)
            return value
        self._stats["misses"] += 1
        self._local_set(key, 1, ttl)
        return 1

    def _local_delete(self, pattern: str) -> int:
        import fnmatch

        removed = 0
        for k in list(self._local.keys()):
            if fnmatch.fnmatch(k, pattern):
                self._local.pop(k, None)
                removed += 1
        return removed

    def _local_clear(self) -> int:
        n = len(self._local)
        self._local.clear()
        return n

    def purge_expired_local(self) -> int:
        """Drop expired process-local entries even when their keys are idle."""
        now = __import__("time").time()
        stale = [
            key
            for key, (expiry, _value) in self._local.items()
            if expiry is not None and expiry < now
        ]
        for key in stale:
            self._local.pop(key, None)
        return len(stale)

    @property
    def is_enabled(self) -> bool:
        return self._enabled

    async def _ensure_client(self):
        if not self._enabled:
            return None
        if self._client is not None:
            return self._client
        try:
            import redis.asyncio as redis

            self._client = redis.from_url(
                settings.REDIS_URL,
                socket_connect_timeout=2,
                socket_timeout=2,
                decode_responses=False,
            )
            await self._client.ping()
            logger.info("Redis 连接成功")
        except Exception as e:
            logger.warning("Redis 不可用: %s", e)
            self._client = None
        return self._client

    async def ping(self) -> bool:
        """Return True only if a real Redis PING succeeds.

        ``get``/``set`` deliberately fall back to the in-process cache, which
        means they can report success while Redis is down.  Readiness and
        health probes must never be masked by that fallback, so they use this
        method instead.
        """
        if not self._enabled:
            return False
        try:
            client = await self._ensure_client()
            if client is None:
                return False
            return bool(await client.ping())
        except Exception:
            return False

    async def get(self, key: str) -> Any | None:
        if not self._enabled:
            return self._local_get(key)
        try:
            client = await self._ensure_client()
            if client is None:
                return self._local_get(key)
            val = await client.get(key)
            if val:
                self._stats["hits"] += 1
                return json.loads(val)
            self._stats["misses"] += 1
            return None
        except Exception:
            return self._local_get(key)

    async def get_strict(self, key: str) -> Any | None:
        """Get without falling back across processes when Redis is configured."""
        if not self._enabled:
            return self._local_get(key)
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        try:
            val = await client.get(key)
            return json.loads(val) if val else None
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    async def set(self, key: str, value: Any, ttl: int = 300) -> None:
        ttl = _safe_ttl(ttl)
        if not self._enabled:
            self._local_set(key, value, ttl)
            return
        self.purge_expired_local()
        try:
            client = await self._ensure_client()
            if client is None:
                self._local_set(key, value, ttl)
                return
            await client.set(key, json.dumps(value, default=str), ex=ttl)
        except Exception:
            self._local_set(key, value, ttl)

    async def set_strict(self, key: str, value: Any, ttl: int | None = 300) -> None:
        # None is reserved for low-cardinality, persistent security markers.
        ttl = _safe_ttl(ttl) if ttl is not None else None
        if not self._enabled:
            self._local_set(key, value, ttl)
            return
        self.purge_expired_local()
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        try:
            await client.set(key, json.dumps(value, default=str), ex=ttl)
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    async def compare_and_set_strict(
        self, key: str, expected: str, value: Any, *, ttl: int
    ) -> bool:
        """Replace a claimed key only if its original raw value is unchanged."""
        ttl = _safe_ttl(ttl)
        if not self._enabled:
            entry = self._local.get(key)
            if entry is None:
                return False
            expiry, stored = entry
            if (
                expiry is not None and expiry <= __import__("time").time()
            ) or stored != expected:
                return False
            self._local_set(key, value, ttl)
            return True
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        try:
            return bool(
                await client.eval(
                    _COMPARE_AND_SET_SCRIPT,
                    1,
                    key,
                    expected,
                    json.dumps(value, default=str),
                    ttl,
                )
            )
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    async def commit_guarded_strict(
        self,
        *,
        locks: Sequence[tuple[str, str]],
        expected: dict[str, Any],
        values: Sequence[tuple[str, Any, int]] = (),
        increments: Sequence[tuple[str, int]] = (),
        deletes: Sequence[str] = (),
    ) -> bool:
        """Commit a decision only while all owners and read values still match.

        Checks and mutations run in one Redis script. An expired lease or
        challenge rejects the entire decision, including counter changes.
        The explicit local mode performs the same work without yielding.
        """
        if not locks:
            raise ValueError("A guarded mutation requires a lock owner")
        if not self._enabled:
            if any(self._local_get(key) != owner for key, owner in locks):
                return False
            if any(self._local_get(key) != value for key, value in expected.items()):
                return False
            self.purge_expired_local()
            mutation_keys = {key for key, _, _ in values} | {
                key for key, _ in increments
            }
            if len(set(self._local) | mutation_keys) > self._local_max_size:
                raise CacheUnavailableError("Local guarded ledger capacity exhausted")
            for key, ttl in increments:
                current = int(self._local_get(key) or 0)
                expiry = (
                    self._local[key][0]
                    if current
                    else __import__("time").time() + _safe_ttl(ttl)
                )
                self._local[key] = (expiry, current + 1)
            for key, value, ttl in values:
                self._local_set(key, value, ttl)
            for key in deletes:
                self._local.pop(key, None)
            return True
        checks = [
            *locks,
            *(
                (key, json.dumps(value, default=str) if value is not None else False)
                for key, value in expected.items()
            ),
        ]
        keys = list(
            dict.fromkeys(
                [
                    *(key for key, _ in checks),
                    *(key for key, _ in increments),
                    *(key for key, _, _ in values),
                    *deletes,
                ]
            )
        )
        indices = {key: index + 1 for index, key in enumerate(keys)}
        plan = {
            "checks": [(indices[key], value) for key, value in checks],
            "increments": [(indices[key], _safe_ttl(ttl)) for key, ttl in increments],
            "values": [
                (indices[key], json.dumps(value, default=str), _safe_ttl(ttl))
                for key, value, ttl in values
            ],
            "deletes": [indices[key] for key in deletes],
        }
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        try:
            return bool(
                await client.eval(
                    _GUARDED_MUTATION_SCRIPT, len(keys), *keys, json.dumps(plan)
                )
            )
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    async def advance_integer_marker_strict(
        self, key: str, candidate: int, *, ttl: int
    ) -> int:
        """Atomically raise a monotonic integer marker and return its value."""
        candidate = int(candidate)
        ttl = _safe_ttl(ttl)
        if not self._enabled:
            current = int(self._local_get(key) or 0)
            value = candidate if candidate > current else current + 1
            self._local_set(key, value, ttl)
            return value
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        try:
            return int(
                await client.eval(
                    _ADVANCE_INTEGER_MARKER_SCRIPT,
                    1,
                    key,
                    candidate,
                    ttl,
                )
            )
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    async def reserve_token_budget_strict(
        self,
        *,
        day_key: str,
        month_key: str,
        used_daily: int,
        used_monthly: int,
        tokens: int,
        daily_limit: int,
        monthly_limit: int,
        daily_ttl: int,
        monthly_ttl: int,
    ) -> bool:
        """Charge a hold against a ledger containing settled and pending usage.

        A concurrent SQL read may predate another caller's settlement. Keeping
        actual charges here prevents that stale read from reusing spent budget.
        SQL totals seed a missing ledger and never add the same usage twice.
        Both periods are charged even when unlimited, so policy changes cannot
        lose in-flight usage or refund another request's hold.
        """
        tokens = max(1, int(tokens))
        used_daily = max(0, int(used_daily))
        used_monthly = max(0, int(used_monthly))
        daily_limit = max(0, int(daily_limit))
        monthly_limit = max(0, int(monthly_limit))
        if not self._enabled:
            self.purge_expired_local()
            if len(set(self._local) | {day_key, month_key}) > self._local_max_size:
                raise CacheUnavailableError("Local token ledger capacity exhausted")
            charged_daily = max(int(self._local_get(day_key) or 0), used_daily)
            charged_monthly = max(int(self._local_get(month_key) or 0), used_monthly)
            if daily_limit > 0 and charged_daily + tokens > daily_limit:
                return False
            if monthly_limit > 0 and charged_monthly + tokens > monthly_limit:
                return False
            self._local_set(day_key, charged_daily + tokens, daily_ttl)
            self._local_set(month_key, charged_monthly + tokens, monthly_ttl)
            return True
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        try:
            return bool(
                await client.eval(
                    _RESERVE_TOKEN_BUDGET_SCRIPT,
                    2,
                    day_key,
                    month_key,
                    used_daily,
                    used_monthly,
                    tokens,
                    daily_limit,
                    monthly_limit,
                    _safe_ttl(daily_ttl),
                    _safe_ttl(monthly_ttl),
                )
            )
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    async def release_token_budget_strict(
        self,
        *,
        day_key: str,
        month_key: str,
        tokens: int,
        actual_tokens: int = 0,
    ) -> None:
        """Refund unused tokens, keeping settled usage and the period's expiry."""
        refund = max(0, int(tokens)) - max(0, int(actual_tokens))
        if not refund:
            return
        if not self._enabled:
            for key in (day_key, month_key):
                current = int(self._local_get(key) or 0)
                if current > 0:
                    expiry = self._local[key][0]
                    self._local[key] = (expiry, max(0, current - refund))
            return
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        try:
            await client.eval(
                _RELEASE_TOKEN_BUDGET_SCRIPT,
                2,
                day_key,
                month_key,
                refund,
            )
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    @staticmethod
    def jitter_ttl(base: int = 300, percent: float = 0.1) -> int:
        variance = int(base * percent)
        if variance <= 0:
            return base
        return base + random.randint(-variance, variance)

    async def acquire_lock(self, key: str, value: str, ttl: int = 10) -> bool:
        ttl = _safe_ttl(ttl)
        if not self._enabled:
            # 本地模式：简单的原子化模拟
            now = __import__("time").time()
            entry = self._local.get(key)
            if entry is not None:
                exp, _ = entry
                if exp is None or exp > now:
                    return False
            self._local_set(key, value, ttl)
            return True
        try:
            client = await self._ensure_client()
            if client is None:
                now = __import__("time").time()
                entry = self._local.get(key)
                if entry is not None:
                    exp, _ = entry
                    if exp is None or exp > now:
                        return False
                self._local_set(key, value, ttl)
                return True
            return bool(await client.set(key, value, nx=True, ex=ttl))
        except Exception:
            return False

    async def acquire_lock_strict(self, key: str, value: str, ttl: int = 10) -> bool:
        ttl = _safe_ttl(ttl)
        if not self._enabled:
            return await self.acquire_lock(key, value, ttl)
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        try:
            return bool(await client.set(key, value, nx=True, ex=ttl))
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    async def renew_lock_strict(self, key: str, value: str, ttl: int = 10) -> bool:
        """Extend a lock lease only while the caller still owns it."""
        ttl = _safe_ttl(ttl)
        if not self._enabled:
            current = self._local_get(key)
            if current != value:
                return False
            self._local_set(key, value, ttl)
            return True
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        try:
            return bool(
                await client.eval(_RENEW_LOCK_SCRIPT, 1, key, value, ttl)
            )
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    async def release_lock(self, key: str, value: str) -> None:
        if not self._enabled:
            entry = self._local.get(key)
            if entry is not None:
                _, stored = entry
                if stored == value:
                    self._local.pop(key, None)
            return
        try:
            client = await self._ensure_client()
            if client is None:
                entry = self._local.get(key)
                if entry is not None:
                    _, stored = entry
                    if stored == value:
                        self._local.pop(key, None)
                return
            # Lua compare-and-delete: atomic, no TOCTOU race
            await client.eval(_COMPARE_AND_DELETE_SCRIPT, 1, key, value)
        except Exception:
            pass

    async def expire(self, key: str, ttl: int) -> bool:
        """Extend TTL for an existing key.

        Does NOT verify ownership — the caller must ensure it is safe
        to extend (e.g. the lock was acquired by this process).
        """
        ttl = _safe_ttl(ttl)
        if not self._enabled:
            return False
        try:
            client = await self._ensure_client()
            if client is None:
                return False
            return bool(await client.expire(key, ttl))
        except Exception:
            return False

    async def increment(self, key: str, *, ttl: int) -> int:
        """Atomically increment a fixed-window counter and return its value.

        The window starts at the first increment and is not extended by later
        ones; both the Redis branch and its process-local fallback behave the
        same way (see ``_local_increment``).
        """
        ttl = _safe_ttl(ttl)
        if not self._enabled:
            return self._local_increment(key, ttl)
        try:
            client = await self._ensure_client()
            if client is None:
                return self._local_increment(key, ttl)
            value = int(await client.incr(key))
            if value == 1:
                await client.expire(key, ttl)
            return value
        except Exception:
            return self._local_increment(key, ttl)

    async def increment_strict(self, key: str, *, ttl: int) -> int:
        ttl = _safe_ttl(ttl)
        if not self._enabled:
            return await self.increment(key, ttl=ttl)
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        script = """
        local value = redis.call('INCR', KEYS[1])
        if value == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
        return value
        """
        try:
            return int(await client.eval(script, 1, key, ttl))
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    async def increment_by_strict(self, key: str, amount: int) -> int:
        """Atomically add a non-negative delta to a persistent counter.

        ``INCRBY`` and ``PERSIST`` run in one Lua script so concurrent
        publishers cannot lose updates and legacy expiring counters become
        monotonic. A zero delta materializes or persists the key unchanged.
        """
        amount = int(amount)
        if amount < 0:
            raise ValueError("Increment amount must be non-negative")
        if not self._enabled:
            entry = self._local.get(key)
            now = __import__("time").time()
            current = (
                int(entry[1])
                if entry is not None and (entry[0] is None or entry[0] >= now)
                else 0
            )
            value = current + amount
            self._local_set(key, value, None)
            return value
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        script = """
        local value = redis.call('INCRBY', KEYS[1], ARGV[1])
        redis.call('PERSIST', KEYS[1])
        return value
        """
        try:
            return int(await client.eval(script, 1, key, amount))
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    async def reserve_rate_limits_strict(
        self, limits: list[tuple[str, int, int]]
    ) -> bool:
        """Charge all counters atomically, leaving every counter intact on denial."""
        if not limits or any(limit <= 0 for _, limit, _ in limits):
            raise ValueError("Rate limits must be positive")
        if not self._enabled:
            counts = [int(self._local_get(key) or 0) for key, _, _ in limits]
            if any(
                count >= limit
                for count, (_, limit, _) in zip(counts, limits, strict=True)
            ):
                return False
            for count, (key, _, ttl) in zip(counts, limits, strict=True):
                expiry = (
                    self._local[key][0]
                    if count
                    else __import__("time").time() + _safe_ttl(ttl)
                )
                self._local[key] = (expiry, count + 1)
            return True
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        arguments = [
            value for _, limit, ttl in limits for value in (limit, _safe_ttl(ttl))
        ]
        try:
            return bool(
                await client.eval(
                    _RESERVE_RATE_LIMITS_SCRIPT,
                    len(limits),
                    *(key for key, _, _ in limits),
                    *arguments,
                )
            )
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    async def delete(self, pattern: str) -> int:
        """按模式删除缓存，返回删除的 key 数量。

        Uses SCAN for safe iteration instead of KEYS (which blocks Redis).
        """
        self.purge_expired_local()
        if not self._enabled:
            return self._local_delete(pattern)
        try:
            client = await self._ensure_client()
            if client is None:
                return self._local_delete(pattern)
            return await self._scan_delete(client, pattern)
        except Exception:
            return self._local_delete(pattern)

    async def delete_strict(self, key: str) -> int:
        """Delete one exact security key without cross-process fallback."""
        if not self._enabled:
            return self._local_delete(key)
        client = await self._ensure_client()
        if client is None:
            raise CacheUnavailableError("Redis unavailable")
        try:
            return int(await client.delete(key))
        except Exception as exc:
            raise CacheUnavailableError("Redis unavailable") from exc

    async def _scan_delete(self, client, pattern: str, batch_size: int = 500) -> int:
        """Delete keys matching *pattern* via SCAN iteration.

        Avoids blocking the Redis event loop that KEYS would cause on
        large keyspaces. Iterates in batches of *batch_size*.
        """
        total = 0
        cursor = 0
        while True:
            cursor, keys = await client.scan(
                cursor=cursor,
                match=pattern,
                count=batch_size,
            )
            if keys:
                total += await client.delete(*keys)
            if cursor == 0:
                break
        return total

    async def delete_namespaced(self, pattern: str) -> int:
        """Delete keys under a namespace-safe pattern.

        Only operates on keys matching the given pattern. Use this for
        API-facing cache clearing instead of bare ``delete()`` to ensure
        namespace isolation is enforced at the call site.
        """
        return await self.delete(pattern)

    async def clear(self) -> int:
        """清空本地缓存。Redis FLUSHDB 已移除——使用 delete_namespaced 代替。

        Never call FLUSHDB — it would clear task queues, JWT blacklists,
        distributed locks, and other system namespaces.
        """
        logger.warning("cache.clear() called — only clears local cache, not Redis")
        return self._local_clear()

    def get_stats(self) -> dict:
        total = self._stats["hits"] + self._stats["misses"]
        hit_rate = round(self._stats["hits"] / total, 4) if total > 0 else 0.0
        return {
            "hits": self._stats["hits"],
            "misses": self._stats["misses"],
            "hit_rate": hit_rate,
            "enabled": self._enabled,
        }


cache = CacheClient()


def make_cache_key(prefix: str, *args, **kwargs) -> str:
    """生成稳定的缓存 key。"""
    raw = json.dumps({"args": args, "kwargs": kwargs}, sort_keys=True, default=str)
    digest = hashlib.md5(raw.encode()).hexdigest()[:16]
    return f"{prefix}:{digest}"


def cached(ttl: int = 300, key_prefix: str = ""):
    """缓存装饰器。

    Usage:
        @cached(ttl=600, key_prefix="practice_stats")
        async def get_stats(user_id, subject):
            ...
    """

    def decorator(func: Callable):
        @wraps(func)
        async def wrapper(*args, **kwargs):
            cache_key = make_cache_key(key_prefix or func.__name__, *args, **kwargs)
            result = await cache.get(cache_key)
            if result is not None:
                return result
            result = await func(*args, **kwargs)
            await cache.set(cache_key, result, ttl=ttl)
            return result

        return wrapper

    return decorator
