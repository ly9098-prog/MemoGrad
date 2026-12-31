"""Bounded v2 queue inspection and erasure helpers without queue ownership."""

from __future__ import annotations

from typing import Any

import redis.exceptions as redis_exc

from app.services.task_queue_keys import (
    _v2_completed_key,
    _v2_corrupt_key,
    _v2_dead_key,
    _v2_dead_trimmed_key,
    _v2_fencing_key,
    _v2_heartbeat_key,
    _v2_idempotent_key,
    _v2_p_key,
    _v2_q_key,
    _v2_retry_key,
    _v2_task_hash_key,
)
from app.services.task_queue_v2_diagnostics_contract import build_v2_corrupt_entry


async def list_corrupt(queue: Any, task_type: str, limit: int) -> list[dict]:
    client = await queue._get_script_client()
    if client is None:
        return []
    try:
        members = await client.zrange(
            _v2_corrupt_key(task_type),
            0,
            limit - 1,
            desc=True,
            withscores=True,
        )
        result = []
        for task_id, score in members:
            raw = await client.hget(_v2_task_hash_key(task_id), "data")
            result.append(build_v2_corrupt_entry(task_id, score, raw))
        return result
    finally:
        await client.aclose()


async def purge_task(queue: Any, task_id: str, task_type: str) -> int:
    client = await queue._get_script_client()
    if client is None:
        raise RuntimeError("Cannot obtain Redis client")
    try:
        pipeline = client.pipeline(transaction=True)
        pipeline.lrem(_v2_q_key(task_type), 0, task_id)
        pipeline.zrem(_v2_p_key(task_type), task_id)
        pipeline.zrem(_v2_retry_key(task_type), task_id)
        pipeline.lrem(_v2_dead_key(task_type), 0, task_id)
        pipeline.zrem(_v2_dead_trimmed_key(task_type), task_id)
        pipeline.zrem(_v2_corrupt_key(task_type), task_id)
        pipeline.delete(
            _v2_task_hash_key(task_id),
            _v2_heartbeat_key(task_id),
            _v2_fencing_key(task_id),
            _v2_idempotent_key(task_id),
            _v2_completed_key(task_id),
        )
        return sum(int(value or 0) for value in await pipeline.execute())
    except redis_exc.RedisError:
        raise
    finally:
        await client.aclose()
