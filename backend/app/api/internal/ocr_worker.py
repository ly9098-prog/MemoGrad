"""Internal Worker API router — for local GPU OCR worker machine-to-machine auth.

Worker authentication:
- Uses `Worker-API-Key` header validated against database-stored hashed credentials.
- Fallback to `settings.INTERNAL_API_KEY` when DB credentials not yet set up.
- Keys are never stored in plaintext — only SHA-256 hashes.
- Supports per-worker key rotation and active/disabled state.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import re
import secrets
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import cache
from app.core.config import settings
from app.core.database import get_db
from app.schemas.ocr_job import (
    OCRClaimResponse,
    OCRCompleteRequest,
    OCRFailRequest,
    OCRHeartbeatRequest,
    OCRJobListResponse,
    OCRJobResponse,
    OCRStartRequest,
)
from app.services import ocr_artifact_service as artifacts
from app.services import ocr_job_service as svc
from app.services.worker_credential_service import (
    verify_credential,
)

logger = logging.getLogger("postgraduate-ai.internal.ocr-worker")

router = APIRouter(prefix="/api/internal/ocr-worker", tags=["ocr-worker"])
_WORKER_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,64}$")

# Fixed-window failure budget for the shared worker key. A legitimate worker
# polls about once per second and never increments a counter, so the gate only
# costs two reads per rejected request. Both an identity-scoped and an IP-scoped
# budget exist: rotating ``worker_id`` must not reset the limiter.
#
# The budgets only ever gate *failed* attempts (they are evaluated after the key
# has already been rejected). ``worker_id`` arrives unauthenticated in the
# ``Worker-API-Key`` prefix, so a counter checked before verification would let
# anyone spend the budget of a known worker id and lock that worker out; the
# correct key therefore always authenticates and is left to the IP dimension and
# the nginx ``internal_worker`` zone for online-guessing pressure.
_WORKER_AUTH_WINDOW_SEC = 300
_WORKER_AUTH_MAX_FAILURES = 10
_WORKER_AUTH_MAX_FAILURES_PER_IP = 50


# Neither counter name may contain the value it counts. A client address is
# personal data, and ``worker_id`` arrives unauthenticated in the
# ``Worker-API-Key`` prefix, i.e. it is credential-like input with a small,
# attacker-chosen space. The two dimensions therefore use different derivations:
#
# - the IP name uses a fast keyed digest (HMAC-SHA256). It is a stable opaque
#   name, nothing more, and the value is not guessable-and-verified material.
# - the identity name uses PBKDF2, the recommended derivation for
#   limited-input-space values: a fast hash of a short credential-like id is
#   reversible by enumeration, which is what
#   ``py/weak-sensitive-data-hashing`` reported for the earlier bare SHA-256.
#   It is computed only on a *rejected* attempt, after the IP gate has already
#   passed, so its cost is bounded by ``_WORKER_AUTH_MAX_FAILURES_PER_IP`` per
#   address per window and can never amplify a request flood; a successful
#   verification never pays it.
_IDENTITY_FINGERPRINT_ITERATIONS = 100_000


def _auth_fingerprint(kind: str, value: str) -> str:
    """Fast keyed digest used as an opaque counter key name."""
    return hmac.new(
        settings.APP_SECRET.encode("utf-8"),
        f"internal-worker-auth\0{kind}\0{value}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()[:32]


def _identity_fingerprint(worker_id: str) -> str:
    """Slow, keyed derivation of the credential-like worker id."""
    salt = b"internal-worker-auth-identity\0" + settings.APP_SECRET.encode("utf-8")
    return hashlib.pbkdf2_hmac(
        "sha256",
        worker_id.encode("utf-8"),
        salt,
        _IDENTITY_FINGERPRINT_ITERATIONS,
        dklen=16,
    ).hex()


def _worker_identity_fail_key(identity_fingerprint: str) -> str:
    """Failure counter for one (unauthenticated) worker id fingerprint."""
    return f"internal:worker-auth:fail:{identity_fingerprint}"


def _worker_ip_fail_key(client_ip: str) -> str:
    """Failure counter for one source address."""
    return f"internal:worker-auth:fail-ip:{_auth_fingerprint('ip', client_ip)}"


async def _worker_ip_blocked(client_ip: str) -> bool:
    """Hard gate on the caller's own address.

    Only the caller's own failures are metered, so this cannot lock out anyone
    else: a guesser spends its own budget and the real worker, on its own
    address, keeps authenticating. ``cache.get``/``cache.increment`` degrade to
    a process-local counter when Redis is unavailable, so an outage narrows the
    limiter to per-process accounting instead of failing open.
    """
    failures = int(await cache.get(_worker_ip_fail_key(client_ip)) or 0)
    return failures >= _WORKER_AUTH_MAX_FAILURES_PER_IP


async def _worker_identity_blocked(identity_fingerprint: str) -> bool:
    """Soft gate consulted only after a key has already been rejected.

    The counter is read after this attempt was recorded, so ``>`` keeps the same
    allowance as the IP budget: the whole window permits
    ``_WORKER_AUTH_MAX_FAILURES`` rejections and answers 429 from the next one.
    """
    failures = int(await cache.get(_worker_identity_fail_key(identity_fingerprint)) or 0)
    return failures > _WORKER_AUTH_MAX_FAILURES


async def _record_worker_auth_failure(
    identity_fingerprint: str, client_ip: str
) -> None:
    await cache.increment(
        _worker_identity_fail_key(identity_fingerprint), ttl=_WORKER_AUTH_WINDOW_SEC
    )
    await cache.increment(_worker_ip_fail_key(client_ip), ttl=_WORKER_AUTH_WINDOW_SEC)


# ── Auth dependency ───────────────────────────────────────


async def verify_worker_api_key(
    request: Request,
    worker_api_key: Annotated[str | None, Header(alias="Worker-API-Key")] = None,
    db: AsyncSession = Depends(get_db),
) -> str:
    """Verify the Worker-API-Key header.

    Database-backed verification (preferred) — checks hashed credentials.
    Optional legacy fallback is disabled by default and can use only the
    dedicated INTERNAL_API_KEY (never APP_SECRET).

    Returns worker_id on success, raises 401 on failure.
    """
    if not worker_api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Worker-API-Key header",
        )

    # Extract worker_id from "worker-id/token" format
    if "/" in worker_api_key:
        worker_id, token = worker_api_key.split("/", 1)
    else:
        worker_id = "unknown"
        token = worker_api_key
    if not _WORKER_ID_RE.fullmatch(worker_id) or not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Worker-API-Key",
        )

    client_ip = request.client.host if request.client else "unknown"
    # Only the source-address budget can gate before verification. The identity
    # budget is checked after a rejection below: ``worker_id`` is attacker
    # controlled, so gating on it here let anyone spend a known worker's budget
    # (the default id used to be ``local-ocr-01``) and lock the real worker out
    # for the whole window.
    if await _worker_ip_blocked(client_ip):
        logger.warning(
            "Worker key failure budget exhausted: dimension=ip fingerprint=%s",
            _auth_fingerprint("ip", client_ip),
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many invalid worker key attempts",
            headers={"Retry-After": str(_WORKER_AUTH_WINDOW_SEC)},
        )

    # 1. Try database-backed credential verification
    try:
        matched = await verify_credential(db, worker_id, token)
        if matched is not None:
            return worker_id
    except Exception as exc:
        logger.warning("DB credential verification unavailable: %s", exc)

    # 2. Explicitly enabled legacy fallback. Never reuse the application secret.
    expected = settings.INTERNAL_API_KEY
    if (
        settings.INTERNAL_API_FALLBACK_ENABLED
        and expected
        and secrets.compare_digest(token, expected)
    ):
        return worker_id

    # One derivation per rejected attempt, reused for the counter and the log.
    identity_fingerprint = _identity_fingerprint(worker_id)
    await _record_worker_auth_failure(identity_fingerprint, client_ip)
    # A correct key has already returned above, so this budget can only ever
    # stop repeated failures for the same id; it can never reject a valid worker.
    if await _worker_identity_blocked(identity_fingerprint):
        # Fingerprints only: the id is unauthenticated input and the address is
        # personal data, so the warning carries neither in clear text.
        logger.warning(
            "Worker key failure budget exhausted: dimension=identity "
            "identity_fingerprint=%s ip_fingerprint=%s",
            identity_fingerprint,
            _auth_fingerprint("ip", client_ip),
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many invalid worker key attempts",
            headers={"Retry-After": str(_WORKER_AUTH_WINDOW_SEC)},
        )
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid Worker-API-Key",
    )


WorkerAuth = Annotated[str, Depends(verify_worker_api_key)]


# ── Helper ────────────────────────────────────────────────


def _ok(data: object, status_code: int = 200):
    from fastapi.responses import JSONResponse

    return JSONResponse(content={"ok": True, "data": data}, status_code=status_code)


def _err(detail: str, status_code: int = 400):
    raise HTTPException(status_code=status_code, detail=detail)


# ── Endpoints ─────────────────────────────────────────────


@router.post("/artifacts/upload")
async def upload_artifact(
    request: Request,
    worker_id: WorkerAuth,
    db: AsyncSession = Depends(get_db),
):
    """Receive a result artifact streamed by the worker as hex-JSON."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > artifacts.max_body_bytes():
        _err("Artifact exceeds the size limit", 413)

    async def validate(header: dict) -> None:
        # Read-only check; rolling back releases the connection during the
        # stream and expires the job so the next check sees fresh state.
        try:
            job = await svc.get_job(db, header["job_id"])
            artifacts.authorize_upload(job, worker_id, header)
        finally:
            await db.rollback()

    try:
        stored = await artifacts.receive_artifact(request.stream(), validate=validate)
    except artifacts.ArtifactUploadError as exc:
        _err(exc.detail, exc.status_code)
    return _ok(stored)


@router.post("/jobs/claim")
async def claim_job(
    worker_id: WorkerAuth,
    db: AsyncSession = Depends(get_db),
):
    """Atomically claim the next available OCR job.

    Returns the job details and lease token, or 204 No Content if no job available.
    """
    result = await svc.claim_job(db, worker_id=worker_id)
    await db.commit()
    if result is None:
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    job, lease_token = result
    resp = OCRClaimResponse(
        job_id=job.id,
        lease_token=lease_token,
        lease_expires_at=job.lease_expires_at,
        input_artifact_key=job.input_artifact_key,
        input_mime_type=job.input_mime_type,
        input_size_bytes=job.input_size_bytes,
        input_page_count=job.input_page_count,
        required_document_ir_schema=job.required_document_ir_schema,
        pipeline_fingerprint=job.pipeline_fingerprint,
    )
    return _ok(resp.model_dump(mode="json"))


@router.post("/jobs/{job_id}/heartbeat")
async def heartbeat_job(
    job_id: str,
    body: OCRHeartbeatRequest,
    worker_id: WorkerAuth,
    db: AsyncSession = Depends(get_db),
):
    """Extend lease on a claimed job."""
    try:
        job = await svc.heartbeat(db, job_id, body.lease_token)
    except ValueError as e:
        _err(str(e), status_code=status.HTTP_409_CONFLICT)

    await db.commit()
    return _ok(OCRJobResponse.model_validate(job).model_dump(mode="json"))


@router.post("/jobs/{job_id}/start")
async def start_job(
    job_id: str,
    body: OCRStartRequest,
    worker_id: WorkerAuth,
    db: AsyncSession = Depends(get_db),
):
    """Mark job as running (downloading → running)."""
    try:
        job = await svc.start_job(
            db,
            job_id,
            body.lease_token,
            worker_fingerprint=body.worker_fingerprint,
            model_fingerprint=body.model_fingerprint,
        )
    except ValueError as e:
        _err(str(e), status_code=status.HTTP_409_CONFLICT)

    await db.commit()
    return _ok(OCRJobResponse.model_validate(job).model_dump(mode="json"))


@router.post("/jobs/{job_id}/complete")
async def complete_job(
    job_id: str,
    body: OCRCompleteRequest,
    worker_id: WorkerAuth,
    db: AsyncSession = Depends(get_db),
):
    """Mark job as completed with output artifact."""
    try:
        job = await svc.complete_job(
            db,
            job_id,
            body.lease_token,
            output_artifact_key=body.output_artifact_key,
            output_sha256=body.output_sha256,
            worker_fingerprint=body.worker_fingerprint,
            model_fingerprint=body.model_fingerprint,
            complete_idempotency_key=body.complete_idempotency_key,
            verify_artifact=True,
        )
    except ValueError as e:
        _err(str(e), status_code=status.HTTP_409_CONFLICT)

    await db.commit()
    return _ok(OCRJobResponse.model_validate(job).model_dump(mode="json"))


@router.post("/jobs/{job_id}/fail")
async def fail_job(
    job_id: str,
    body: OCRFailRequest,
    worker_id: WorkerAuth,
    db: AsyncSession = Depends(get_db),
):
    """Report a job failure."""
    try:
        job = await svc.fail_job(
            db,
            job_id,
            body.lease_token,
            error_code=body.error_code,
            error_message=body.error_message,
            is_retryable=body.is_retryable,
            worker_fingerprint=body.worker_fingerprint,
        )
    except ValueError as e:
        _err(str(e), status_code=status.HTTP_409_CONFLICT)

    await db.commit()
    return _ok(OCRJobResponse.model_validate(job).model_dump(mode="json"))


@router.post("/jobs/{job_id}/release")
async def release_job(
    job_id: str,
    body: OCRHeartbeatRequest,
    worker_id: WorkerAuth,
    db: AsyncSession = Depends(get_db),
):
    """Release a claimed job back to pending."""
    try:
        job = await svc.release_job(db, job_id, body.lease_token)
    except ValueError as e:
        _err(str(e), status_code=status.HTTP_409_CONFLICT)

    await db.commit()
    return _ok(OCRJobResponse.model_validate(job).model_dump(mode="json"))


@router.get("/jobs/{job_id}")
async def get_job(
    job_id: str,
    worker_id: WorkerAuth,
    db: AsyncSession = Depends(get_db),
):
    """Get job details."""
    job = await svc.get_job(db, job_id)
    if job is None:
        _err("Job not found", status_code=status.HTTP_404_NOT_FOUND)

    return _ok(OCRJobResponse.model_validate(job).model_dump(mode="json"))


@router.get("/jobs")
async def list_jobs(
    worker_id: WorkerAuth,
    status_filter: str | None = None,
    limit: int = 50,
    offset: int = 0,
    db: AsyncSession = Depends(get_db),
):
    """List OCR jobs with optional status filter and pagination."""
    jobs, total = await svc.list_jobs(
        db, status=status_filter, limit=min(limit, 200), offset=offset
    )
    return _ok(
        OCRJobListResponse(
            items=[OCRJobResponse.model_validate(j) for j in jobs],
            total=total,
        ).model_dump(mode="json")
    )
