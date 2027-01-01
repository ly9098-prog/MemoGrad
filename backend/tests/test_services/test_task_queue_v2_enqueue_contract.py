"""Compatibility baseline for v2 enqueue request preparation."""

from __future__ import annotations

import json

import pytest

from app.services.task_queue_v2_enqueue_contract import (
    build_v1_enqueue_task,
    build_v2_enqueue_plan,
    v1_enqueue_failed,
    v1_enqueue_no_backend,
    v2_enqueue_duplicate,
    v2_enqueue_internal_error,
    v2_enqueue_queue_full,
    v2_enqueue_unavailable,
)


def correlation(payload):
    return payload.get("trace_id", ""), payload.get("request_id", "")


def test_plan_generates_task_id_and_serializes_task_payload():
    plan = build_v2_enqueue_plan(
        "import_pipeline",
        {"trace_id": "trace", "request_id": "request"},
        task_id=None,
        max_retries=3,
        schema_version=None,
        minimum_worker_version=None,
        correlation=correlation,
    )
    data = json.loads(plan.task_json)

    assert plan.idempotent is False
    assert plan.task.task_id.startswith("task_")
    assert data["task_type"] == "import_pipeline"
    assert data["schema_version"] == 2
    assert data["minimum_worker_version"] == 1
    assert data["trace_id"] == "trace"
    assert data["request_id"] == "request"


def test_explicit_task_id_selects_idempotent_enqueue_and_preserves_versions():
    plan = build_v2_enqueue_plan(
        "import_pipeline",
        {},
        task_id="task-1",
        max_retries=1,
        schema_version=1,
        minimum_worker_version=4,
        correlation=correlation,
    )

    assert plan.idempotent is True
    assert plan.task.task_id == "task-1"
    assert plan.task.max_retries == 1
    assert plan.task.schema_version == 1
    assert plan.task.minimum_worker_version == 4


def test_unknown_task_type_is_rejected_before_redis_access():
    """A type no worker consumes would strand a ready key and a task hash."""
    with pytest.raises(ValueError, match="unknown task_type"):
        build_v2_enqueue_plan(
            "import_pipelin",
            {},
            task_id="task-1",
            max_retries=1,
            schema_version=None,
            minimum_worker_version=None,
            correlation=correlation,
        )


def test_synthetic_namespace_stays_rejected_by_default():
    """Integration suites register their own names; production must not.

    ``tests/integration`` drives the real queue with namespaces such as
    ``owned_recovery`` and extends the whitelist inside its own process. Nothing
    in the application does that, so the strict answer is kept here.
    """
    with pytest.raises(ValueError, match="unknown task_type 'owned_recovery'"):
        build_v2_enqueue_plan(
            "owned_recovery",
            {},
            task_id="task-1",
            max_retries=0,
            schema_version=None,
            minimum_worker_version=None,
            correlation=correlation,
        )


def test_a_test_registered_namespace_is_admissible(monkeypatch):
    """The call-time lookup is the test hook, and only the patch is widened."""
    from app.services import worker_task_types

    monkeypatch.setattr(
        worker_task_types,
        "ENQUEUE_TASK_TYPES",
        worker_task_types.ENQUEUE_TASK_TYPES | {"owned_recovery"},
    )

    plan = build_v2_enqueue_plan(
        "owned_recovery",
        {},
        task_id="task-1",
        max_retries=0,
        schema_version=None,
        minimum_worker_version=None,
        correlation=correlation,
    )
    assert plan.task.task_type == "owned_recovery"
    with pytest.raises(ValueError, match="unknown task_type"):
        build_v2_enqueue_plan(
            "owned_recover",
            {},
            task_id="task-2",
            max_retries=0,
            schema_version=None,
            minimum_worker_version=None,
            correlation=correlation,
        )


def test_every_consumed_task_type_is_admissible():
    from app.services.worker_task_types import (
        DISPATCHER_TASK_TYPES,
        ENQUEUE_TASK_TYPES,
        REAPER_TASK_TYPES,
    )

    assert set(DISPATCHER_TASK_TYPES) <= ENQUEUE_TASK_TYPES
    assert "prewarm_analysis" in ENQUEUE_TASK_TYPES
    assert ENQUEUE_TASK_TYPES == frozenset(REAPER_TASK_TYPES)
    assert "ocr_pipeline" not in ENQUEUE_TASK_TYPES
    # answer_projection carries its own payload contract; every other type only
    # needs to clear the task-type whitelist.
    payloads = {"answer_projection": {"practice_record_id": 1}}
    for task_type in sorted(ENQUEUE_TASK_TYPES):
        plan = build_v2_enqueue_plan(
            task_type,
            payloads.get(task_type, {}),
            task_id=None,
            max_retries=0,
            schema_version=None,
            minimum_worker_version=None,
            correlation=correlation,
        )
        assert plan.task.task_type == task_type


def test_smoke_test_namespace_stays_admissible():
    plan = build_v2_enqueue_plan(
        "smoke_test_ns1",
        {},
        task_id=None,
        max_retries=0,
        schema_version=None,
        minimum_worker_version=None,
        correlation=correlation,
    )
    assert plan.task.task_type == "smoke_test_ns1"


def test_idempotent_flag_requires_a_caller_supplied_task_id():
    generated = build_v2_enqueue_plan(
        "import_pipeline",
        {},
        task_id=None,
        max_retries=0,
        schema_version=None,
        minimum_worker_version=None,
        correlation=correlation,
        idempotent=True,
    )
    assert generated.idempotent is False

    suppressed = build_v2_enqueue_plan(
        "import_pipeline",
        {},
        task_id="task-1",
        max_retries=0,
        schema_version=None,
        minimum_worker_version=None,
        correlation=correlation,
        idempotent=False,
    )
    assert suppressed.idempotent is False
    assert suppressed.task.task_id == "task-1"

    deduplicated = build_v2_enqueue_plan(
        "import_pipeline",
        {},
        task_id="task-1",
        max_retries=0,
        schema_version=None,
        minimum_worker_version=None,
        correlation=correlation,
        idempotent=True,
    )
    assert deduplicated.idempotent is True


def test_invalid_versions_are_rejected_before_redis_access():
    with pytest.raises(ValueError, match="schema_version must be positive"):
        build_v2_enqueue_plan(
            "import_pipeline",
            {},
            task_id=None,
            max_retries=1,
            schema_version=0,
            minimum_worker_version=None,
            correlation=correlation,
        )
    with pytest.raises(ValueError, match="minimum_worker_version must be positive"):
        build_v2_enqueue_plan(
            "import_pipeline",
            {},
            task_id=None,
            max_retries=1,
            schema_version=None,
            minimum_worker_version=0,
            correlation=correlation,
        )


def test_unavailable_result_preserves_historical_shape():
    result = v2_enqueue_unavailable()
    assert result.accepted is False
    assert result.task_id is None
    assert result.reason == "redis_unavailable"
    assert result.retry_after == 30


def test_lua_result_shapes_preserve_historical_contracts():
    duplicate = v2_enqueue_duplicate("task-1")
    assert duplicate.accepted is True
    assert duplicate.task_id == "task-1"
    assert duplicate.reason == "duplicate"

    queue_full = v2_enqueue_queue_full()
    assert queue_full.accepted is False
    assert queue_full.task_id is None
    assert queue_full.reason == "queue_full"
    assert queue_full.retry_after == 30

    internal_error = v2_enqueue_internal_error()
    assert internal_error.accepted is False
    assert internal_error.task_id is None
    assert internal_error.reason == "internal_error"
    assert internal_error.retry_after == 30


def test_v1_enqueue_task_and_terminal_results_preserve_historical_shape():
    task = build_v1_enqueue_task(
        "demo",
        {"trace_id": "trace", "request_id": "request"},
        task_id=None,
        max_retries=2,
        correlation=correlation,
    )
    assert task.task_id.startswith("task_")
    assert task.task_type == "demo"
    assert task.max_retries == 2
    assert task.schema_version == 2
    assert task.trace_id == "trace"
    assert task.request_id == "request"

    failed = v1_enqueue_failed()
    assert failed.accepted is False
    assert failed.task_id is None
    assert failed.reason == "enqueue_failed"
    assert failed.retry_after == 30

    no_backend = v1_enqueue_no_backend()
    assert no_backend.accepted is False
    assert no_backend.task_id is None
    assert no_backend.reason == "no_backend"
