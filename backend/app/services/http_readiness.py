"""HTTP readiness probe caching, timeout budgets and response assembly."""

import asyncio
import logging
import os

from fastapi.responses import JSONResponse

from app.core.config import settings
from app.core.database import async_session
from app.core.event_loop_health import event_loop_health
from app.core.log_context import log_event
from app.core.readiness_cache import CachedProbe
from app.core.readiness_response import ReadinessSnapshot, build_readiness_response
from app.services.ocr_readiness import OcrReadinessState, check_ocr_config
from app.services.readiness_dependency_probes import (
    check_alembic_head,
    check_database,
    check_queue,
    check_redis,
    check_staging,
    check_staging_space,
    get_db_pool_metrics,
)
from app.services.role_readiness import check_role_dependencies

READINESS_TIMEOUT_SEC = 4.0
READINESS_CRITICAL_TIMEOUT_SEC = 3.0
alembic_probe_cache = CachedProbe()
staging_probe_cache = CachedProbe()
staging_space_probe_cache = CachedProbe(
    timeout=0.25, fallback={"status": "unavailable"}
)
queue_probe_cache = CachedProbe(timeout=0.25, fallback="unavailable")
readiness_logger = logging.getLogger("app.readiness")
_readiness_signature = None


def open_probe_caches() -> None:
    """Re-enable diagnostic probe caches when the server starts serving."""
    staging_space_probe_cache.open()
    queue_probe_cache.open()


async def close_probe_caches() -> None:
    """Stop accepting diagnostic refreshes during shutdown."""
    await asyncio.gather(staging_space_probe_cache.close(), queue_probe_cache.close())


def _log_readiness_transition(status_code: int, content: dict) -> None:
    global _readiness_signature
    signature = (status_code, content["degraded"])
    if signature == _readiness_signature:
        return
    _readiness_signature = signature
    level = "info"
    if status_code >= 500:
        level = "error"
    elif content["degraded"]:
        level = "warning"
    log_event(
        readiness_logger,
        "health.readiness.changed",
        level=level,
        status_code=status_code,
        degraded=content["degraded"],
    )


def _worker_is_draining() -> bool:
    try:
        from app.services.task_queue_worker import is_draining_v2

        return is_draining_v2()
    except Exception:
        return False


async def ready_health_response(
    production_mode: bool, ocr_readiness_state: OcrReadinessState
) -> JSONResponse:
    """Return a bounded readiness response for API traffic admission."""
    try:
        async with asyncio.timeout(READINESS_TIMEOUT_SEC):
            return await _ready_health_response(production_mode, ocr_readiness_state)
    except TimeoutError:
        content = {"status": "unavailable", "degraded": True}
        _log_readiness_transition(503, content)
        return JSONResponse(status_code=503, content=content)


async def _collect_critical_probes(
    production_mode: bool, ocr_readiness_state: OcrReadinessState
) -> tuple[bool, bool, bool, bool, bool, str | None]:
    async with asyncio.timeout(READINESS_CRITICAL_TIMEOUT_SEC):
        db_ok = await check_database(async_session)
        redis_ok = await check_redis(
            redis_url=settings.REDIS_URL, production_mode=production_mode
        )
        alembic_ok = await alembic_probe_cache.get(
            check_alembic_head,
            async_session,
            script_location=os.path.join(os.path.dirname(__file__), "../../alembic"),
        )
        staging_ok = await staging_probe_cache.get(check_staging)
        role_ok = await check_role_dependencies(settings)
        ocr_status = await check_ocr_config(
            settings, ocr_readiness_state, probe_remote=False
        )
    return db_ok, redis_ok, alembic_ok, staging_ok, role_ok, ocr_status


async def _ready_health_response(
    production_mode: bool, ocr_readiness_state: OcrReadinessState
) -> JSONResponse:
    """Readiness probe — checks all critical dependencies are healthy.

    Returns 503 (via JSONResponse status_code) when any critical dependency is
    unavailable. Non-critical issues are reported as "degraded" without failing
    the probe.

    Critical (→ 503): database, Redis, Alembic head, staging storage, role
    dependencies, invalid cloud OCR configuration and worker draining. Other
    OCR configuration issues and queue status only degrade the response.
    Remote OCR connectivity is deliberately excluded from traffic admission.
    """
    (
        db_ok,
        redis_ok,
        alembic_ok,
        staging_ok,
        role_ok,
        ocr_status,
    ) = await _collect_critical_probes(production_mode, ocr_readiness_state)
    staging_space, queue_status = await asyncio.gather(
        staging_space_probe_cache.get(check_staging_space),
        queue_probe_cache.get(
            check_queue, redis_url=settings.REDIS_URL, production_mode=production_mode
        ),
    )
    snapshot = ReadinessSnapshot(
        database_ok=db_ok,
        redis_ok=redis_ok,
        alembic_ok=alembic_ok,
        staging_ok=staging_ok,
        staging_space=staging_space,
        role_ok=role_ok,
        ocr_status=ocr_status,
        queue_status=queue_status,
        draining=_worker_is_draining(),
        db_pool=get_db_pool_metrics(),
        event_loop_lag_ms=event_loop_health.lag_ms,
    )
    status_code, response_content = build_readiness_response(
        snapshot,
        redis_configured=bool(settings.REDIS_URL),
        production_mode=production_mode,
    )
    _log_readiness_transition(status_code, response_content)
    return JSONResponse(status_code=status_code, content=response_content)
