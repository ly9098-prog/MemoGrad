"""Mirror standalone-worker queue counters for API-side metric scrapes.

The production worker runs as ``python -m app.worker_main`` without an HTTP
listener, so its in-process counters are never scraped directly. This module
publishes only deltas of the unified worker queue counters into the shared
Redis instance; the API process reads them back for ``/health/metrics``.

Aggregate keys are intentionally persistent (no TTL) so Prometheus counters
remain monotonic across long idle periods and continuous activity. Each
publish also clears any legacy TTL with ``PERSIST``. If a key is missing after
Redis data loss or manual deletion, the atomic Lua ``INCRBY`` rebuilds it from
the outstanding per-process deltas without losing concurrent updates; that
loss is reported to Prometheus as a normal counter reset. Redis outages degrade
to reporting zero, never to failing the worker loop or the scrape.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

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

_last_published: dict[tuple[str, str], int] = {}


def reset_worker_fencing_metrics_state() -> None:
    """Clear per-process publication watermarks (test isolation only)."""
    _last_published.clear()


def worker_fencing_counter_key(environment: str, name: str) -> str:
    env = (environment or "unknown").strip().lower()
    return f"memograd:{env}:queue:worker:fencing:{name}"


def _default_cache() -> Any:
    from app.core.cache import cache

    return cache


async def publish_worker_fencing_metrics(
    metrics: Mapping[str, int],
    *,
    environment: str,
    store: Any | None = None,
) -> None:
    """Publish the delta of one worker process's queue counters.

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
    for name in WORKER_QUEUE_COUNTERS:
        await _publish_counter(target, env=env, name=name, metrics=metrics)


async def _publish_counter(
    target: Any,
    *,
    env: str,
    name: str,
    metrics: Mapping[str, int],
) -> None:
    if name not in metrics:
        return
    try:
        current = max(0, int(metrics.get(name, 0) or 0))
    except (TypeError, ValueError):
        return
    watermark_key = (env, name)
    previous = _last_published.get(watermark_key, 0)
    if current < previous:
        previous = 0
    delta = current - previous
    try:
        await target.increment_by_strict(
            worker_fencing_counter_key(env, name), delta
        )
    except Exception:
        return
    _last_published[watermark_key] = current


async def read_worker_fencing_metrics(
    *, environment: str, store: Any | None = None
) -> dict[str, int]:
    try:
        target = _default_cache() if store is None else store
    except Exception:
        return {}
    values: dict[str, int] = {}
    for name in WORKER_QUEUE_COUNTERS:
        try:
            raw = await target.get_strict(
                worker_fencing_counter_key(environment, name)
            )
        except Exception:
            return {}
        try:
            values[name] = max(0, int(raw or 0))
        except (TypeError, ValueError):
            values[name] = 0
    return values


async def append_worker_fencing_metrics(
    lines: list[str], *, environment: str, store: Any | None = None
) -> None:
    values = await read_worker_fencing_metrics(environment=environment, store=store)
    for name in WORKER_QUEUE_COUNTERS:
        lines.append(f"task_queue_worker_{name} {values.get(name, 0)}")
