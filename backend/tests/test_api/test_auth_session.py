"""Audit follow-up: auth session, logout, deletion, AI feedback endpoint tests.

Covers scenarios from the pre-launch audit:
- POST /auth/logout (revoke refresh token)
- POST /users/me/deletion-request (soft-delete + reject after)
- POST /ai/feedback (record feedback)

Uses unique login codes per test to avoid conflicts with soft-deleted users
from previous test runs.
"""

import asyncio
import uuid
from datetime import datetime

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.api.v1 import auth as auth_api
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import decode_token
from app.main import app
from app.models.user import User
from app.models.user_security_event import UserSecurityEvent

client = TestClient(app)


@pytest.fixture(scope="module", autouse=True)
def isolated_database(tmp_path_factory):
    from app import models  # noqa: F401

    database = tmp_path_factory.mktemp("auth-session") / "session.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{database}", poolclass=NullPool)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def create_schema():
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)

    async def override_db():
        async with factory() as session:
            yield session

    asyncio.run(create_schema())
    app.dependency_overrides[get_db] = override_db
    yield factory
    app.dependency_overrides.pop(get_db, None)
    asyncio.run(engine.dispose())


def _login(code=None):
    if code is None:
        code = f"test_code_{uuid.uuid4().hex[:12]}"
    resp = client.post(
        "/api/v1/auth/login",
        json={
            "code": code,
            "accepted_terms": True,
            "agreement_version": settings.USER_AGREEMENT_VERSION,
            "privacy_version": settings.PRIVACY_POLICY_VERSION,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    return data["access_token"], data["refresh_token"]


def _auth_header(token):
    return {"Authorization": f"Bearer {token}"}


def _wechat_login_payload(code: str) -> dict[str, object]:
    return {
        "code": code,
        "accepted_terms": True,
        "agreement_version": settings.USER_AGREEMENT_VERSION,
        "privacy_version": settings.PRIVACY_POLICY_VERSION,
    }


def _mock_wechat_exchange(
    monkeypatch: pytest.MonkeyPatch,
    response_data: object | None = None,
    error: Exception | None = None,
) -> list[tuple[tuple[object, ...], dict[str, object]]]:
    requests = []

    class FakeResponse:
        def raise_for_status(self) -> None:
            return None

        def json(self) -> object:
            return response_data

    class FakeAsyncClient:
        def __init__(self, *args: object, **kwargs: object) -> None:
            pass

        async def __aenter__(self) -> "FakeAsyncClient":
            return self

        async def __aexit__(self, *_args: object) -> bool:
            return False

        async def get(
            self, *args: object, **kwargs: object
        ) -> FakeResponse:
            requests.append((args, kwargs))
            if error is not None:
                raise error
            return FakeResponse()

    monkeypatch.setattr(
        auth_api.user_service.httpx, "AsyncClient", FakeAsyncClient
    )
    return requests


@pytest.mark.parametrize(
    ("provider_error_code", "status_code", "error_code", "retryable"),
    [
        (40029, 401, "WECHAT_LOGIN_CODE_INVALID", False),
        (40163, 401, "WECHAT_LOGIN_CODE_INVALID", False),
        (45011, 503, "WECHAT_LOGIN_UNAVAILABLE", True),
    ],
)
def test_wechat_provider_errors_have_safe_distinct_contract(
    monkeypatch: pytest.MonkeyPatch,
    provider_error_code: int,
    status_code: int,
    error_code: str,
    retryable: bool,
) -> None:
    secret = "fixture-wechat-secret"
    requests = _mock_wechat_exchange(
        monkeypatch,
        {
            "errcode": provider_error_code,
            "errmsg": f"private upstream detail {secret}",
        },
    )
    monkeypatch.setattr(settings, "WECHAT_APP_ID", "fixture-wechat-app-id")
    monkeypatch.setattr(settings, "WECHAT_APP_SECRET", secret)

    response = client.post(
        "/api/v1/auth/login", json=_wechat_login_payload("one-use-proof")
    )

    assert response.status_code == status_code
    error = response.json()["error"]
    assert error["code"] == error_code
    assert error["retryable"] is retryable
    assert error["message"] == {
        "WECHAT_LOGIN_CODE_INVALID": "微信登录凭证已失效，请重新点击微信登录",
        "WECHAT_LOGIN_UNAVAILABLE": "微信登录服务暂不可用，请稍后重新点击登录",
    }[error_code]
    assert "one-use-proof" not in response.text
    assert secret not in response.text
    assert "private upstream detail" not in response.text
    assert len(requests) == 1


def test_wechat_network_failure_is_retryable_and_does_not_replay_code(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    requests = _mock_wechat_exchange(
        monkeypatch, error=httpx.ConnectError("private upstream detail")
    )
    monkeypatch.setattr(settings, "WECHAT_APP_ID", "fixture-wechat-app-id")
    monkeypatch.setattr(settings, "WECHAT_APP_SECRET", "fixture-wechat-secret")

    response = client.post(
        "/api/v1/auth/login", json=_wechat_login_payload("one-use-proof")
    )

    assert response.status_code == 503
    error = response.json()["error"]
    assert error["code"] == "WECHAT_LOGIN_UNAVAILABLE"
    assert error["retryable"] is True
    assert "one-use-proof" not in response.text
    assert "fixture-wechat-secret" not in response.text
    assert "private upstream detail" not in response.text
    assert len(requests) == 1


def test_wechat_missing_server_configuration_is_retryable_503(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "APP_ENV", "production")
    monkeypatch.setattr(settings, "WECHAT_APP_ID", "")
    monkeypatch.setattr(settings, "WECHAT_APP_SECRET", "")

    response = client.post(
        "/api/v1/auth/login", json=_wechat_login_payload("one-use-proof")
    )

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "WECHAT_LOGIN_UNAVAILABLE"
    assert response.json()["error"]["retryable"] is True
    assert "one-use-proof" not in response.text


def _security_actions(factory, user_id):
    async def load():
        async with factory() as db:
            return list(
                (
                    await db.execute(
                        select(UserSecurityEvent.action)
                        .where(UserSecurityEvent.target_user_id == user_id)
                        .order_by(UserSecurityEvent.id)
                    )
                ).scalars()
            )

    return asyncio.run(load())


def test_login_and_refresh_record_miniprogram_activity(isolated_database):
    token, refresh_token = _login()
    user_id = decode_token(token)
    old_time = datetime(2026, 11, 21, 8, 0)

    async def mark_stale():
        async with isolated_database() as db:
            user = await db.get(User, user_id)
            user.last_active_client = "web"
            user.last_active_at = old_time
            await db.commit()

    asyncio.run(mark_stale())
    response = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_token},
    )
    assert response.status_code == 200

    async def read_activity():
        async with isolated_database() as db:
            user = await db.get(User, user_id)
            return user.last_active_client, user.last_active_at

    active_client, active_at = asyncio.run(read_activity())
    assert active_client == "miniprogram"
    assert active_at > old_time


def test_login_and_refresh_survive_activity_write_failure(monkeypatch):
    async def fail_activity(db, user, client):
        await db.rollback()

    monkeypatch.setattr(auth_api, "record_user_activity", fail_activity)
    token, refresh_token = _login()
    retried = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_token},
    )

    assert retried.status_code == 200
    assert retried.json()["user"]["id"] == decode_token(token)


def test_wechat_login_requires_current_consent_versions():
    resp = client.post("/api/v1/auth/login", json={"code": "consent-required"})
    assert resp.status_code == 422
    assert resp.json()["error"]["code"] == "REGISTRATION_CONSENT_REQUIRED"


@pytest.mark.parametrize("field", ["agreement_version", "privacy_version"])
def test_wechat_login_rejects_stale_consent_before_exchanging_code(monkeypatch, field):
    async def reject_exchange(*args, **kwargs):
        pytest.fail("stale consent must not consume a WeChat code")

    monkeypatch.setattr(auth_api.user_service, "wechat_login", reject_exchange)
    payload = {
        "code": "unconsumed-proof",
        "accepted_terms": True,
        "agreement_version": settings.USER_AGREEMENT_VERSION,
        "privacy_version": settings.PRIVACY_POLICY_VERSION,
    }
    payload[field] = "2026-11-20"
    response = client.post("/api/v1/auth/login", json=payload)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "REGISTRATION_CONSENT_OUTDATED"
    assert payload[field] not in response.text
    assert "unconsumed-proof" not in response.text


def test_logout_revokes_token(isolated_database):
    """POST /auth/logout should succeed and revoke refresh tokens."""
    token, refresh_token = _login()

    # Logout
    resp = client.post("/api/v1/auth/logout", headers=_auth_header(token))
    assert resp.status_code == 200
    assert resp.json()["message"] == "已退出登录"

    response = client.post(
        "/api/v1/auth/refresh", json={"refresh_token": refresh_token}
    )
    assert response.status_code == 401
    assert "user.session.logout" in _security_actions(
        isolated_database, decode_token(token)
    )


def test_deletion_soft_deletes_user(isolated_database):
    """POST /users/me/deletion-request should soft-delete and reject subsequent requests."""
    token, _ = _login()

    # Request deletion
    resp = client.post("/api/v1/users/me/deletion-request", headers=_auth_header(token))
    assert resp.status_code == 200
    data = resp.json()
    assert "deleted_at" in data
    assert data["deleted_at"] > 0

    # Subsequent requests with same token should be rejected
    resp = client.get("/api/v1/users/me", headers=_auth_header(token))
    assert resp.status_code == 401
    assert "user.account.deletion_requested" in _security_actions(
        isolated_database, decode_token(token)
    )


def test_deletion_idempotent():
    """Second deletion request should return 401 (user already soft-deleted)."""
    code = f"test_code_{uuid.uuid4().hex[:12]}"
    token, _ = _login(code)
    resp = client.post("/api/v1/users/me/deletion-request", headers=_auth_header(token))
    assert resp.status_code == 200

    resp = client.post("/api/v1/users/me/deletion-request", headers=_auth_header(token))
    assert resp.status_code == 401


def test_ai_feedback_records():
    """POST /ai/feedback should record feedback without error."""
    token, _ = _login()

    resp = client.post(
        "/api/v1/ai/feedback",
        headers=_auth_header(token),
        json={"source": "dashboard", "feedback_type": "内容有误"},
    )
    assert resp.status_code == 200
    assert resp.json()["message"] == "反馈已提交，感谢您的帮助"
