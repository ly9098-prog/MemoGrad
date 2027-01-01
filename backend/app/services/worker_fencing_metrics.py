"""Mirror non-HTTP queue counters for API-side metric scrapes.

The production worker (``python -m app.worker_main``) and scheduler
(``python -m app.scheduler_main``) run without an HTTP listener, so their
in-process counters are never scraped directly. This module publishes only
deltas of the unified queue counters into the shared Redis instance per
process role; the API process reads them back for ``/health/metrics`` as
``task_queue_worker_*`` and ``task_queue_scheduler_*``.

Aggregate keys are intentionally persistent (no TTL) so Prometheus counters
remain monotonic across long idle periods and continuous activity. Each
publish also clears any legacy TTL with ``PERSIST``. If a key is missing after
Redis data loss or manual deletion, the atomic Lua ``INCRBY`` rebuilds it from
the outstanding per-process deltas without losing concurrent updates; that
loss is reported to Prometheus as a normal counter reset. Redis outages degrade
to reporting zero, never to failing the role loop or the scrape.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable, Mapping
from typing import Any

logger = logging.getLogger("postgraduate-ai.queue-metrics")

QUEUE_METRIC_ROLES = ("worker", "scheduler")

WORKER_QUEUE_COUNTERS = (
    "owner_fencing_rejected",
    "permanent_fencing_rejected",
    "lease_renewal_failure",
    "duplicate_enqueue_prevented",
    "reaper_reclaimed",
    "enqueue_rejected",
    "dead_purge_count",
    "corrupt_cleaned",
    "queue_redis_failure",
    "hard_deadline_exceeded",
)

_last_published: dict[tuple[str, str, str], int] = {}


def reset_worker_fencing_metrics_state() -> None:
    """Clear per-process publication watermarks (test isolation only)."""
    _last_published.clear()


def _normalized_role(role: str) -> str:
    normalized = (role or "").strip().lower()
    if normalized not in QUEUE_METRIC_ROLES:
        raise ValueError(f"Unsupported queue metric role: {role!r}")
    return normalized


def queue_role_counter_key(environment: str, role: str, name: str) -> str:
    env = (environment or "unknown").strip().lower()
    return f"memograd:{env}:queue:{_normalized_role(role)}:fencing:{name}"


def worker_fencing_counter_key(environment: str, name: str) -> str:
    return queue_role_counter_key(environment, "worker", name)


def _default_cache() -> Any:
    from app.core.cache import cache

    return cache


async def publish_queue_role_metrics(
    metrics: Mapping[str, int],
    *,
    role: str,
    environment: str,
    store: Any | None = None,
) -> None:
    """Publish the delta of one non-HTTP process's queue counters.

    A process restart resets the local counters; ``_last_published`` is only
    process state, so the fresh process publishes its new events on top of the
    aggregate already stored in Redis. Failed publishes do not advance the
    watermark and are retried with the full outstanding delta next cycle. A
    zero delta still touches the key so legacy TTLs are cleared during idle
    periods.
    """
    try:
        target = _default_cache() if store is None else store
    except Exception:
        return
    env = (environment or "unknown").strip().lower()
    scope = _normalized_role(role)
    for name in WORKER_QUEUE_COUNTERS:
        await _publish_counter(target, env=env, role=scope, name=name, metrics=metrics)


async def publish_worker_fencing_metrics(
    metrics: Mapping[str, int],
    *,
    environment: str,
    store: Any | None = None,
) -> None:
    """Publish the delta of one worker process's queue counters."""
    await publish_queue_role_metrics(
        metrics, role="worker", environment=environment, store=store
    )


async def _publish_counter(
    target: Any,
    *,
    env: str,
    role: str,
    name: str,
    metrics: Mapping[str, int],
) -> None:
    if name not in metrics:
        return
    try:
        current = max(0, int(metrics.get(name, 0) or 0))
    except (TypeError, ValueError):
        return
    watermark_key = (env, role, name)
    previous = _last_published.get(watermark_key, 0)
    if current < previous:
        previous = 0
    delta = current - previous
    try:
        await target.increment_by_strict(queue_role_counter_key(env, role, name), delta)
    except Exception:
        return
    _last_published[watermark_key] = current


async def read_queue_role_metrics(
    *, role: str, environment: str, store: Any | None = None
) -> dict[str, int]:
    try:
        target = _default_cache() if store is None else store
    except Exception:
        return {}
    env = (environment or "unknown").strip().lower()
    scope = _normalized_role(role)
    values: dict[str, int] = {}
    for name in WORKER_QUEUE_COUNTERS:
        try:
            raw = await target.get_strict(queue_role_counter_key(env, scope, name))
        except Exception:
            return {}
        try:
            values[name] = max(0, int(raw or 0))
        except (TypeError, ValueError):
            values[name] = 0
    return values


async def read_worker_fencing_metrics(
    *, environment: str, store: Any | None = None
) -> dict[str, int]:
    return await read_queue_role_metrics(
        role="worker", environment=environment, store=store
    )


async def append_queue_role_metrics(
    lines: list[str],
    *,
    role: str,
    environment: str,
    store: Any | None = None,
) -> None:
    values = await read_queue_role_metrics(
        role=role, environment=environment, store=store
    )
    prefix = f"task_queue_{_normalized_role(role)}_"
    for name in WORKER_QUEUE_COUNTERS:
        lines.append(f"{prefix}{name} {values.get(name, 0)}")


async def append_worker_fencing_metrics(
    lines: list[str], *, environment: str, store: Any | None = None
) -> None:
    await append_queue_role_metrics(
        lines, role="worker", environment=environment, store=store
    )


async def run_queue_role_metrics_publisher(
    role: str,
    *,
    environment: str,
    metrics_provider: Callable[[], Mapping[str, int]],
    interval: int = 60,
) -> None:
    """Publish this process's queue deltas on a fixed cadence.

    The caller supplies the counter registry so this module stays free of
    service imports; resolving it per cycle also keeps a late-imported registry
    visible. Failures degrade to an idle cycle instead of failing the role.
    """
    while True:
        try:
            metrics = metrics_provider()
            await publish_queue_role_metrics(metrics, role=role, environment=environment)
        except Exception:
            logger.debug("Queue metrics publish skipped", exc_info=True)
        await asyncio.sleep(interval)
