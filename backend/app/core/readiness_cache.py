"""Bounded per-process caching for infrequently changing readiness probes."""

import asyncio
import time

_NO_FALLBACK = object()


def _cancel_task(task):
    if not task.done() and not task.cancelling():
        task.cancel()


class CachedProbe:
    def __init__(
        self,
        *,
        ttl: float = 60,
        failure_ttl: float = 5,
        timeout: float | None = None,
        fallback=_NO_FALLBACK,
    ):
        self.ttl = ttl
        self.failure_ttl = failure_ttl
        self.timeout = timeout
        self.fallback = fallback
        if fallback is not _NO_FALLBACK and (timeout is None or timeout <= 0):
            raise ValueError("Diagnostic probes require a positive timeout")
        self._key = None
        self._value = None
        self._expires_at = 0.0
        self._loop = None
        self._lock = None
        self._pending = None
        self._closed = False

    def open(self):
        self._closed = False
        self._key = None

    async def close(self):
        self._closed = True
        task = self._pending
        if task is not None and not task.done():
            _cancel_task(task)
            await asyncio.wait((task,), timeout=self.timeout)
        self._key = None

    async def _run_probe(self, probe, *args, **kwargs):
        if self.fallback is _NO_FALLBACK:
            return await probe(*args, **kwargs)
        if self._pending is not None and not self._pending.done():
            raise TimeoutError("Diagnostic refresh is still settling")
        loop = asyncio.get_running_loop()
        task = loop.create_task(probe(*args, **kwargs), name="readiness-diagnostic")
        self._pending = task
        watchdog = loop.call_later(self.timeout, _cancel_task, task)

        def completed(finished):
            watchdog.cancel()
            if not finished.cancelled():
                finished.exception()

        task.add_done_callback(completed)
        try:
            done, _ = await asyncio.wait((task,), timeout=self.timeout)
        except asyncio.CancelledError:
            _cancel_task(task)
            raise
        if not done or task.cancelled():
            raise TimeoutError("Diagnostic refresh exceeded its deadline")
        return task.result()

    async def get(self, probe, *args, **kwargs):
        loop = asyncio.get_running_loop()
        if self._loop is not loop:
            self._loop = loop
            self._lock = asyncio.Lock()
            self._key = None
            self._pending = None
            self._closed = False
        if self._closed and self.fallback is not _NO_FALLBACK:
            return self.fallback
        key = (probe, args, tuple(sorted(kwargs.items())))
        async with self._lock:
            if self._key == key and time.monotonic() < self._expires_at:
                return self._value
            failed = False
            try:
                value = await self._run_probe(probe, *args, **kwargs)
            except Exception:
                if self.fallback is _NO_FALLBACK:
                    raise
                value = self.fallback
                failed = True
            failed = (
                failed
                or value is False
                or (
                    isinstance(value, str)
                    and value in {"unavailable", "stale", "degraded"}
                )
                or (isinstance(value, dict) and value.get("status") == "unavailable")
            )
            self._value = value
            self._key = key
            self._expires_at = time.monotonic() + (
                self.failure_ttl if failed else self.ttl
            )
            return value
