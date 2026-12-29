"""Public HTTP contracts for browser login and registration start routes."""

import json
import re
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI

from app.api.v1 import (
    auth_email,
    auth_oauth,
    auth_wechat_web,
)
from app.api.v1 import auth_password as password_auth
from app.core.cache import CacheUnavailableError, cache
from app.core.config import settings
from app.core.database import get_db
from app.core.http_error_handlers import register_http_exception_handlers
from app.services import github_oauth_service

STALE_VERSION = "2000-01-01"
OUTDATED_MESSAGE = (
    "协议版本不一致，请更新客户端后重新阅读并同意；仍无法登录请联系支持"
)
ROOT = Path(__file__).resolve().parents[3]


def current_web_consent_versions():
    source = (
        ROOT / "admin-frontend/src/lib/auth/consent-versions.ts"
    ).read_text(encoding="utf-8")
    versions = {}
    for key in ("USER_AGREEMENT_VERSION", "PRIVACY_POLICY_VERSION"):
        match = re.search(
            rf"""NEXT_PUBLIC_{key}\s*\|\|\s*["']([^"']+)["']""", source
        )
        assert match, f"{key} default missing from web build constants"
        versions[key] = match.group(1)
    return versions


def current_web_payload(**overrides):
    versions = current_web_consent_versions()
    payload = {
        "accepted_terms": True,
        "agreement_version": versions["USER_AGREEMENT_VERSION"],
        "privacy_version": versions["PRIVACY_POLICY_VERSION"],
        "return_to": "/dashboard",
    }
    payload.update(overrides)
    return payload


def consent_payload(**overrides):
    payload = {
        "accepted_terms": True,
        "agreement_version": settings.USER_AGREEMENT_VERSION,
        "privacy_version": settings.PRIVACY_POLICY_VERSION,
        "return_to": "/dashboard",
    }
    payload.update(overrides)
    return payload


@pytest_asyncio.fixture()
async def client(monkeypatch):
    monkeypatch.setattr(cache, "_enabled", False)
    cache._local.clear()
    for key, value in {
        "APP_ENV": "test",
        "USER_WEB_BASE_URL": "http://user.test",
        "GITHUB_CLIENT_ID": "fixture-client",
        "GITHUB_CLIENT_SECRET": "fixture-github-secret",
        "GITHUB_OAUTH_CALLBACK_URL": (
            "http://user.test/api/v1/auth/github/callback"
        ),
    }.items():
        monkeypatch.setattr(settings, key, value)

    app = FastAPI()
    register_http_exception_handlers(app)
    for router in (
        auth_oauth.router,
        auth_wechat_web.router,
        auth_email.router,
        password_auth.router,
    ):
        app.include_router(router)

    async def database():
        yield None

    app.dependency_overrides[get_db] = database
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://user.test",
    ) as test_client:
        yield test_client
    cache._local.clear()


@pytest.mark.asyncio
@pytest.mark.parametrize("field", ["agreement_version", "privacy_version"])
async def test_github_start_stale_consent_returns_stable_account_error(
    client, field
):
    response = await client.post(
        "/api/v1/auth/github/start",
        json=consent_payload(**{field: STALE_VERSION}),
        headers={"X-Request-ID": "req_contract", "X-Trace-ID": "tr_contract"},
    )
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "REGISTRATION_CONSENT_OUTDATED"
    assert error["message"] == OUTDATED_MESSAGE
    assert error["retryable"] is False
    assert error["request_id"] == "req_contract"
    assert error["trace_id"] == "tr_contract"
    assert STALE_VERSION not in response.text
    assert "set-cookie" not in response.headers
    assert not any(
        key.startswith("auth:github:state:") for key in cache._local
    )


@pytest.mark.asyncio
async def test_github_start_current_web_payload_returns_authorization_start(client):
    payload = current_web_payload()
    response = await client.post(
        "/api/v1/auth/github/start",
        content=json.dumps(payload),
        headers={
            "Content-Type": "application/json",
            "Origin": "http://user.test",
            "X-Request-ID": "req_web_start",
            "X-Trace-ID": "tr_web_start",
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["state"]
    url = urlsplit(body["authorization_url"])
    assert url.scheme == "https"
    assert url.netloc == "github.com"
    assert url.path == "/login/oauth/authorize"
    params = parse_qs(url.query)
    assert params["client_id"] == ["fixture-client"]
    assert params["redirect_uri"] == [
        "http://user.test/api/v1/auth/github/callback"
    ]
    assert params["scope"] == ["read:user"]
    assert params["state"] == [body["state"]]
    assert params["code_challenge_method"] == ["S256"]
    assert len(params["code_challenge"][0]) == 43
    assert settings.GITHUB_CLIENT_SECRET not in response.text
    cookie = response.headers["set-cookie"]
    assert f"github_oauth_state={body['state']}" in cookie
    assert "HttpOnly" in cookie
    assert "SameSite=lax" in cookie
    assert "Path=/api/v1/auth/github" in cookie
    assert "Domain=" not in cookie

    context = await github_oauth_service.consume_oauth_state(body["state"])
    assert context["mode"] == "login"
    assert context["return_to"] == "/dashboard"
    assert context["consent"] == {
        "user_agreement": payload["agreement_version"],
        "privacy_policy": payload["privacy_version"],
    }
    assert len(context["code_verifier"]) >= 43


@pytest.mark.asyncio
async def test_github_start_previous_v562_web_payload_is_rejected_by_design(
    client,
):
    response = await client.post(
        "/api/v1/auth/github/start",
        content=json.dumps(
            {
                "accepted_terms": True,
                "agreement_version": "2026-11-20",
                "privacy_version": "2026-11-20",
                "return_to": "/dashboard",
            }
        ),
        headers={
            "Content-Type": "application/json",
            "Origin": "http://user.test",
        },
    )
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "REGISTRATION_CONSENT_OUTDATED"
    assert error["message"] == OUTDATED_MESSAGE
    assert error["retryable"] is False
    assert "2026-11-20" not in response.text
    assert "authorization_url" not in response.text
    assert "set-cookie" not in response.headers
    assert not any(
        key.startswith("auth:github:state:") for key in cache._local
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "payload",
    [
        consent_payload(accepted_terms=False),
        {},
    ],
)
async def test_github_start_missing_consent_returns_required_code(
    client, payload
):
    response = await client.post("/api/v1/auth/github/start", json=payload)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "REGISTRATION_CONSENT_REQUIRED"
    assert "set-cookie" not in response.headers


@pytest.mark.asyncio
async def test_github_start_schema_failure_is_validation_error(client):
    response = await client.post(
        "/api/v1/auth/github/start",
        json=consent_payload(return_to="/" + "a" * 2048),
    )
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "VALIDATION_ERROR"
    assert error["message"] == "提交内容校验未通过，请检查后重试"

    malformed = await client.post(
        "/api/v1/auth/github/start",
        content=b"{",
        headers={"Content-Type": "application/json"},
    )
    assert malformed.status_code == 422
    assert malformed.json()["error"]["code"] == "VALIDATION_ERROR"


@pytest.mark.asyncio
async def test_github_start_requires_json_content_type(client):
    response = await client.post(
        "/api/v1/auth/github/start",
        content=json.dumps(current_web_payload()),
        headers={"Content-Type": "text/plain"},
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


@pytest.mark.asyncio
async def test_github_start_service_failure_returns_503(client, monkeypatch):
    monkeypatch.setattr(settings, "GITHUB_CLIENT_ID", "")
    unconfigured = await client.post(
        "/api/v1/auth/github/start", json=consent_payload()
    )
    assert unconfigured.status_code == 503
    assert unconfigured.json()["error"]["code"] == "HTTP_503"
    assert unconfigured.json()["error"]["retryable"] is True
    assert "set-cookie" not in unconfigured.headers

    monkeypatch.setattr(settings, "GITHUB_CLIENT_ID", "fixture-client")

    async def unavailable(*_args, **_kwargs):
        raise CacheUnavailableError("cache down")

    monkeypatch.setattr(github_oauth_service.cache, "set_strict", unavailable)
    cache_down = await client.post(
        "/api/v1/auth/github/start", json=consent_payload()
    )
    assert cache_down.status_code == 503
    assert cache_down.json()["error"]["code"] == "HTTP_503"
    assert "set-cookie" not in cache_down.headers


@pytest.mark.asyncio
async def test_github_start_rejects_foreign_browser_origin_without_state(client):
    response = await client.post(
        "/api/v1/auth/github/start",
        json=consent_payload(),
        headers={"Origin": "https://evil.example"},
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "HTTP_403"
    assert "set-cookie" not in response.headers
    assert not any(
        key.startswith("auth:github:state:") for key in cache._local
    )


@pytest.mark.asyncio
async def test_github_start_accepts_client_return_to_limit_and_sanitizes(
    client,
):
    long_internal = "/questions/7?filter=" + "a" * 600
    accepted = await client.post(
        "/api/v1/auth/github/start",
        json=consent_payload(return_to=long_internal),
    )
    assert accepted.status_code == 200
    context = await github_oauth_service.consume_oauth_state(
        accepted.json()["state"]
    )
    assert context["return_to"] == long_internal

    foreign = await client.post(
        "/api/v1/auth/github/start",
        json=consent_payload(return_to="https://evil.example/steal"),
    )
    assert foreign.status_code == 200
    context = await github_oauth_service.consume_oauth_state(
        foreign.json()["state"]
    )
    assert context["return_to"] == "/"


@pytest.mark.asyncio
async def test_wechat_web_start_stale_consent_returns_stable_account_error(
    client,
):
    response = await client.post(
        "/api/v1/auth/wechat/start",
        json=consent_payload(privacy_version=STALE_VERSION),
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "REGISTRATION_CONSENT_OUTDATED"
    assert "set-cookie" not in response.headers


@pytest.mark.asyncio
async def test_email_start_stale_consent_returns_stable_account_error(client):
    payload = consent_payload(privacy_version=STALE_VERSION)
    payload.update(
        {
            "email": "reader@example.com",
            "captcha_ticket": "a" * 32,
        }
    )
    response = await client.post("/api/v1/auth/email/start", json=payload)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "REGISTRATION_CONSENT_OUTDATED"


@pytest.mark.asyncio
async def test_password_register_start_stale_consent_returns_stable_error(client):
    payload = consent_payload(agreement_version=STALE_VERSION)
    payload.update(
        {
            "username": "study-user",
            "email": "study@example.com",
            "password": "StrongPass123",
            "captcha_ticket": "a" * 32,
        }
    )
    response = await client.post(
        "/api/v1/auth/password/register/start", json=payload
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "REGISTRATION_CONSENT_OUTDATED"
