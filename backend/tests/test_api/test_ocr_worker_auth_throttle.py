"""Internal worker key failure budget: fixed-window counting plus short ban.

The internal OCR worker API sits on the public nginx surface and is guarded by a
long-lived static shared key. These tests pin the application-layer floor: after
the failure budget is spent for an identity (or for its source IP) further
failed attempts are rejected with 429 instead of being verified, while a valid
key is never counted and keeps authenticating normally.

The ``worker_id`` half of the key is unauthenticated, so these tests also pin the
DoS boundary: spending an identity's budget must not stop a correct key.
"""

from __future__ import annotations

import logging
from types import SimpleNamespace

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

import app.models  # noqa: F401 - register relationships before create_all
from app.api.internal import ocr_worker
from app.core.database import Base, get_db

pytestmark = pytest.mark.asyncio

WORKER = "gpu-1"
URL = "/api/internal/ocr-worker/jobs/claim"


@pytest_asyncio.fixture
async def env(tmp_path, monkeypatch):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'ocr.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def fake_verify(_db, worker_id, token):
        return object() if (worker_id, token) == (WORKER, "secret") else None

    monkeypatch.setattr(ocr_worker, "verify_credential", fake_verify)
    app = FastAPI()
    app.include_router(ocr_worker.router)

    async def override_db():
        async with factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_db
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
        yield SimpleNamespace(client=client)
    await engine.dispose()


def _key(worker_id: str = WORKER, token: str = "wrong") -> dict[str, str]:
    return {"Worker-API-Key": f"{worker_id}/{token}"}


async def test_invalid_key_is_rejected_without_ban_until_budget_is_spent(env):
    limit = ocr_worker._WORKER_AUTH_MAX_FAILURES
    for attempt in range(limit):
        response = await env.client.post(URL, headers=_key())
        assert response.status_code == 401, f"attempt {attempt}"

    banned = await env.client.post(URL, headers=_key())
    assert banned.status_code == 429
    assert banned.headers["Retry-After"] == str(ocr_worker._WORKER_AUTH_WINDOW_SEC)
    assert "worker_id" not in banned.text and "secret" not in banned.text


async def test_valid_key_is_never_counted_and_keeps_working(env):
    limit = ocr_worker._WORKER_AUTH_MAX_FAILURES
    for attempt in range(limit):
        response = await env.client.post(
            URL, headers=_key(worker_id="gpu-2", token="wrong")
        )
        assert response.status_code == 401, f"attempt {attempt}"

    # gpu-2 is banned, the healthy worker is not.
    blocked = await env.client.post(URL, headers=_key(worker_id="gpu-2", token="wrong"))
    assert blocked.status_code == 429
    healthy = await env.client.post(URL, headers=_key(token="secret"))
    assert healthy.status_code == 204


async def test_rotating_worker_id_still_hits_the_source_ip_budget(env):
    budget = ocr_worker._WORKER_AUTH_MAX_FAILURES_PER_IP
    for index in range(budget):
        response = await env.client.post(
            URL, headers=_key(worker_id=f"rotating-{index}", token="wrong")
        )
        assert response.status_code == 401, f"attempt {index}"

    blocked = await env.client.post(
        URL, headers=_key(worker_id="rotating-final", token="secret")
    )
    assert blocked.status_code == 429


async def test_spending_an_identity_budget_cannot_lock_out_the_real_worker(env):
    """Anyone can name a worker id, so the identity budget must stay soft.

    A guessed ``worker_id`` values nothing on its own: ten wrong tokens for the
    real id used to exhaust that identity's budget and answer 429 to the real
    worker for the rest of the window. The identity gate now runs only after a
    rejection, so a correct key authenticates regardless.
    """
    for attempt in range(ocr_worker._WORKER_AUTH_MAX_FAILURES + 2):
        response = await env.client.post(URL, headers=_key(token="wrong"))
        assert response.status_code in (401, 429), f"attempt {attempt}"

    healthy = await env.client.post(URL, headers=_key(token="secret"))

    assert healthy.status_code == 204


async def test_missing_header_stays_a_plain_401(env):
    response = await env.client.post(URL)
    assert response.status_code == 401
    assert response.json()["detail"] == "Missing Worker-API-Key header"


def test_identity_counter_uses_a_keyed_slow_derivation():
    """The id is credential-like, so a fast hash of it is not enough.

    ``worker_id`` is attacker-chosen and has a small input space; a bare SHA-256
    (and equally an HMAC) over it is reversible by enumeration, which is what
    CodeQL's ``py/weak-sensitive-data-hashing`` reported. The counter name now
    derives from PBKDF2 keyed with the server secret - stability is all the
    counter needs, so a rotation just resets the 300s window.
    """
    fingerprint = ocr_worker._identity_fingerprint("gpu-1")

    assert ocr_worker._IDENTITY_FINGERPRINT_ITERATIONS >= 100_000
    assert len(fingerprint) == 32
    assert "gpu-1" not in fingerprint
    assert fingerprint != ocr_worker._identity_fingerprint("gpu-2")
    assert ocr_worker._worker_identity_fail_key(fingerprint) == (
        f"internal:worker-auth:fail:{fingerprint}"
    )

    ip_key = ocr_worker._worker_ip_fail_key("203.0.113.7")
    assert "203.0.113.7" not in ip_key
    assert ip_key != ocr_worker._worker_ip_fail_key("203.0.113.8")


async def test_failure_logs_carry_no_raw_identity_or_address(env, caplog, monkeypatch):
    """The budget warning is a log line, so it must not leak the id or the IP."""
    monkeypatch.setattr(ocr_worker, "_WORKER_AUTH_MAX_FAILURES", 0)

    with caplog.at_level(
        logging.WARNING, logger="postgraduate-ai.internal.ocr-worker"
    ):
        response = await env.client.post(URL, headers=_key(token="wrong"))

    assert response.status_code == 429
    messages = " ".join(record.getMessage() for record in caplog.records)
    assert "identity_fingerprint=" in messages
    assert f"{WORKER}/" not in messages
    assert "ip=" not in messages
