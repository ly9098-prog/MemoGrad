"""Cross-worker single-flight claim for error-diagnosis AI enrichment."""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ai_runtime_guard import AIResourceRejectedError
from app.core.cache import CacheUnavailableError, cache
from app.models.error_diagnosis import WrongQuestionErrorDiagnosis

_CLAIM_TTL_SEC = 45
_CLAIM_RENEW_INTERVAL_SEC = 10.0
_CLAIM_POLL_INTERVAL_SEC = 0.2
_CLAIM_WAIT_SEC = 55.0


@dataclass(slots=True)
class DiagnosisAiLease:
    key: str
    owner: str
    lost: bool = False


def diagnosis_claim_key(
    user_id: int, diagnosis_id: int, classification_version: int
) -> str:
    return (
        f"ai:error_diagnosis:{user_id}:{diagnosis_id}"
        f":v{classification_version}"
    )


def ai_state_result(status: str, primary: str | None) -> dict:
    result = {
        "processed": False,
        "duplicate": True,
        "suggested": status == "suggested",
        "reason": status,
    }
    if status == "suggested" and primary:
        result["primary_type"] = primary
    return result


async def load_ai_state(
    db: AsyncSession, user_id: int, diagnosis_id: int
) -> tuple[int, str, str | None] | None:
    result = await db.execute(
        select(
            WrongQuestionErrorDiagnosis.classification_version,
            WrongQuestionErrorDiagnosis.ai_status,
            WrongQuestionErrorDiagnosis.ai_primary_type,
        ).where(
            WrongQuestionErrorDiagnosis.id == diagnosis_id,
            WrongQuestionErrorDiagnosis.user_id == user_id,
        )
    )
    row = result.one_or_none()
    if row is None:
        await db.rollback()
        return None
    state = (int(row[0] or 1), str(row[1] or "not_requested"), row[2])
    await db.rollback()
    return state


def _state_after_claim(
    state: tuple[int, str, str | None] | None, target_version: int
) -> dict | None:
    if state is None:
        return {"processed": False, "missing": True}
    version, status, primary = state
    if version != target_version:
        return {"processed": False, "stale": True}
    if status in {"suggested", "failed"}:
        return ai_state_result(status, primary)
    return None


async def _try_acquire(lease: DiagnosisAiLease) -> bool:
    try:
        return await cache.acquire_lock_strict(
            lease.key, lease.owner, ttl=_CLAIM_TTL_SEC
        )
    except CacheUnavailableError as exc:
        raise AIResourceRejectedError(
            "ai_claim_unavailable", retry_after_sec=5
        ) from exc


async def acquire_diagnosis_ai_claim(
    db: AsyncSession,
    user_id: int,
    diagnosis_id: int,
    target_version: int,
) -> tuple[DiagnosisAiLease | None, dict | None]:
    lease = DiagnosisAiLease(
        diagnosis_claim_key(user_id, diagnosis_id, target_version),
        uuid4().hex,
    )
    deadline = time.monotonic() + _CLAIM_WAIT_SEC
    while True:
        state = await load_ai_state(db, user_id, diagnosis_id)
        result = _state_after_claim(state, target_version)
        if result is not None:
            return None, result
        if await _try_acquire(lease):
            state = await load_ai_state(db, user_id, diagnosis_id)
            result = _state_after_claim(state, target_version)
            if result is None:
                return lease, None
            await release_diagnosis_ai_claim(lease)
            return None, result
        if time.monotonic() >= deadline:
            raise AIResourceRejectedError(
                "ai_claim_busy", retry_after_sec=2
            )
        await asyncio.sleep(_CLAIM_POLL_INTERVAL_SEC)


async def renew_diagnosis_ai_claim(lease: DiagnosisAiLease) -> bool:
    if lease.lost:
        return False
    try:
        renewed = await cache.renew_lock_strict(
            lease.key, lease.owner, ttl=_CLAIM_TTL_SEC
        )
    except CacheUnavailableError:
        renewed = False
    if not renewed:
        lease.lost = True
    return renewed


async def renew_diagnosis_ai_claim_loop(lease: DiagnosisAiLease) -> None:
    try:
        while not lease.lost:
            await asyncio.sleep(_CLAIM_RENEW_INTERVAL_SEC)
            if not await renew_diagnosis_ai_claim(lease):
                return
    except asyncio.CancelledError:
        raise


async def release_diagnosis_ai_claim(lease: DiagnosisAiLease) -> None:
    try:
        await cache.release_lock(lease.key, lease.owner)
    except Exception:
        pass
