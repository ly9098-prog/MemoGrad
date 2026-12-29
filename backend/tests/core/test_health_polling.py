"""Regressions for bounded, local health polling and standalone liveness."""

import asyncio
import json
import logging
import subprocess
import sys
from pathlib import Path
from unittest.mock import AsyncMock

import pytest

from tests.core.standalone_role_ports import role_runtime as role_runtime


@pytest.fixture
def readiness_dependencies(monkeypatch):
    from app import main
    from app.services import http_readiness

    for name in (
        "check_database",
        "check_redis",
        "check_alembic_head",
        "check_staging",
        "check_role_dependencies",
    ):
        monkeypatch.setattr(http_readiness, name, AsyncMock(return_value=True))
    monkeypatch.setattr(
        http_readiness, "check_staging_space", AsyncMock(return_value={})
    )
    monkeypatch.setattr(http_readiness, "check_queue", AsyncMock(return_value="ok"))
    monkeypatch.setattr(
        http_readiness, "check_ocr_config", AsyncMock(return_value="ok")
    )
    monkeypatch.setattr(main, "_production_mode", True)
    monkeypatch.setattr(http_readiness, "READINESS_TIMEOUT_SEC", 0.2)
    monkeypatch.setattr(
        http_readiness, "READINESS_CRITICAL_TIMEOUT_SEC", 0.1, raising=False
    )
    monkeypatch.setattr(http_readiness, "_readiness_signature", None, raising=False)
    for cache in (
        http_readiness.staging_space_probe_cache,
        http_readiness.queue_probe_cache,
    ):
        monkeypatch.setattr(cache, "timeout", 0.02, raising=False)
    return main


@pytest.mark.asyncio
@pytest.mark.parametrize("probe_name", ["check_queue", "check_staging_space"])
@pytest.mark.parametrize("failure", ["timeout", "exception"])
async def test_optional_probe_failure_keeps_api_ready(
    readiness_dependencies, monkeypatch, probe_name, failure
):
    from app.services import http_readiness

    main = readiness_dependencies
    cancelled = asyncio.Event()

    async def unavailable(*args, **kwargs):
        if failure == "exception":
            raise OSError("diagnostic unavailable")
        try:
            await asyncio.Event().wait()
        finally:
            cancelled.set()

    probe = AsyncMock(side_effect=unavailable)
    monkeypatch.setattr(http_readiness, probe_name, probe)
    for _ in range(2):
        response = await asyncio.wait_for(main.ready_health(), 0.5)
        assert response.status_code == 200
        assert json.loads(response.body) == {"status": "ok", "degraded": True}
    assert probe.await_count == 1
    assert cancelled.is_set() is (failure == "timeout")


@pytest.mark.asyncio
@pytest.mark.parametrize("probe_name", ["check_queue", "check_staging_space"])
async def test_slow_diagnostic_cancellation_does_not_block_readiness(
    readiness_dependencies, monkeypatch, probe_name
):
    from app.services import http_readiness

    main = readiness_dependencies
    cleanup_started = asyncio.Event()
    cleanup_finished = asyncio.Event()
    release_cleanup = asyncio.Event()

    async def blocked(*args, **kwargs):
        try:
            await asyncio.Event().wait()
        finally:
            cleanup_started.set()
            try:
                await release_cleanup.wait()
            finally:
                cleanup_finished.set()

    probe = AsyncMock(side_effect=blocked)
    monkeypatch.setattr(http_readiness, probe_name, probe)
    cache = (
        http_readiness.queue_probe_cache
        if probe_name == "check_queue"
        else http_readiness.staging_space_probe_cache
    )
    monkeypatch.setattr(cache, "failure_ttl", 0)
    try:
        responses = await asyncio.wait_for(
            asyncio.gather(main.ready_health(), main.ready_health()), 0.5
        )
        await asyncio.wait_for(cleanup_started.wait(), 0.1)
        for response in (*responses, await main.ready_health()):
            assert response.status_code == 200
            assert json.loads(response.body)["degraded"] is True
        assert not cleanup_finished.is_set()
        assert probe.await_count == 1
    finally:
        release_cleanup.set()
        await asyncio.wait_for(cleanup_finished.wait(), 0.5)
        await asyncio.sleep(0)


@pytest.mark.asyncio
async def test_diagnostic_shutdown_is_bounded_and_stops_new_refreshes():
    from app.core.readiness_cache import CachedProbe

    cache = CachedProbe(timeout=0.02, fallback="unavailable")
    cleanup_started = asyncio.Event()
    cleanup_finished = asyncio.Event()
    release_cleanup = asyncio.Event()

    async def blocked():
        try:
            await asyncio.Event().wait()
        finally:
            cleanup_started.set()
            try:
                await release_cleanup.wait()
            finally:
                cleanup_finished.set()

    try:
        assert await cache.get(blocked) == "unavailable"
        await asyncio.wait_for(cleanup_started.wait(), 0.1)
        await asyncio.wait_for(cache.close(), 0.1)
        assert not cleanup_finished.is_set()
        probe = AsyncMock(return_value="ok")
        assert await cache.get(probe) == "unavailable"
        probe.assert_not_awaited()
    finally:
        release_cleanup.set()
        await asyncio.wait_for(cleanup_finished.wait(), 0.5)
        await asyncio.sleep(0)
    cache.open()
    assert await cache.get(probe) == "ok"


@pytest.mark.asyncio
async def test_capacity_io_error_degrades_readiness(
    readiness_dependencies, monkeypatch
):
    from app.services import http_readiness, readiness_dependency_probes

    main = readiness_dependencies
    monkeypatch.setattr(
        http_readiness,
        "check_staging_space",
        readiness_dependency_probes.check_staging_space,
    )

    def failed_stat(path):
        raise OSError("filesystem unavailable")

    monkeypatch.setattr(readiness_dependency_probes.os, "statvfs", failed_stat)
    response = await main.ready_health()
    assert response.status_code == 200
    assert json.loads(response.body)["degraded"] is True


@pytest.mark.asyncio
async def test_readiness_state_changes_are_logged_once(
    readiness_dependencies, monkeypatch, caplog
):
    from app.services import http_readiness

    main = readiness_dependencies
    for cache in (
        http_readiness.staging_space_probe_cache,
        http_readiness.queue_probe_cache,
    ):
        monkeypatch.setattr(cache, "ttl", 0)
        monkeypatch.setattr(cache, "failure_ttl", 0)
    with caplog.at_level(logging.INFO, logger="app.readiness"):
        for database_ok, queue_status in (
            (True, "ok"),
            (True, "unavailable"),
            (True, "unavailable"),
            (False, "ok"),
            (False, "ok"),
            (True, "ok"),
        ):
            http_readiness.check_database.return_value = database_ok
            http_readiness.check_queue.return_value = queue_status
            await main.ready_health()
    records = [
        record
        for record in caplog.records
        if getattr(record, "event", None) == "health.readiness.changed"
    ]
    assert [(record.status_code, record.degraded) for record in records] == [
        (200, False),
        (200, True),
        (503, False),
        (200, False),
    ]


@pytest.mark.asyncio
@pytest.mark.parametrize("failures", [1, 3])
async def test_role_heartbeat_recovers_after_write_errors(
    tmp_path, monkeypatch, caplog, failures
):
    from types import SimpleNamespace

    from app.core import role_health

    marker = tmp_path / "health.json"
    monkeypatch.setenv("ROLE_HEALTH_FILE", str(marker))
    monkeypatch.setattr(role_health, "HEARTBEAT_INTERVAL_SEC", 0.005, raising=False)
    original = role_health.write_role_health
    recovered = asyncio.Event()
    attempts = 0

    def write(*args):
        nonlocal attempts
        attempts += 1
        if attempts <= failures:
            raise OSError("temporary write failure")
        original(*args)
        recovered.set()

    monkeypatch.setattr(role_health, "write_role_health", write)
    with caplog.at_level(logging.INFO, logger="app.role_health"):
        async with role_health.monitor_role_health(
            "worker", SimpleNamespace(healthy=True)
        ):
            await asyncio.wait_for(recovered.wait(), 0.5)
            assert role_health.check_role_health("worker")
    assert not marker.exists()
    assert (
        len(
            [
                record
                for record in caplog.records
                if record.name == "app.role_health"
                and record.levelno == logging.WARNING
            ]
        )
        == 1
    )
    assert (
        len(
            [
                record
                for record in caplog.records
                if record.name == "app.role_health" and record.levelno == logging.INFO
            ]
        )
        == 1
    )


@pytest.mark.asyncio
async def test_readiness_does_not_probe_remote_ocr(monkeypatch):
    from app import main
    from app.services import http_readiness, ocr_readiness

    for name in (
        "check_database",
        "check_redis",
        "check_alembic_head",
        "check_staging",
        "check_role_dependencies",
    ):
        monkeypatch.setattr(http_readiness, name, AsyncMock(return_value=True))
    monkeypatch.setattr(
        http_readiness, "check_staging_space", AsyncMock(return_value={})
    )
    monkeypatch.setattr(http_readiness, "check_queue", AsyncMock(return_value="ok"))
    monkeypatch.setattr(main.settings, "OCR_ENABLED", True)
    monkeypatch.setattr(main.settings, "OCR_EXECUTION_BACKEND", "paddlex_http")
    monkeypatch.setattr(main.settings, "OCR_USE_GPU", False)
    monkeypatch.setattr(main.settings, "OCR_REMOTE_TOKEN", "test-token")
    remote = AsyncMock(side_effect=AssertionError("external OCR request"))
    monkeypatch.setattr(ocr_readiness, "check_ocr_remote_connectivity", remote)
    for _ in range(3):
        response = await main.ready_health()
        assert response.status_code == 200
    remote.assert_not_awaited()
    assert http_readiness.check_database.await_count == 3
    assert http_readiness.check_redis.await_count == 3
    assert http_readiness.check_alembic_head.await_count == 1
    assert http_readiness.check_staging.await_count == 1
    assert http_readiness.check_staging_space.await_count == 1
    assert http_readiness.check_queue.await_count == 1


@pytest.mark.asyncio
async def test_readiness_has_a_total_deadline(monkeypatch):
    from app import main
    from app.services import http_readiness

    cancelled = asyncio.Event()

    async def blocked(*args):
        try:
            await asyncio.Event().wait()
        finally:
            cancelled.set()

    monkeypatch.setattr(http_readiness, "READINESS_TIMEOUT_SEC", 0.02)
    monkeypatch.setattr(http_readiness, "check_database", blocked)
    response = await asyncio.wait_for(main.ready_health(), 0.5)
    assert response.status_code == 503
    assert json.loads(response.body)["status"] == "unavailable"
    assert cancelled.is_set()


@pytest.mark.asyncio
async def test_cached_probe_coalesces_refresh_and_retries_failures(monkeypatch):
    from app.core import readiness_cache

    clock = [0.0]
    monkeypatch.setattr(readiness_cache.time, "monotonic", lambda: clock[0])
    cache = readiness_cache.CachedProbe(ttl=60, failure_ttl=5)
    probe = AsyncMock(side_effect=[True, False, True])
    assert await asyncio.gather(*(cache.get(probe) for _ in range(10))) == [True] * 10
    assert probe.await_count == 1
    clock[0] = 60.0
    assert await cache.get(probe) is False
    clock[0] = 64.0
    assert await cache.get(probe) is False
    clock[0] = 65.0
    assert await cache.get(probe) is True
    assert probe.await_count == 3


@pytest.mark.asyncio
@pytest.mark.parametrize("optional", [False, True])
async def test_cache_cancellation_does_not_poison_refresh(optional):
    from app.core.readiness_cache import CachedProbe

    cache = (
        CachedProbe(timeout=60, fallback="unavailable") if optional else CachedProbe()
    )
    started = asyncio.Event()

    async def probe():
        started.set()
        await asyncio.Event().wait()

    task = asyncio.create_task(cache.get(probe))
    await started.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert await cache.get(AsyncMock(return_value="ok")) == "ok"


@pytest.mark.asyncio
async def test_critical_timeout_preserves_budget_and_logs_transition(
    readiness_dependencies, monkeypatch, caplog
):
    from app.services import http_readiness

    main = readiness_dependencies
    monkeypatch.setattr(http_readiness, "READINESS_CRITICAL_TIMEOUT_SEC", 0.01)
    cancelled = asyncio.Event()

    async def blocked(*args):
        try:
            await asyncio.Event().wait()
        finally:
            cancelled.set()

    monkeypatch.setattr(http_readiness, "check_database", blocked)
    with caplog.at_level(logging.INFO, logger="app.readiness"):
        response = await asyncio.wait_for(main.ready_health(), 0.1)
    assert response.status_code == 503
    assert cancelled.is_set()
    http_readiness.check_queue.assert_not_awaited()
    records = [
        record
        for record in caplog.records
        if getattr(record, "event", None) == "health.readiness.changed"
    ]
    assert len(records) == 1
    assert records[0].status_code == 503


@pytest.mark.asyncio
async def test_probe_cache_invalidates_when_configuration_changes():
    from app.core.readiness_cache import CachedProbe

    cache = CachedProbe(ttl=60, failure_ttl=5)
    probe = AsyncMock(side_effect=["ok", "unavailable"])
    assert await cache.get(probe, redis_url="first") == "ok"
    assert await cache.get(probe, redis_url="second") == "unavailable"
    assert probe.await_count == 2


@pytest.mark.parametrize(
    "status,duration,expected",
    [
        (200, 1, False),
        (200, 1000, True),
        (503, 1, True),
        (401, 1, True),
    ],
)
def test_health_log_filter_retains_failures_and_slow_requests(
    status, duration, expected
):
    from app.core.logging_config import HealthProbeAccessFilter

    record = logging.LogRecord("app.access", logging.INFO, "", 0, "finish", (), None)
    record.event = "http.request.finish"
    record.method = "GET"
    record.path = "/health/ready"
    record.status_code = status
    record.duration_ms = duration
    assert HealthProbeAccessFilter().filter(record) is expected


@pytest.mark.parametrize(
    "path,status,expected",
    [
        ("/health/live", 200, False),
        ("/health/ready", 503, True),
        ("/api/v1/questions", 200, True),
        ("/health/live/unknown", 200, True),
    ],
)
def test_uvicorn_probe_log_filter_only_suppresses_successful_probe_paths(
    path, status, expected
):
    from app.core.logging_config import HealthProbeAccessFilter

    record = logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        "",
        0,
        "%s %s %s %s %s",
        ("127.0.0.1", "GET", path, "1.1", status),
        None,
    )
    assert HealthProbeAccessFilter().filter(record) is expected


def test_health_log_filter_keeps_first_recovery_and_debug_records(caplog):
    from app.core.logging_config import HealthProbeAccessFilter

    probe_filter = HealthProbeAccessFilter()
    record = logging.LogRecord("app.access", logging.INFO, "", 0, "finish", (), None)
    record.event = "http.request.finish"
    record.method = "GET"
    record.path = "/health/ready"
    record.duration_ms = 1
    for status, expected in ((503, True), (200, True), (200, False)):
        record.status_code = status
        assert probe_filter.filter(record) is expected
    with caplog.at_level(logging.DEBUG, logger="app.access"):
        assert probe_filter.filter(record)
    record.levelno = logging.WARNING
    assert probe_filter.filter(record)


@pytest.mark.asyncio
async def test_failed_heartbeat_still_removes_marker(tmp_path, monkeypatch):
    from types import SimpleNamespace

    from app.core import role_health

    marker = tmp_path / "health.json"
    monkeypatch.setenv("ROLE_HEALTH_FILE", str(marker))

    async def failed(*args):
        raise OSError("marker write failed")

    monkeypatch.setattr(role_health, "_heartbeat", failed)
    with pytest.raises(OSError, match="marker write failed"):
        async with role_health.monitor_role_health(
            "worker", SimpleNamespace(healthy=True)
        ):
            await asyncio.sleep(0)
    assert not marker.exists()


@pytest.mark.asyncio
@pytest.mark.parametrize("role", ["worker", "scheduler"])
async def test_real_role_lifecycle_exposes_local_cli_probe(
    role_runtime, tmp_path, monkeypatch, role
):
    from app.core import bootstrap, role_health

    marker = tmp_path / "health.json"
    monkeypatch.setenv("ROLE_HEALTH_FILE", str(marker))
    marker_written = asyncio.Event()
    original_write = role_health.write_role_health

    def write(*args):
        original_write(*args)
        marker_written.set()

    monkeypatch.setattr(role_health, "write_role_health", write)
    role_runtime.auto_stop = False
    monkeypatch.setattr(
        sys.modules["app.services.system_task_service"],
        "run_registered_periodic_task",
        lambda *args: role_runtime.loop("notifications"),
        raising=False,
    )
    runner = asyncio.create_task(bootstrap._run_role_async(role))
    try:
        await asyncio.wait_for(role_runtime.signal_ready.wait(), timeout=5)
        await asyncio.wait_for(marker_written.wait(), timeout=5)
        assert role_health.check_role_health(role)
        process = await asyncio.to_thread(
            subprocess.run,
            [sys.executable, "-m", "app.core.role_health", "--check", role],
            capture_output=True,
            timeout=5,
            cwd=Path(__file__).resolve().parents[2],
        )
        assert process.returncode == 0, process.stderr.decode()
        assert not role_runtime.network
        role_runtime.stop_event.set()
        await asyncio.wait_for(runner, timeout=5)
        assert not marker.exists()
        assert not role_health.check_role_health(role)
    finally:
        runner.cancel()
        await asyncio.gather(runner, return_exceptions=True)


@pytest.mark.asyncio
async def test_role_heartbeat_is_owned_by_runtime_and_checks_critical_tasks(
    tmp_path, monkeypatch
):
    from app.core import role_health
    from app.core.runtime_task_registry import TaskRegistry

    marker = tmp_path / "health.json"
    monkeypatch.setenv("ROLE_HEALTH_FILE", str(marker))
    registry = TaskRegistry()
    critical = registry.create(asyncio.Event().wait(), "pipeline-dispatcher-v2")
    registry.create(asyncio.Event().wait(), "task-reaper-v2")
    try:
        async with role_health.monitor_role_health("worker", registry):
            assert role_health.check_role_health("worker")
            critical.cancel()
            await asyncio.sleep(0)
            assert not registry.healthy
        assert not marker.exists()
        assert not role_health.check_role_health("worker")
    finally:
        await registry.wait_all(timeout=1)


@pytest.mark.parametrize(
    "change",
    ["stale", "future", "role", "pid", "start", "unhealthy", "malformed", "protocol"],
)
def test_role_probe_rejects_stale_or_foreign_process_state(
    tmp_path, monkeypatch, change
):
    from app.core import role_health

    marker = tmp_path / "health.json"
    monkeypatch.setenv("ROLE_HEALTH_FILE", str(marker))
    role_health.write_role_health(marker, "scheduler", True)
    assert role_health.check_role_health("scheduler")
    data = json.loads(marker.read_text())
    if change == "stale":
        data["updated_at"] -= 100
    elif change == "future":
        data["updated_at"] += 100
    elif change == "role":
        data["role"] = "worker"
    elif change == "pid":
        data["pid"] = 99999999
    elif change == "start":
        data["started_at"] = "other-process"
    elif change == "unhealthy":
        data["healthy"] = False
    elif change == "protocol":
        data["protocol"] = 0
    marker.write_text("{" if change == "malformed" else json.dumps(data))
    assert not role_health.check_role_health("scheduler")
