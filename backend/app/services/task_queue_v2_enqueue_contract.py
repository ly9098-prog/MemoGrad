"""Prepare and interpret v2 enqueue requests without Redis ownership."""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass
from typing import Any, Callable

from app.services import worker_task_types
from app.services.practice.answer_projection_contract import (
    ANSWER_PROJECTION_TASK_TYPE,
    parse_answer_projection_payload,
)
from app.services.task_queue_contract import (
    _CURRENT_TASK_SCHEMA_VERSION,
    EnqueueResult,
    Task,
    _minimum_worker_version_for_task,
    _normalize_task_schema_version,
)

# The ops smoke test enqueues into a throwaway namespace it consumes itself.
# The prefix keeps that self-check possible without opening the whitelist.
_SMOKE_TASK_TYPE_PREFIX = "smoke_test_"


@dataclass(slots=True)
class V2EnqueuePlan:
    task: Task
    task_json: str
    idempotent: bool


def _validate_task_type(task_type: str) -> None:
    """Reject task types no consumer will ever drain.

    A typo or a producer added ahead of its worker creates a ready key nobody
    reads and a task hash that outlives it. Only the types the worker and
    reaper actually consume (plus the smoke-test namespace) may be admitted.
    """
    allowed = worker_task_types.enqueue_task_types()
    if task_type in allowed or task_type.startswith(_SMOKE_TASK_TYPE_PREFIX):
        return
    known = ", ".join(sorted(allowed))
    raise ValueError(f"unknown task_type {task_type!r}; expected one of: {known}")


def build_v2_enqueue_plan(
    task_type: str,
    payload: dict[str, Any],
    *,
    task_id: str | None,
    max_retries: int,
    schema_version: int | None,
    minimum_worker_version: int | None,
    correlation: Callable[[dict[str, Any]], tuple[str, str]],
    idempotent: bool = True,
) -> V2EnqueuePlan:
    """Validate producer inputs and build the immutable v2 task payload."""
    _validate_task_type(task_type)
    tid = task_id or f"task_{uuid.uuid4().hex}"
    trace_id, request_id = correlation(payload)
    effective_schema_version = int(
        _CURRENT_TASK_SCHEMA_VERSION if schema_version is None else schema_version
    )
    if effective_schema_version <= 0:
        raise ValueError("schema_version must be positive")
    effective_schema_version = _normalize_task_schema_version(
        task_type, effective_schema_version
    )
    if task_type == ANSWER_PROJECTION_TASK_TYPE:
        parse_answer_projection_payload(payload)
    effective_minimum_worker_version = int(
        _minimum_worker_version_for_task(task_type, effective_schema_version)
        if minimum_worker_version is None
        else minimum_worker_version
    )
    if effective_minimum_worker_version <= 0:
        raise ValueError("minimum_worker_version must be positive")
    task = Task(
        task_id=tid,
        task_type=task_type,
        payload=payload,
        max_retries=max_retries,
        trace_id=trace_id,
        request_id=request_id,
        schema_version=effective_schema_version,
        minimum_worker_version=effective_minimum_worker_version,
    )
    return V2EnqueuePlan(
        task=task,
        task_json=json.dumps(task.to_dict(), default=str),
        # Deduplication needs an explicit caller id to deduplicate against; a
        # generated id plus ``idempotent=False`` must stay non-idempotent so a
        # caller asking for repeats actually gets them.
        #
        # An explicit ``task_id`` with ``idempotent=False`` means "re-place this id",
        # not "run it twice": the non-idempotent script only rewrites data/status,
        # so the same id then appears in ready twice and both claims fence each
        # other through the generation counter. That combination is only used for
        # overwrite-style rescheduling of one id; do not use it to fan out work.
        idempotent=idempotent and task_id is not None,
    )


def v2_enqueue_unavailable() -> EnqueueResult:
    return EnqueueResult(
        accepted=False,
        task_id=None,
        reason="redis_unavailable",
        retry_after=30,
    )


def v2_enqueue_duplicate(task_id: str) -> EnqueueResult:
    return EnqueueResult(accepted=True, task_id=task_id, reason="duplicate")


def v2_enqueue_queue_full() -> EnqueueResult:
    return EnqueueResult(
        accepted=False,
        task_id=None,
        reason="queue_full",
        retry_after=30,
    )


def v2_enqueue_internal_error() -> EnqueueResult:
    return EnqueueResult(
        accepted=False,
        task_id=None,
        reason="internal_error",
        retry_after=30,
    )


def build_v1_enqueue_task(
    task_type: str,
    payload: dict[str, Any],
    *,
    task_id: str | None,
    max_retries: int,
    correlation: Callable[[dict[str, Any]], tuple[str, str]],
) -> Task:
    """Build the historical v1 task shape without schema-version controls."""
    tid = task_id or f"task_{uuid.uuid4().hex}"
    trace_id, request_id = correlation(payload)
    return Task(
        task_id=tid,
        task_type=task_type,
        payload=payload,
        max_retries=max_retries,
        trace_id=trace_id,
        request_id=request_id,
    )


def v1_enqueue_failed() -> EnqueueResult:
    return EnqueueResult(
        accepted=False,
        task_id=None,
        reason="enqueue_failed",
        retry_after=30,
    )


def v1_enqueue_no_backend() -> EnqueueResult:
    return EnqueueResult(accepted=False, task_id=None, reason="no_backend")
