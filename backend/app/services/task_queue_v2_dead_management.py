"""Inspect and repair v2 dead-letter entries without queue ownership."""

from __future__ import annotations

import time
from typing import Any

from app.services.task_queue_keys import (
    _v2_dead_key,
    _v2_dead_trimmed_key,
    _v2_task_hash_key,
)
from app.services.task_queue_v2_dead_purge_contract import build_v2_dead_purge_plan
from app.services.task_queue_v2_diagnostics_contract import build_v2_dead_entry


async def list_dead(
    queue: Any,
    task_type: str,
    limit: int = 100,
) -> list[dict]:
    """Return active dead entries followed by trimmed overflow entries."""
    client = await queue._get_script_client()
    if client is None:
        return []
    try:
        seen: set[str] = set()
        result: list[dict] = []
        active_ids = await client.lrange(_v2_dead_key(task_type), 0, limit - 1)
        for task_id in active_ids:
            seen.add(task_id)
            raw = await client.hget(_v2_task_hash_key(task_id), "data")
            entry = build_v2_dead_entry(task_id, raw)
            entry.setdefault("dead_reason", "retry_exhausted")
            result.append(entry)
        remaining = max(0, limit - len(result))
        if remaining:
            trimmed_ids = await client.zrange(
                _v2_dead_trimmed_key(task_type),
                0,
                remaining - 1,
                desc=True,
            )
            for task_id in trimmed_ids:
                if task_id in seen:
                    continue
                raw = await client.hget(_v2_task_hash_key(task_id), "data")
                entry = build_v2_dead_entry(task_id, raw)
                entry.setdefault("dead_reason", "dead_list_trimmed")
                entry["trimmed"] = True
                result.append(entry)
        return result
    finally:
        await client.aclose()


async def purge_dead(
    queue: Any,
    task_type: str,
    max_age_sec: int,
    *,
    metrics: dict[str, int] | None = None,
) -> int:
    """Remove expired entries from both the dead list and trimmed overflow."""
    client = await queue._get_script_client()
    if client is None:
        return 0
    try:
        dead_key = _v2_dead_key(task_type)
        trimmed_key = _v2_dead_trimmed_key(task_type)
        active_ids = await client.lrange(dead_key, 0, -1)
        trimmed_ids = await client.zrange(trimmed_key, 0, -1)
        now = time.time()
        purged = 0
        for task_id in list(dict.fromkeys([*active_ids, *trimmed_ids])):
            raw = await client.hget(_v2_task_hash_key(task_id), "data")
            plan = build_v2_dead_purge_plan(
                raw,
                now=now,
                max_age_sec=max_age_sec,
            )
            if not plan.remove_from_dead:
                continue
            pipe = client.pipeline(transaction=True)
            pipe.lrem(dead_key, 1, task_id)
            pipe.zrem(trimmed_key, task_id)
            if plan.delete_hash:
                pipe.delete(_v2_task_hash_key(task_id))
            await pipe.execute()
            purged += 1
        if metrics is not None:
            metrics["dead_purge_count"] = metrics.get("dead_purge_count", 0) + purged
        return purged
    finally:
        await client.aclose()


async def delete_dead(queue: Any, task_type: str, task_id: str) -> bool:
    """Remove one dead entry from both indexes and delete its task hash."""
    client = await queue._get_script_client()
    if client is None:
        return False
    try:
        pipe = client.pipeline(transaction=True)
        pipe.lrem(_v2_dead_key(task_type), 1, task_id)
        pipe.zrem(_v2_dead_trimmed_key(task_type), task_id)
        pipe.delete(_v2_task_hash_key(task_id))
        await pipe.execute()
        return True
    finally:
        await client.aclose()
