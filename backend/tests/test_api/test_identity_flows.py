"""Exercise browser callbacks and identity changes through their actual routes."""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1 import auth_email, auth_oauth
from app.core.cache import cache
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import create_token
from app.core.user_web_auth import (
    delete_user_refresh_cookie,
    set_user_refresh_cookie,
)
from app.models.user_auth import UserAuthIdentity
from app.models.user_security_event import UserSecurityEvent
from app.services import (
    email_otp_service,
    github_oauth_service,
    identity_service,
    slider_captcha_service,
    token_service,
    user_auth_service,
)


@pytest.mark.parametrize(
    "value",
    [
        "//evil.example/steal",
        "https://evil.example/steal",
        "/\\evil.example",
        "/account\r\nLocation: https://evil.example",
        "/account\x00tail",
    ],
)
def test_safe_return_to_rejects_foreign_or_control_characters(value):
    assert auth_oauth._safe_return_to(value) == "/"


def test_safe_return_to_keeps_internal_path():
    assert auth_oauth._safe_return_to("/account/settings?tab=security") == (
        "/account/settings?tab=security"
    )


def test_step_up_verified_flag_is_replaced_not_duplicated():
    assert auth_oauth._with_verified_flag("/account?tab=security&verified=old") == (
        "/account?tab=security&verified=github"
    )


def test_production_user_cookie_and_its_deletion_share_secure_host_scope(monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "production")
    request = Request({"type": "http", "scheme": "https", "headers": []})
    response = Response()
    set_user_refresh_cookie(response, "session-fixture", request)
    created = response.headers["set-cookie"]
    logout_response = Response()
    delete_user_refresh_cookie(logout_response, request)
    deleted = logout_response.headers["set-cookie"]
    for cookie in [created, deleted]:
        for attribute in ["Secure", "HttpOnly", "SameSite=lax", "Path=/api/v1/auth"]:
            assert attribute in cookie
        assert "Domain=" not in cookie
    assert "Max-Age=0" in deleted


@pytest_asyncio.fixture()
async def flow(tmp_path, monkeypatch):
    import app.models  # noqa: F401

    monkeypatch.setattr(cache, "_enabled", False)
    monkeypatch.setattr(settings, "APP_ENV", "test")
    monkeypatch.setattr(settings, "USER_WEB_BASE_URL", "http://user.test")
    # These request fixtures use a fixed agreement version, independent of .env.
    monkeypatch.setattr(settings, "USER_AGREEMENT_VERSION", "2026-11-20")
    monkeypatch.setattr(settings, "PRIVACY_POLICY_VERSION", "2026-11-20")
    monkeypatch.setattr(settings, "GITHUB_CLIENT_ID", "test-client")
    monkeypatch.setattr(settings, "GITHUB_CLIENT_SECRET", "test-secret")
    monkeypatch.setattr(
        settings,
        "GITHUB_OAUTH_CALLBACK_URL",
        "http://user.test/api/v1/auth/github/callback",
    )
    monkeypatch.setattr(
        email_otp_service.secrets, "randbelow", lambda bound: 123456 % bound
    )

    async def deliver(**kwargs):
        return None

    monkeypatch.setattr(email_otp_service, "send_auth_email", deliver)
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'flow.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr("app.core.database.async_session", factory)

    async def database():
        async with factory() as session:
            yield session

    app = FastAPI()
    app.include_router(auth_email.router)
    app.include_router(auth_oauth.router)
    app.dependency_overrides[get_db] = database
    async with factory() as db:
        user, email = await identity_service.authenticate_identity(
            db,
            provider="email",
            namespace="user",
            subject="old@example.com",
            allow_register=True,
        )
        github = await identity_service.bind_identity(
            db,
            user=user,
            provider="github",
            namespace="github.com",
            subject="42",
        )
    token, _ = create_token(user.id)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://user.test",
        headers={"Authorization": f"Bearer {token}"},
    ) as client:
        yield client, factory, user, email, github
    await engine.dispose()


async def security_actions(factory):
    async with factory() as db:
        return list(
            (
                await db.scalars(
                    select(UserSecurityEvent.action).order_by(UserSecurityEvent.id)
                )
            ).all()
        )


@pytest.mark.asyncio
async def test_github_start_binds_browser_and_uses_pkce(flow):
    client, *_ = flow
    response = await client.post(
        "/api/v1/auth/github/start",
        json={
            "accepted_terms": True,
            "agreement_version": settings.USER_AGREEMENT_VERSION,
            "privacy_version": settings.PRIVACY_POLICY_VERSION,
        },
    )
    assert response.status_code == 200
    params = parse_qs(urlsplit(response.json()["authorization_url"]).query)
    assert params["code_challenge_method"] == ["S256"]
    assert len(params["code_challenge"][0]) == 43
    assert "HttpOnly" in response.headers["set-cookie"]
    assert "Domain=" not in response.headers["set-cookie"]


@pytest.mark.asyncio
@pytest.mark.parametrize("mode", ["link", "step_up"])
async def test_github_cancel_returns_to_account_settings_and_consumes_state(flow, mode):
    client, _, user, *_ = flow
    _, state = await github_oauth_service.start_github_oauth(
        mode=mode, user_id=user.id, return_to="/account/settings"
    )
    client.cookies.set("github_oauth_state", state, path="/api/v1/auth/github")
    response = await client.get("/api/v1/auth/github/callback", params={"state": state})
    key = "binding_error" if mode == "link" else "verification_error"
    assert response.status_code == 303
    assert response.headers["location"] == (
        f"http://user.test/account/settings?{key}=github_cancelled"
    )
    with pytest.raises(github_oauth_service.GithubOAuthError):
        await github_oauth_service.consume_oauth_state(state)


@pytest.mark.asyncio
async def test_github_binding_conflict_returns_actionable_error_to_settings(flow, monkeypatch):
    client, _, user, email, *_ = flow
    proof = await user_auth_service.issue_step_up_token(user.id, email.id)
    start = await client.post(
        "/api/v1/users/me/identities/github/start",
        json={"return_to": "/account/settings", "step_up_token": proof},
    )
    assert start.status_code == 200

    async def exchange(*args, **kwargs):
        return {"id": 99}

    monkeypatch.setattr(github_oauth_service, "exchange_github_code", exchange)
    callback = await client.get(
        "/api/v1/auth/github/callback", params={"state": start.json()["state"], "code": "code"}
    )
    assert callback.headers["location"] == (
        "http://user.test/account/settings?binding_error=identity_already_exists"
    )


@pytest.mark.asyncio
async def test_github_link_start_requires_step_up(flow):
    client, *_ = flow
    response = await client.post(
        "/api/v1/users/me/identities/github/start", json={}
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_github_callback_rejects_another_browser_before_exchange(
    flow, monkeypatch
):
    client, *_ = flow
    response = await client.post(
        "/api/v1/auth/github/start",
        json={
            "accepted_terms": True,
            "agreement_version": settings.USER_AGREEMENT_VERSION,
            "privacy_version": settings.PRIVACY_POLICY_VERSION,
        },
    )
    state = response.json()["state"]
    client.cookies.clear()
    calls = []

    async def exchange(*args, **kwargs):
        calls.append(True)
        return {"id": 42}

    monkeypatch.setattr(github_oauth_service, "exchange_github_code", exchange)
    callback = await client.get(
        "/api/v1/auth/github/callback",
        params={
            "state": state,
            "code": "test-code",
        },
    )
    assert callback.status_code == 303
    assert "auth_error=" in callback.headers["location"]
    assert urlsplit(callback.headers["location"]).path == "/account/login"
    assert calls == []


@pytest.mark.asyncio
async def test_oauth_state_can_only_be_consumed_once(flow):
    _, state = await github_oauth_service.start_github_oauth(
        mode="login",
        user_id=None,
        return_to="/",
    )
    results = await asyncio.gather(
        github_oauth_service.consume_oauth_state(state),
        github_oauth_service.consume_oauth_state(state),
        return_exceptions=True,
    )
    assert sum(isinstance(item, dict) for item in results) == 1


@pytest.mark.asyncio
async def test_change_challenge_cannot_be_used_to_add_a_second_email(flow):
    client, factory, user, *_ = flow
    challenge = await email_otp_service.issue_otp(
        domain="user",
        email="new@example.com",
        purpose="bind",
        client_ip="test",
        user_id=user.id,
        metadata={"operation": "change_email"},
    )
    response = await client.post(
        "/api/v1/users/me/identities/email/bind/verify",
        json={
            "challenge_id": challenge.challenge_id,
            "code": "123456",
        },
    )
    assert response.status_code == 400
    async with factory() as db:
        emails = (
            await db.scalars(
                select(UserAuthIdentity).where(
                    UserAuthIdentity.user_id == user.id,
                    UserAuthIdentity.provider == "email",
                )
            )
        ).all()
        assert [item.subject for item in emails] == ["old@example.com"]


@pytest.mark.asyncio
async def test_email_bind_start_requires_step_up(flow):
    client, factory, user, email, *_ = flow

    # Without proof, an existing and a free address must look identical.
    for candidate in ("other@example.com", "free@example.com"):
        response = await client.post(
            "/api/v1/users/me/identities/email/bind/start",
            json={"email": candidate},
        )
        assert response.status_code == 400

    # A user with an existing email must use the change flow even with proof.
    proof = await user_auth_service.issue_step_up_token(user.id, email.id)
    duplicate = await client.post(
        "/api/v1/users/me/identities/email/bind/start",
        json={"email": "free@example.com", "step_up_token": proof},
    )
    assert duplicate.status_code == 409


@pytest.mark.asyncio
async def test_email_bind_works_for_a_user_without_email(flow, monkeypatch):
    client, factory, _, _, _ = flow
    async with factory() as db:
        user, github = await identity_service.authenticate_identity(
            db,
            provider="github",
            namespace="github.com",
            subject="other-github-77",
            allow_register=True,
        )
    token, _ = create_token(user.id)
    headers = {"Authorization": f"Bearer {token}"}
    proof = await user_auth_service.issue_step_up_token(user.id, github.id)

    start = await client.post(
        "/api/v1/users/me/identities/email/bind/start",
        json={"email": "new@example.com", "step_up_token": proof},
        headers=headers,
    )
    assert start.status_code == 200

    verify = await client.post(
        "/api/v1/users/me/identities/email/bind/verify",
        json={
            "challenge_id": start.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
        headers=headers,
    )
    assert verify.status_code == 200


@pytest.mark.asyncio
async def test_binding_a_second_email_requires_the_change_flow(flow):
    _, factory, user, *_ = flow
    async with factory() as db:
        with pytest.raises(identity_service.IdentityConflictError):
            await identity_service.bind_identity(
                db,
                user=user,
                provider="email",
                namespace="user",
                subject="second@example.com",
            )


@pytest.mark.asyncio
async def test_anonymous_restore_is_empty_and_does_not_write_failure(flow, monkeypatch):
    client, factory, *_ = flow
    verify = AsyncMock()
    monkeypatch.setattr(token_service, "verify_refresh_token", verify)
    before = await security_actions(factory)
    response = await client.post(
        "/api/v1/auth/web/refresh", headers={"X-Session-Intent": "restore"},
    )
    assert response.status_code == 204
    assert response.content == b""
    assert response.headers["cache-control"] == "no-store"
    assert "set-cookie" not in response.headers
    verify.assert_not_awaited()
    assert await security_actions(factory) == before


@pytest.mark.asyncio
@pytest.mark.parametrize("intent", [None, "renew", "unknown"])
async def test_regular_refresh_without_cookie_still_records_failure(flow, intent):
    client, factory, *_ = flow
    response = await client.post(
        "/api/v1/auth/web/refresh",
        headers={"X-Session-Intent": intent} if intent else {},
    )
    assert response.status_code == 401
    async with factory() as db:
        event = await db.scalar(select(UserSecurityEvent).where(
            UserSecurityEvent.action == "user.session.refresh_failed",
        ))
        assert event.reason_code == "cookie_missing"
        assert event.status == "failed"


@pytest.mark.asyncio
async def test_restore_intent_does_not_bypass_origin_validation(flow):
    client, factory, *_ = flow
    before = await security_actions(factory)
    response = await client.post(
        "/api/v1/auth/web/refresh",
        headers={"X-Session-Intent": "restore", "Origin": "https://untrusted.test"},
    )
    assert response.status_code == 403
    assert await security_actions(factory) == before


@pytest.mark.asyncio
@pytest.mark.parametrize("reason", ["token_invalid", "user_missing", "account_unavailable", "session_invalidated"])
async def test_restore_with_rejected_cookie_keeps_audit_without_mutating_cookie(flow, monkeypatch, reason):
    client, factory, user, *_ = flow
    client.cookies.set("user_refresh_token", "invalid-credential", domain="user.test", path="/api/v1/auth")
    if reason != "token_invalid":
        monkeypatch.setattr(token_service, "verify_refresh_token", AsyncMock(
            return_value=SimpleNamespace(user_id=999999 if reason == "user_missing" else user.id),
        ))
    if reason == "account_unavailable":
        monkeypatch.setattr(identity_service, "validate_identity_user", AsyncMock(
            side_effect=identity_service.IdentityUnavailableError("账号不可用"),
        ))
    if reason == "session_invalidated":
        monkeypatch.setattr(auth_oauth, "read_user_nbf", AsyncMock(side_effect=[1, 2]))
        monkeypatch.setattr(token_service, "rotate_refresh_token", AsyncMock(return_value="rotated"))
    response = await client.post(
        "/api/v1/auth/web/refresh", headers={"X-Session-Intent": "restore"},
    )
    assert response.status_code == 401
    assert response.headers["cache-control"] == "no-store"
    assert "set-cookie" not in response.headers
    assert client.cookies.get("user_refresh_token") == "invalid-credential"
    async with factory() as db:
        event = await db.scalar(select(UserSecurityEvent).where(
            UserSecurityEvent.action == "user.session.refresh_failed",
        ))
        assert event.reason_code == reason
        assert event.status in {"failed", "blocked"}


@pytest.mark.asyncio
async def test_restore_rotates_valid_cookie_and_records_success(flow):
    client, factory, user, *_ = flow
    async with factory() as db:
        raw = await token_service.create_refresh_token(db, user.id)
    client.cookies.set("user_refresh_token", raw, domain="user.test", path="/api/v1/auth")
    response = await client.post(
        "/api/v1/auth/web/refresh", headers={"X-Session-Intent": "restore"},
    )
    assert response.status_code == 200
    assert response.json()["user"]["id"] == user.id
    assert response.headers["cache-control"] == "no-store"
    assert client.cookies.get("user_refresh_token") != raw
    assert "Domain=" not in response.headers["set-cookie"]
    async with factory() as db:
        assert await token_service.verify_refresh_token(db, raw) is None
    actions = await security_actions(factory)
    assert "user.session.refreshed" in actions
    assert "user.session.refresh_failed" not in actions


@pytest.mark.asyncio
@pytest.mark.parametrize("intent", [None, "restore"])
async def test_late_old_refresh_rejection_preserves_rotated_cookie(flow, intent):
    client, factory, user, *_ = flow
    async with factory() as db:
        original = await token_service.create_refresh_token(db, user.id)
    client.cookies.set("user_refresh_token", original, domain="user.test", path="/api/v1/auth")
    success = await client.post("/api/v1/auth/web/refresh")
    assert success.status_code == 200
    rotated = client.cookies.get("user_refresh_token")
    assert rotated and rotated != original
    # A second tab sent the original cookie before the first response arrived.
    # Deliver its rejection after the browser has installed the rotated cookie.
    headers = {"Cookie": f"user_refresh_token={original}"}
    if intent:
        headers["X-Session-Intent"] = intent
    late = await client.post("/api/v1/auth/web/refresh", headers=headers)
    assert late.status_code == 401
    assert "set-cookie" not in late.headers
    assert client.cookies.get("user_refresh_token") == rotated
    async with factory() as db:
        assert await token_service.verify_refresh_token(db, original) is None
        assert await token_service.verify_refresh_token(db, rotated) is not None
    restored = await client.post("/api/v1/auth/web/refresh", headers={"X-Session-Intent": "restore"})
    assert restored.status_code == 200
    assert restored.json()["user"]["id"] == user.id
    assert "user.session.refresh_failed" in await security_actions(factory)


@pytest.mark.asyncio
async def test_expired_refresh_race_returns_unauthorized(flow, monkeypatch):
    client, *_ = flow
    from app.services import token_service

    async def consumed(*args, **kwargs):
        raise ValueError("refresh token has already been consumed")

    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    monkeypatch.setattr(
        token_service,
        "verify_refresh_token",
        AsyncMock(
            return_value=SimpleNamespace(user_id=flow[2].id),
        ),
    )
    monkeypatch.setattr(token_service, "rotate_refresh_token", consumed)
    client.cookies.set(
        "user_refresh_token", "test", domain="user.test", path="/api/v1/auth"
    )
    response = await client.post("/api/v1/auth/web/refresh")
    assert response.status_code == 401
    assert "user.session.refresh_failed" in await security_actions(flow[1])


@pytest.mark.asyncio
async def test_github_callback_creates_cookie_for_the_user_web(flow, monkeypatch):
    client, *_ = flow

    async def exchange(code, *, code_verifier):
        assert code == "code" and len(code_verifier) >= 43
        return {"id": 42}

    monkeypatch.setattr(github_oauth_service, "exchange_github_code", exchange)
    start = await client.post(
        "/api/v1/auth/github/start",
        json={
            "accepted_terms": True,
            "agreement_version": settings.USER_AGREEMENT_VERSION,
            "privacy_version": settings.PRIVACY_POLICY_VERSION,
        },
    )
    callback = await client.get(
        "/api/v1/auth/github/callback",
        params={
            "state": start.json()["state"],
            "code": "code",
        },
    )
    assert callback.status_code == 303
    assert callback.headers["location"] == "http://user.test/"
    restored = await client.post("/api/v1/auth/web/refresh")
    assert restored.status_code == 200
    assert restored.json()["user"]["id"] == flow[2].id
    assert "Domain=" not in callback.headers["set-cookie"]
    actions = await security_actions(flow[1])
    assert "user.session.issued" in actions
    assert "user.session.refreshed" in actions


@pytest.mark.asyncio
async def test_github_step_up_proves_the_retained_identity_for_email_unlink(
    flow, monkeypatch
):
    client, factory, user, email, github = flow

    async def exchange(code, *, code_verifier):
        return {"id": 42}

    monkeypatch.setattr(github_oauth_service, "exchange_github_code", exchange)
    start = await client.post("/api/v1/users/me/identities/github/step-up/start")
    assert start.status_code == 200
    callback = await client.get(
        "/api/v1/auth/github/callback",
        params={
            "state": start.json()["state"],
            "code": "code",
        },
    )
    assert callback.headers["location"] == "http://user.test/settings?verified=github"
    proof = await client.post("/api/v1/users/me/identities/github/step-up/result")
    assert proof.status_code == 200
    unlinked = await client.request(
        "DELETE",
        f"/api/v1/users/me/identities/{email.id}",
        json={"step_up_token": proof.json()["step_up_token"]},
    )
    assert unlinked.status_code == 200
    async with factory() as db:
        retained = await identity_service.list_user_identities(db, user.id)
        assert [identity.id for identity in retained] == [github.id]
    assert "user.identity.unbound" in await security_actions(factory)


@pytest.mark.asyncio
async def test_unlink_requires_verification_of_an_identity_that_remains(flow):
    client, _, user, email, _ = flow
    token = await user_auth_service.issue_step_up_token(user.id, email.id)
    response = await client.request(
        "DELETE",
        f"/api/v1/users/me/identities/{email.id}",
        json={
            "step_up_token": token,
        },
    )
    assert response.status_code == 409
    assert "user.identity.unbind_failed" in await security_actions(flow[1])


@pytest.mark.asyncio
async def test_concurrent_unlinks_keep_a_login_identity(flow):
    _, factory, user, email, github = flow

    async def unlink(identity_id):
        async with factory() as db:
            await identity_service.unbind_identity(
                db, user_id=user.id, identity_id=identity_id
            )

    results = await asyncio.gather(
        unlink(email.id), unlink(github.id), return_exceptions=True
    )
    assert sum(result is None for result in results) == 1
    assert any(
        isinstance(result, identity_service.IdentityConflictError) for result in results
    )
    async with factory() as db:
        assert (
            len(
                (
                    await db.scalars(
                        select(UserAuthIdentity).where(
                            UserAuthIdentity.user_id == user.id,
                        )
                    )
                ).all()
            )
            == 1
        )


@pytest.mark.asyncio
async def test_unlink_wechat_clears_the_legacy_login_alias(flow):
    _, factory, user, *_ = flow
    from app.models.user import User

    async with factory() as db:
        owner = await db.get(User, user.id)
        owner.openid = "legacy-wechat"
        await db.commit()
        identity = await identity_service.bind_identity(
            db,
            user=owner,
            provider="wechat",
            namespace="test",
            subject="legacy-wechat",
        )
        await identity_service.unbind_identity(
            db, user_id=owner.id, identity_id=identity.id
        )
        assert (await db.get(User, owner.id)).openid is None


@pytest.mark.asyncio
async def test_github_link_rejects_sessions_revoked_during_authorization(
    flow, monkeypatch
):
    client, _, user, email, *_ = flow
    from app.core.security import set_user_nbf

    proof = await user_auth_service.issue_step_up_token(user.id, email.id)
    start = await client.post(
        "/api/v1/users/me/identities/github/start",
        json={"return_to": "/account/settings", "step_up_token": proof},
    )
    assert start.status_code == 200
    await set_user_nbf(user.id)

    async def exchange(*args, **kwargs):
        return {"id": 99}

    monkeypatch.setattr(github_oauth_service, "exchange_github_code", exchange)
    callback = await client.get(
        "/api/v1/auth/github/callback",
        params={
            "state": start.json()["state"],
            "code": "code",
        },
    )
    assert "account_unavailable" in callback.headers["location"]


@pytest.mark.asyncio
async def test_email_change_can_resend_after_single_use_step_up(flow):
    client, _, user, email, *_ = flow
    token = await user_auth_service.issue_step_up_token(user.id, email.id)
    start = await client.post(
        "/api/v1/users/me/identities/email/change/start",
        json={
            "email": "new@example.com",
            "step_up_token": token,
        },
    )
    assert start.status_code == 200
    await cache.delete_strict(
        email_otp_service._resend_key("user", "bind", "new@example.com")
    )
    resent = await client.post(
        "/api/v1/users/me/identities/email/change/start",
        json={
            "email": "new@example.com",
            "challenge_id": start.json()["challenge_id"],
        },
    )
    assert resent.status_code == 200
    assert start.json()["challenge_id"] != resent.json()["challenge_id"]


@pytest.mark.asyncio
async def test_browser_email_login_rejects_admin_origin(flow):
    client, *_ = flow
    response = await client.post(
        "/api/v1/auth/email/start",
        headers={
            "Origin": "https://admin.example.com",
        },
        json={
            "email": "reader@example.com",
            "captcha_ticket": "a" * 32,
        },
    )
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_browser_email_login_requires_a_slider_ticket(flow):
    client, *_ = flow
    missing = await client.post(
        "/api/v1/auth/email/start",
        headers={"Origin": "http://user.test"},
        json={"email": "reader@example.com"},
    )
    assert missing.status_code == 422

    challenge_response = await client.post(
        "/api/v1/auth/captcha/slider/start",
        headers={"Origin": "http://user.test"},
        json={"purpose": "login", "email": "reader@example.com"},
    )
    assert challenge_response.status_code == 200
    challenge_id = challenge_response.json()["captcha_id"]
    stored = await cache.get_strict(
        slider_captcha_service._challenge_key(challenge_id)
    )
    target_x = int(stored["target_x"])
    target_y = int(stored["target_y"])
    start_x = int(stored["thumb_x"])
    verification = await client.post(
        "/api/v1/auth/captcha/slider/verify",
        headers={"Origin": "http://user.test"},
        json={
            "captcha_id": challenge_id,
            "x": target_x,
            "y": target_y,
            "trajectory": [
                {"x": start_x, "y": target_y, "t": 0},
                {"x": (start_x + target_x) // 2, "y": target_y, "t": 250},
                {"x": target_x, "y": target_y, "t": 610},
            ],
        },
    )
    assert verification.status_code == 200, verification.json()
    ticket = verification.json()["ticket"]

    started = await client.post(
        "/api/v1/auth/email/start",
        headers={"Origin": "http://user.test"},
        json={
            "email": "reader@example.com",
            "captcha_ticket": ticket,
            "accepted_terms": True,
            "agreement_version": settings.USER_AGREEMENT_VERSION,
            "privacy_version": settings.PRIVACY_POLICY_VERSION,
        },
    )
    assert started.status_code == 200
    assert len(started.json()["challenge_id"]) == 32


@pytest.mark.asyncio
async def test_miniprogram_email_login_is_rejected(flow):
    client, *_ = flow

    started = await client.post(
        "/api/v1/auth/email/start",
        json={
            "email": "reader@example.com",
            "client": "miniprogram",
            "accepted_terms": True,
            "agreement_version": settings.USER_AGREEMENT_VERSION,
            "privacy_version": settings.PRIVACY_POLICY_VERSION,
        },
    )
    assert started.status_code == 422

    verified = await client.post(
        "/api/v1/auth/email/verify",
        json={
            "challenge_id": "x" * 32,
            "code": "123456",
            "client": "miniprogram",
        },
    )
    assert verified.status_code == 422
