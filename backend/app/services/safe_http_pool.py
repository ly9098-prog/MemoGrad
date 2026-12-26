"""Bounded exclusive ownership of validated, pinned HTTP connections."""

from __future__ import annotations

import atexit
import http.client
import select
import threading
import time
from collections.abc import Callable

from app.core.config import settings

Connection = http.client.HTTPConnection
PoolKey = tuple[str, str, int, str, str]


class SafeHTTPConnectionPool:
    def __init__(self, maximum: int, idle_seconds: float) -> None:
        self.maximum = maximum
        self.idle_seconds = idle_seconds
        self._condition = threading.Condition()
        self._idle: list[tuple[PoolKey, Connection, float]] = []
        self._open = 0
        self._generation = 0
        self._reused = 0
        self._wait_timeouts = 0
        self._closed = False

    @staticmethod
    def _usable(connection: Connection) -> bool:
        if connection.sock is None:
            return False
        try:
            pending = getattr(connection.sock, "pending", None)
            if pending is not None and pending():
                return False
            readable, _, _ = select.select([connection.sock], [], [], 0)
            return not readable
        except (OSError, ValueError, TypeError):
            return False

    def _expire_idle(self) -> None:
        now = time.monotonic()
        retained = []
        for entry in self._idle:
            if now - entry[2] >= self.idle_seconds or not self._usable(entry[1]):
                entry[1].close()
                self._open -= 1
            else:
                retained.append(entry)
        self._idle = retained

    def acquire(
        self, key: PoolKey, factory: Callable[[], Connection], deadline: float
    ) -> tuple[Connection, bool, int]:
        with self._condition:
            while True:
                if self._closed:
                    raise TimeoutError("safe HTTP connection pool is closed")
                self._expire_idle()
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    self._wait_timeouts += 1
                    raise TimeoutError("safe HTTP connection pool wait timed out")
                for index, entry in enumerate(self._idle):
                    if entry[0] == key:
                        self._idle.pop(index)
                        self._reused += 1
                        return entry[1], True, self._generation
                if self._open >= self.maximum and self._idle:
                    self._idle.pop(0)[1].close()
                    self._open -= 1
                if self._open < self.maximum:
                    connection = factory()
                    self._open += 1
                    return connection, False, self._generation
                self._condition.wait(min(remaining, self.idle_seconds))

    def release(
        self, key: PoolKey, connection: Connection, generation: int, *, reusable: bool
    ) -> None:
        with self._condition:
            if (
                reusable
                and generation == self._generation
                and connection.sock is not None
            ):
                self._idle.append((key, connection, time.monotonic()))
            else:
                connection.close()
                self._open -= 1
            self._condition.notify_all()

    def close(self) -> None:
        with self._condition:
            if self._closed:
                return
            self._closed = True
            self._generation += 1
            for _, connection, _ in self._idle:
                connection.close()
                self._open -= 1
            self._idle.clear()
            self._condition.notify_all()

    def snapshot(self) -> dict[str, int]:
        with self._condition:
            return {
                "open": self._open,
                "idle": len(self._idle),
                "in_use": self._open - len(self._idle),
                "reused": self._reused,
                "wait_timeouts": self._wait_timeouts,
                "maximum": self.maximum,
            }


safe_http_pool = SafeHTTPConnectionPool(
    settings.AI_HTTP_POOL_MAX_CONNECTIONS, settings.AI_HTTP_POOL_IDLE_SEC
)
atexit.register(safe_http_pool.close)
