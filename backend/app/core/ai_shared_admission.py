"""Cross-process AI capacity leases using the existing resource reservation API."""

from __future__ import annotations

import asyncio
import hashlib
import math
import time
import uuid
from dataclasses import dataclass, field
from urllib.parse import urlsplit

from app.core.config import settings
from app.core.resource_guard import resource_guard


class SharedAdmissionRejectedError(RuntimeError):
    pass


@dataclass
class SharedAILease:
    owner: str
    reservations: list[tuple[str, str]] = field(default_factory=list)

    async def close(self) -> None:
        reservations, self.reservations = self.reservations, []
        for resource_type, token in reversed(reservations):
            try:
                await resource_guard.release_reservation(
                    token, resource_type=resource_type, owner_token=self.owner
                )
            except Exception:
                continue


async def acquire_shared_ai_lease(
    endpoint: str, deadline: float, *, queue_deadline: float | None = None
) -> SharedAILease:
    lease = SharedAILease(uuid.uuid4().hex)
    if not settings.REDIS_URL and not resource_guard._is_restricted():
        return lease
    namespace = _provider_namespace(endpoint)
    total = settings.AI_GLOBAL_MAX_CONCURRENCY
    budgets = [(f"ai_{namespace}", total)]
    if settings.PROCESS_ROLE in {"worker", "scheduler"}:
        budgets.insert(
            0,
            (
                f"ai_background_{namespace}",
                total - settings.AI_INTERACTIVE_RESERVED_SLOTS,
            ),
        )
    queue_deadline = min(
        deadline,
        queue_deadline
        if queue_deadline is not None
        else time.monotonic() + settings.AI_QUEUE_WAIT_TIMEOUT_SEC,
    )
    ttl = max(1, math.ceil(deadline - time.monotonic()) + 30)
    try:
        async with asyncio.timeout_at(queue_deadline):
            for resource_type, capacity in budgets:
                await _reserve_capacity(lease, resource_type, capacity, ttl)
        return lease
    except BaseException as exc:
        await asyncio.shield(lease.close())
        if isinstance(exc, TimeoutError):
            raise SharedAdmissionRejectedError("ai_overloaded") from exc
        raise


async def _reserve_capacity(
    lease: SharedAILease, resource_type: str, capacity: int, ttl: int
) -> None:
    while True:
        token = await resource_guard.acquire_reservation(
            resource_type,
            task_id=lease.owner,
            owner_token=lease.owner,
            ttl_sec=ttl,
            capacity=capacity,
        )
        if token:
            lease.reservations.append((resource_type, token))
            return
        await asyncio.sleep(0.05)


def _provider_namespace(endpoint: str) -> str:
    parsed = urlsplit(endpoint)
    origin = (
        parsed.scheme.lower(),
        (parsed.hostname or "").lower().rstrip("."),
        parsed.port or (443 if parsed.scheme == "https" else 80),
    )
    environment = settings.APP_ENV.strip().lower()
    return hashlib.sha256(f"{environment}:{origin!r}".encode()).hexdigest()[:32]
