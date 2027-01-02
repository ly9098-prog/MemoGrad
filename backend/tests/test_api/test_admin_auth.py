from datetime import datetime
from unittest.mock import AsyncMock, MagicMock

import jwt
import pytest
from fastapi import HTTPException
from fastapi import Response as FastAPIResponse
from fastapi.testclient import TestClient

from app.api.v1 import admin_auth
from app.core import admin_security
from app.core.admin_security import (
    REFRESH_COOKIE_KEY,
    AdminPrincipal,
    PasswordPolicyError,
    create_admin_token,
    delete_refresh_cookie,
    get_current_admin,
    get_current_admin_any_scope,
    hash_admin_password,
    set_refresh_cookie,
)
from app.core.config import settings
from app.core.database import get_db
from app.main import app
from app.models.admin import AdminUser, Role

client = TestClient(app)


class _FakeDb:
    def __init__(self):
        self.commit = AsyncMock()
        self.add = MagicMock()


async def _override_db():
    yield _FakeDb()


def _role():
    return Role(id=1, name="super_admin", display_name="超级管理员", is_system=True)


def _admin_user(password="old-password"):
    return AdminUser(
        id=1,
        username="admin",
        password_hash=hash_admin_password(password),
        display_name="Admin",
        email="admin@example.com",
        is_active=True,
        role_id=1,
        created_at=datetime(2024, 3, 12),
    )


def test_admin_login_success(monkeypatch):
    user = _admin_user()
    role = _role()
    permissions = ["dashboard:read"]
    token = create_admin_token(user)
    refresh_token = "refresh-token"

    monkeypatch.setattr(admin_auth, "authenticate_admin", AsyncMock(return_value=user))
    monkeypatch.setattr(admin_auth, "build_admin_login_response", AsyncMock(return_value=(token, refresh_token, user, role, permissions)))
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.post("/api/admin/v1/auth/login", json={"username": "admin", "password": "old-password"})
    finally:
        app.dependency_overrides.pop(get_db, None)

    assert resp.status_code == 200
    data = resp.json()
    assert data["access_token"] == token
    assert data["token_type"] == "bearer"
    assert data["user"]["username"] == "admin"
    assert data["user"]["created_at"] == "2024-03-12T00:00:00Z"
    assert data["role"]["name"] == "super_admin"
    assert data["permissions"] == permissions
    assert resp.cookies.get("admin_refresh_token") == refresh_token
    assert user.last_login_at is not None
    assert user.last_login_ip == "testclient"


def test_admin_login_failure_returns_401(monkeypatch):
    monkeypatch.setattr(admin_auth, "authenticate_admin", AsyncMock(side_effect=ValueError("用户名或密码错误")))
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.post("/api/admin/v1/auth/login", json={"username": "admin", "password": "wrong-password"})
    finally:
        app.dependency_overrides.pop(get_db, None)

    assert resp.status_code == 401
    error = resp.json()["error"]
    assert error["code"] == "HTTP_401"
    assert error["retryable"] is False
    assert "用户名或密码错误" not in str(resp.json())


def test_admin_me_rejects_app_token():
    from app.core.security import create_token

    token = create_token(1)

    resp = client.get("/api/admin/v1/auth/me", headers={"Authorization": f"Bearer {token}"})

    assert resp.status_code == 401


@pytest.mark.parametrize("operation", ["login", "recover"])
def test_admin_email_rejects_oversized_normalized_address(operation):
    email = "x@" + ".".join(["例" * 20] * 5) + ".com"
    assert len(email) < 128
    app.dependency_overrides[get_db] = _override_db
    payload = {"email": email, "captcha_ticket": "a" * 32}
    try:
        response = client.post(
            f"/api/admin/v1/auth/email/{operation}/start", json=payload
        )
    finally:
        app.dependency_overrides.pop(get_db, None)
    assert response.status_code == 422
    assert "captcha_ticket" not in str(response.json())


def test_admin_email_login_requires_slider_ticket():
    response = client.post(
        "/api/admin/v1/auth/email/login/start",
        json={"email": "admin@example.com"},
    )
    assert response.status_code == 422


def test_admin_email_login_consumes_slider_ticket_once(monkeypatch):
    import asyncio

    from app.core.cache import cache
    from app.services import (
        admin_email_auth_service,
        email_otp_service,
        slider_captcha_service,
    )

    monkeypatch.setattr(cache, "_enabled", False)
    delivery = AsyncMock()
    monkeypatch.setattr(email_otp_service, "send_auth_email", delivery)
    monkeypatch.setattr(
        admin_email_auth_service, "find_active_admin_by_email", AsyncMock(return_value=None)
    )
    app.dependency_overrides[get_db] = _override_db
    try:
        issued = client.post(
            "/api/admin/v1/auth/captcha/slider/start",
            json={"purpose": "login", "email": "admin@example.com"},
        )
        assert issued.status_code == 200
        challenge_id = issued.json()["captcha_id"]
        challenge = asyncio.run(cache.get_strict(slider_captcha_service._challenge_key(challenge_id)))
        target_x = challenge["target_x"]
        target_y = challenge["target_y"]
        start_x = challenge["thumb_x"]
        verified = client.post("/api/admin/v1/auth/captcha/slider/verify", json={
            "captcha_id": challenge_id,
            "x": target_x,
            "y": target_y,
            "trajectory": [
                {"x": start_x, "y": target_y, "t": 0},
                {"x": target_x, "y": target_y, "t": 400},
            ],
        })
        assert verified.status_code == 200
        payload = {"email": "admin@example.com", "captcha_ticket": verified.json()["ticket"]}
        assert client.post("/api/admin/v1/auth/email/login/start", json=payload).status_code == 200
        assert client.post("/api/admin/v1/auth/email/login/start", json=payload).status_code == 400
        assert delivery.await_count == 1
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_admin_email_activation_requires_a_fresh_slider_ticket(monkeypatch):
    import asyncio

    from app.core.cache import cache
    from app.services import (
        admin_email_auth_service,
        email_otp_service,
        slider_captcha_service,
    )

    current_admin = AdminPrincipal(
        _admin_user(password="old-password"),
        {"jti": "token-id", "exp": 4102444800},
    )

    async def override_current_admin():
        return current_admin

    monkeypatch.setattr(cache, "_enabled", False)
    delivery = AsyncMock()
    monkeypatch.setattr(email_otp_service, "send_auth_email", delivery)
    monkeypatch.setattr(
        admin_email_auth_service,
        "validate_admin_email_available",
        AsyncMock(return_value="verified@example.com"),
    )
    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[admin_auth.get_current_admin] = override_current_admin
    try:
        missing_ticket = client.post(
            "/api/admin/v1/auth/email/activate/start",
            json={
                "email": "verified@example.com",
                "current_password": "old-password",
            },
        )
        assert missing_ticket.status_code == 422

        issued = client.post(
            "/api/admin/v1/auth/captcha/slider/start",
            json={"purpose": "activate", "email": "verified@example.com"},
        )
        assert issued.status_code == 200
        challenge_id = issued.json()["captcha_id"]
        challenge = asyncio.run(
            cache.get_strict(slider_captcha_service._challenge_key(challenge_id))
        )
        target_x = challenge["target_x"]
        target_y = challenge["target_y"]
        start_x = challenge["thumb_x"]
        verified = client.post(
            "/api/admin/v1/auth/captcha/slider/verify",
            json={
                "captcha_id": challenge_id,
                "x": target_x,
                "y": target_y,
                "trajectory": [
                    {"x": start_x, "y": target_y, "t": 0},
                    {"x": target_x, "y": target_y, "t": 400},
                ],
            },
        )
        assert verified.status_code == 200
        payload = {
            "email": "verified@example.com",
            "current_password": "old-password",
            "captcha_ticket": verified.json()["ticket"],
        }
        started = client.post(
            "/api/admin/v1/auth/email/activate/start", json=payload
        )
        assert started.status_code == 200
        assert delivery.await_count == 1

        replay = client.post(
            "/api/admin/v1/auth/email/activate/start", json=payload
        )
        assert replay.status_code == 400
    finally:
        app.dependency_overrides.pop(admin_auth.get_current_admin, None)
        app.dependency_overrides.pop(get_db, None)


def test_admin_email_recovery_requires_and_consumes_slider_ticket(monkeypatch):
    import asyncio

    from app.core.cache import cache
    from app.services import (
        admin_email_auth_service,
        email_otp_service,
        slider_captcha_service,
    )

    monkeypatch.setattr(cache, "_enabled", False)
    monkeypatch.setattr(
        admin_email_auth_service,
        "find_active_admin_by_email",
        AsyncMock(return_value=None),
    )
    delivery = AsyncMock()
    monkeypatch.setattr(email_otp_service, "send_auth_email", delivery)
    app.dependency_overrides[get_db] = _override_db
    try:
        missing_ticket = client.post(
            "/api/admin/v1/auth/email/recover/start",
            json={"email": "admin@example.com"},
        )
        assert missing_ticket.status_code == 422

        issued = client.post(
            "/api/admin/v1/auth/captcha/slider/start",
            json={"purpose": "recover", "email": "admin@example.com"},
        )
        assert issued.status_code == 200
        challenge_id = issued.json()["captcha_id"]
        challenge = asyncio.run(
            cache.get_strict(slider_captcha_service._challenge_key(challenge_id))
        )
        target_x = challenge["target_x"]
        target_y = challenge["target_y"]
        start_x = challenge["thumb_x"]
        verified = client.post(
            "/api/admin/v1/auth/captcha/slider/verify",
            json={
                "captcha_id": challenge_id,
                "x": target_x,
                "y": target_y,
                "trajectory": [
                    {"x": start_x, "y": target_y, "t": 0},
                    {"x": target_x, "y": target_y, "t": 400},
                ],
            },
        )
        assert verified.status_code == 200
        payload = {
            "email": "admin@example.com",
            "captcha_ticket": verified.json()["ticket"],
        }
        started = client.post(
            "/api/admin/v1/auth/email/recover/start", json=payload
        )
        assert started.status_code == 200
        replay = client.post(
            "/api/admin/v1/auth/email/recover/start", json=payload
        )
        assert replay.status_code == 400
        assert delivery.await_count == 1
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_restricted_admin_token_is_only_accepted_by_all_scope_dependency():
    import asyncio

    from fastapi.security import HTTPAuthorizationCredentials

    user = _admin_user()
    user.must_change_password = True
    token = create_admin_token(user)
    credentials = HTTPAuthorizationCredentials(
        scheme="Bearer", credentials=token
    )

    class _Db:
        async def execute(self, _statement):
            return type(
                "Result",
                (),
                {"scalar_one_or_none": lambda self: user},
            )()

    with pytest.raises(HTTPException) as exc:
        asyncio.run(get_current_admin(credentials, _Db()))
    assert exc.value.status_code == 403
    principal = asyncio.run(get_current_admin_any_scope(credentials, _Db()))
    assert principal.user is user


def test_admin_me_returns_current_admin(monkeypatch):
    user = _admin_user()
    role = _role()
    permissions = ["dashboard:read"]

    async def override_current_admin():
        return AdminPrincipal(user, {"jti": "token-id", "exp": 4102444800})

    monkeypatch.setattr(admin_auth, "get_admin_me_response", AsyncMock(return_value={"user": user, "role": role, "permissions": permissions}))
    app.dependency_overrides[admin_auth.get_current_admin_any_scope] = override_current_admin
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.get("/api/admin/v1/auth/me")
    finally:
        app.dependency_overrides.pop(admin_auth.get_current_admin_any_scope, None)
        app.dependency_overrides.pop(get_db, None)

    assert resp.status_code == 200
    assert resp.json()["user"]["username"] == "admin"
    assert resp.json()["role"]["name"] == "super_admin"
    assert resp.json()["permissions"] == permissions


def test_admin_logout_blacklists_token(monkeypatch):
    user = _admin_user()
    payload = {"jti": "token-id", "exp": 4102444800}
    blacklist = AsyncMock()

    async def override_current_admin():
        return AdminPrincipal(user, payload)

    monkeypatch.setattr(admin_auth, "blacklist_admin_token", blacklist)
    app.dependency_overrides[admin_auth.get_current_admin_optional] = override_current_admin
    try:
        resp = client.post("/api/admin/v1/auth/logout")
    finally:
        app.dependency_overrides.pop(admin_auth.get_current_admin_optional, None)

    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}
    blacklist.assert_awaited_once_with("token-id", 4102444800)


def test_admin_change_password_success(monkeypatch):
    user = _admin_user()
    change_password = AsyncMock()

    async def override_current_admin():
        return AdminPrincipal(user, {"jti": "token-id", "exp": 4102444800})

    monkeypatch.setattr(admin_auth, "change_admin_password", change_password)
    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[admin_auth.get_current_admin_any_scope] = override_current_admin
    try:
        resp = client.post(
            "/api/admin/v1/auth/change-password",
            json={"old_password": "old-password", "new_password": "new-password"},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(admin_auth.get_current_admin_any_scope, None)

    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}
    change_password.assert_awaited_once()


def test_change_password_invalid_current_credential_returns_400(monkeypatch):
    async def override_current_admin():
        return AdminPrincipal(_admin_user(), {"jti": "token-id", "exp": 4102444800})

    change = AsyncMock(side_effect=ValueError("用户名或密码错误"))
    monkeypatch.setattr(admin_auth, "change_admin_password", change)
    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_admin_any_scope] = override_current_admin
    try:
        resp = client.post(
            "/api/admin/v1/auth/change-password",
            json={"old_password": "incorrect", "new_password": "new-credential"},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_current_admin_any_scope, None)

    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == "HTTP_400"
    assert resp.json()["error"]["retryable"] is False
    assert "set-cookie" not in resp.headers
    change.assert_awaited_once()


def test_change_password_expired_bearer_still_returns_401(monkeypatch):
    payload = jwt.decode(create_admin_token(_admin_user()), options={"verify_signature": False})
    payload.update(iat=0, exp=1)
    expired_token = jwt.encode(payload, admin_security._admin_jwt_secret(), algorithm="HS256")
    change = AsyncMock()
    monkeypatch.setattr(admin_auth, "change_admin_password", change)
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.post(
            "/api/admin/v1/auth/change-password",
            headers={"Authorization": f"Bearer {expired_token}"},
            json={"old_password": "old-credential", "new_password": "new-credential"},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)

    assert resp.status_code == 401
    assert "set-cookie" not in resp.headers
    change.assert_not_awaited()


# ── Cookie helper tests ──


def test_set_refresh_cookie_uses_consistent_attributes(monkeypatch):
    """set_refresh_cookie always produces HttpOnly + correct SameSite + matching Secure per env."""
    monkeypatch.setattr(settings, "APP_ENV", "development")
    response = FastAPIResponse()

    set_refresh_cookie(response, "test-token-value")

    header = response.headers.get("set-cookie", "")
    assert "admin_refresh_token=test-token-value" in header
    assert "HttpOnly" in header
    assert "Path=/api/admin/v1/auth" in header
    assert "Max-Age=" in header
    # Explicitly run the development branch independent of the local .env
    assert "Secure" not in header or "Secure=false" in header
    # dev env → SameSite=lax
    assert "SameSite=lax" in header


def test_set_refresh_cookie_lax_for_http(monkeypatch):
    """SameSite=Lax when secure=False (local HTTP)."""
    monkeypatch.setattr(settings, "APP_ENV", "development")
    response = FastAPIResponse()
    request = MagicMock()
    request.url.scheme = "http"

    set_refresh_cookie(response, "test", request=request)
    header = response.headers.get("set-cookie", "")
    assert "Secure" not in header
    assert "SameSite=lax" in header


def test_set_refresh_cookie_is_lax_for_https():
    """SameSite=Lax + Secure when request is HTTPS."""
    response = FastAPIResponse()
    request = MagicMock()
    request.url.scheme = "https"

    set_refresh_cookie(response, "test", request=request)
    header = response.headers.get("set-cookie", "")
    assert "Secure" in header
    assert "SameSite=lax" in header


def test_set_refresh_cookie_x_forwarded_proto():
    """Secure=true when X-Forwarded-Proto: https is set (nginx proxy)."""
    response = FastAPIResponse()
    request = MagicMock()
    request.url.scheme = "http"  # backend sees HTTP from nginx proxy
    request.headers = {"x-forwarded-proto": "https"}

    set_refresh_cookie(response, "test", request=request)
    header = response.headers.get("set-cookie", "")
    assert "Secure" in header
    assert "SameSite=lax" in header


def test_set_refresh_cookie_x_forwarded_proto_http(monkeypatch):
    """Secure=false when X-Forwarded-Proto is http."""
    monkeypatch.setattr(settings, "APP_ENV", "development")
    response = FastAPIResponse()
    request = MagicMock()
    request.url.scheme = "http"
    request.headers = {"x-forwarded-proto": "http"}

    set_refresh_cookie(response, "test", request=request)
    header = response.headers.get("set-cookie", "")
    assert "Secure" not in header
    assert "SameSite=lax" in header


def test_delete_refresh_cookie_matches_set_attributes():
    """delete_refresh_cookie sends matching HttpOnly / SameSite / Path."""
    response = FastAPIResponse()

    delete_refresh_cookie(response)

    header = response.headers.get("set-cookie", "")
    assert REFRESH_COOKIE_KEY in header
    assert "HttpOnly" in header
    assert "Path=/api/admin/v1/auth" in header
    assert "Max-Age=0" in header


def test_refresh_cookie_secure_in_production_env(monkeypatch):
    """When no request is given and APP_ENV=production, Secure=true."""
    monkeypatch.setattr(settings, "APP_ENV", "production")
    response = FastAPIResponse()

    set_refresh_cookie(response, "prod-token")

    header = response.headers.get("set-cookie", "")
    assert REFRESH_COOKIE_KEY in header
    assert "Secure" in header
    assert "HttpOnly" in header


def test_refresh_cookie_not_secure_in_development_env(monkeypatch):
    """When no request is given and APP_ENV=development, Secure=false."""
    monkeypatch.setattr(settings, "APP_ENV", "development")
    response = FastAPIResponse()

    set_refresh_cookie(response, "dev-token")

    header = response.headers.get("set-cookie", "")
    assert REFRESH_COOKIE_KEY in header
    assert "Secure" not in header or "Secure=false" in header
    assert "HttpOnly" in header


# ── Login sets refresh cookie ──


def test_admin_login_sets_refresh_cookie(monkeypatch):
    """Login response includes properly configured refresh cookie."""
    user = _admin_user()
    role = _role()
    permissions = ["dashboard:read"]
    token = create_admin_token(user)
    refresh_token = "test-refresh-token"

    monkeypatch.setattr(admin_auth, "authenticate_admin", AsyncMock(return_value=user))
    monkeypatch.setattr(admin_auth, "build_admin_login_response", AsyncMock(return_value=(token, refresh_token, user, role, permissions)))
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.post("/api/admin/v1/auth/login", json={"username": "admin", "password": "old-password"})
    finally:
        app.dependency_overrides.pop(get_db, None)

    assert resp.status_code == 200
    cookie_header = resp.headers.get("set-cookie", "")
    assert "admin_refresh_token=test-refresh-token" in cookie_header
    assert "HttpOnly" in cookie_header
    assert "Path=/api/admin/v1/auth" in cookie_header


# ── Refresh sets cookie ──


@pytest.mark.parametrize("intent", [None, "restore"])
def test_admin_refresh_returns_token(monkeypatch, intent):
    """Refresh endpoint reads cookie and returns new access token + re-sets cookie."""
    user = _admin_user()
    role = _role()
    permissions = ["dashboard:read"]
    token = create_admin_token(user)

    monkeypatch.setattr(admin_auth, "consume_admin_refresh_token", AsyncMock(return_value=user))
    monkeypatch.setattr(admin_auth, "build_admin_login_response", AsyncMock(return_value=(token, "new-refresh-token", user, role, permissions)))
    monkeypatch.setattr(admin_auth, "decode_admin_refresh_token", MagicMock(return_value={"sub": "1", "type": "admin_refresh"}))

    app.dependency_overrides[get_db] = _override_db
    try:
        refresh_client = TestClient(app)
        refresh_client.cookies.set(
            REFRESH_COOKIE_KEY, "valid-refresh-token", path="/api/admin/v1/auth"
        )
        resp = refresh_client.post(
            "/api/admin/v1/auth/refresh",
            headers={"X-Session-Intent": intent} if intent else {},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)

    assert resp.status_code == 200
    data = resp.json()
    assert data["access_token"] == token
    assert resp.headers["cache-control"] == "no-store"
    # Response should also set a refresh cookie
    cookie_header = resp.headers.get("set-cookie", "")
    assert REFRESH_COOKIE_KEY in cookie_header
    assert "HttpOnly" in cookie_header
    assert "Path=/api/admin/v1/auth" in cookie_header


def test_admin_refresh_missing_cookie_returns_401():
    """Refresh without cookie returns 401."""
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.post("/api/admin/v1/auth/refresh")
    finally:
        app.dependency_overrides.pop(get_db, None)

    assert resp.status_code == 401


def test_admin_anonymous_restore_returns_empty_uncacheable_response(monkeypatch):
    decode = MagicMock()
    monkeypatch.setattr(admin_auth, "decode_admin_refresh_token", decode)
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = TestClient(app).post(
            "/api/admin/v1/auth/refresh", headers={"X-Session-Intent": "restore"},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)
    assert resp.status_code == 204
    assert resp.content == b""
    assert resp.headers["cache-control"] == "no-store"
    decode.assert_not_called()


@pytest.mark.parametrize("intent", [None, "restore"])
def test_admin_refresh_invalid_token_returns_401(monkeypatch, intent):
    """Refresh with invalid/expired token returns 401."""
    monkeypatch.setattr(admin_auth, "decode_admin_refresh_token", MagicMock(side_effect=HTTPException(status_code=401, detail="Invalid or expired token")))

    app.dependency_overrides[get_db] = _override_db
    try:
        refresh_client = TestClient(app)
        refresh_client.cookies.set(
            REFRESH_COOKIE_KEY, "garbage-token", domain="testserver.local", path="/api/admin/v1/auth"
        )
        resp = refresh_client.post(
            "/api/admin/v1/auth/refresh",
            headers={"X-Session-Intent": intent} if intent else {},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)

    assert resp.status_code == 401
    assert resp.headers["cache-control"] == "no-store"
    assert "set-cookie" not in resp.headers
    assert refresh_client.cookies.get(REFRESH_COOKIE_KEY) == "garbage-token"


@pytest.mark.parametrize("failure_stage", ["decode", "consume"])
def test_admin_late_refresh_failure_preserves_new_cookie(monkeypatch, failure_stage):
    user = _admin_user()
    payload = {"sub": "1", "type": "admin_refresh"}
    rejected = HTTPException(status_code=401, detail="Invalid or expired token")
    decode = MagicMock(return_value=payload)
    consume = AsyncMock(return_value=user)
    if failure_stage == "decode":
        decode.side_effect = [payload, rejected, payload]
    else:
        consume.side_effect = [user, rejected, user]
    monkeypatch.setattr(admin_auth, "decode_admin_refresh_token", decode)
    monkeypatch.setattr(admin_auth, "consume_admin_refresh_token", consume)
    monkeypatch.setattr(admin_auth, "build_admin_login_response", AsyncMock(
        return_value=(create_admin_token(user), "rotated-session", user, _role(), []),
    ))
    app.dependency_overrides[get_db] = _override_db
    try:
        browser = TestClient(app, base_url="https://testserver")
        browser.cookies.set(REFRESH_COOKIE_KEY, "original-session", domain="testserver.local", path="/api/admin/v1/auth")
        success = browser.post("/api/admin/v1/auth/refresh")
        assert success.status_code == 200
        assert browser.cookies.get(REFRESH_COOKIE_KEY) == "rotated-session"
        late = browser.post(
            "/api/admin/v1/auth/refresh",
            headers={"Cookie": f"{REFRESH_COOKIE_KEY}=original-session"},
        )
        assert late.status_code == 401
        assert "set-cookie" not in late.headers
        assert browser.cookies.get(REFRESH_COOKIE_KEY) == "rotated-session"
        restored = browser.post("/api/admin/v1/auth/refresh", headers={"X-Session-Intent": "restore"})
        assert restored.status_code == 200
        assert decode.call_args.args[0] == "rotated-session"
    finally:
        app.dependency_overrides.pop(get_db, None)


# ── Logout deletes cookie ──


def test_admin_restore_rejects_an_untrusted_browser_origin(monkeypatch):
    monkeypatch.setattr(settings, "ADMIN_WEB_BASE_URL", "https://admin.test")
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = TestClient(app).post(
            "/api/admin/v1/auth/refresh",
            headers={"X-Session-Intent": "restore", "Origin": "https://untrusted.test"},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)
    assert resp.status_code == 403


def test_admin_temporary_refresh_failure_does_not_delete_cookie(monkeypatch):
    monkeypatch.setattr(admin_auth, "decode_admin_refresh_token", MagicMock(return_value={}))
    monkeypatch.setattr(admin_auth, "consume_admin_refresh_token", AsyncMock(
        side_effect=HTTPException(status_code=503, detail="Authentication service unavailable"),
    ))
    app.dependency_overrides[get_db] = _override_db
    try:
        refresh_client = TestClient(app)
        refresh_client.cookies.set(REFRESH_COOKIE_KEY, "existing-session", domain="testserver.local", path="/api/admin/v1/auth")
        resp = refresh_client.post("/api/admin/v1/auth/refresh", headers={"X-Session-Intent": "restore"})
    finally:
        app.dependency_overrides.pop(get_db, None)
    assert resp.status_code == 503
    assert "set-cookie" not in resp.headers
    assert refresh_client.cookies.get(REFRESH_COOKIE_KEY) == "existing-session"


def test_admin_logout_deletes_refresh_cookie(monkeypatch):
    """Logout response sends cookie deletion with matching path."""
    user = _admin_user()
    payload = {"jti": "token-id", "exp": 4102444800}
    blacklist = AsyncMock()

    async def override_current_admin():
        return AdminPrincipal(user, payload)

    monkeypatch.setattr(admin_auth, "blacklist_admin_token", blacklist)
    app.dependency_overrides[admin_auth.get_current_admin_optional] = override_current_admin
    try:
        resp = client.post("/api/admin/v1/auth/logout")
    finally:
        app.dependency_overrides.pop(admin_auth.get_current_admin_optional, None)

    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}
    blacklist.assert_awaited_once_with("token-id", 4102444800)

    cookie_header = resp.headers.get("set-cookie", "")
    assert REFRESH_COOKIE_KEY in cookie_header
    assert "Max-Age=0" in cookie_header
    assert "Path=/api/admin/v1/auth" in cookie_header


def test_admin_logout_revokes_cookie_without_access_token(monkeypatch):
    """Logout cannot depend on a live access token (2h vs 7d cookie)."""
    blacklist = AsyncMock()
    monkeypatch.setattr(admin_auth, "blacklist_admin_token", blacklist)
    monkeypatch.setattr(
        admin_auth,
        "decode_admin_refresh_token",
        MagicMock(return_value={"jti": "refresh-id", "exp": 4102444800}),
    )
    app.dependency_overrides[get_db] = _override_db
    logout_client = TestClient(app)
    logout_client.cookies.set(
        REFRESH_COOKIE_KEY, "valid-refresh-token", path="/api/admin/v1/auth"
    )
    try:
        resp = logout_client.post("/api/admin/v1/auth/logout")
    finally:
        logout_client.cookies.clear()
        app.dependency_overrides.pop(get_db, None)

    assert resp.status_code == 200
    blacklist.assert_awaited_once_with("refresh-id", 4102444800)
    cookie_header = resp.headers.get("set-cookie", "")
    assert REFRESH_COOKIE_KEY in cookie_header
    assert "Max-Age=0" in cookie_header


def test_login_rejects_oversized_password_uniformly():
    """The >72-byte request must not distinguish existing from unknown users."""
    app.dependency_overrides[get_db] = _override_db
    try:
        known = client.post(
            "/api/admin/v1/auth/login",
            json={"username": "admin", "password": "A" * 73},
        )
        missing = client.post(
            "/api/admin/v1/auth/login",
            json={"username": "definitely-not-an-admin", "password": "A" * 73},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)

    assert known.status_code == 422
    assert missing.status_code == 422


# ── Bootstrap simulation: refresh after losing in-memory token ──


def test_admin_bootstrap_refresh_after_token_loss(monkeypatch):
    """Simulate page refresh: lost in-memory token, refresh via cookie recovers session."""
    user = _admin_user()
    role = _role()
    permissions = ["dashboard:read"]
    token = create_admin_token(user)

    monkeypatch.setattr(admin_auth, "consume_admin_refresh_token", AsyncMock(return_value=user))
    monkeypatch.setattr(admin_auth, "build_admin_login_response", AsyncMock(return_value=(token, "new-refresh-token", user, role, permissions)))
    monkeypatch.setattr(admin_auth, "decode_admin_refresh_token", MagicMock(return_value={"sub": "1", "type": "admin_refresh"}))

    app.dependency_overrides[get_db] = _override_db
    try:
        # No Authorization header (simulates lost in-memory token).
        # Only the refresh cookie is present.
        refresh_client = TestClient(app)
        refresh_client.cookies.set(
            REFRESH_COOKIE_KEY, "valid-refresh-token", path="/api/admin/v1/auth"
        )
        resp = refresh_client.post("/api/admin/v1/auth/refresh")
    finally:
        app.dependency_overrides.pop(get_db, None)

    assert resp.status_code == 200
    data = resp.json()
    assert data["access_token"] == token
    assert data["role"]["name"] == "super_admin"


# ── 登录限流与账号 DoS 防护 ──


def _ip_rate_key(username: str = "admin") -> str:
    import hashlib

    identity = f"testclient|{username.strip()}"
    return "admin:login:fail:" + hashlib.sha256(identity.encode("utf-8")).hexdigest()


def test_login_failures_do_not_globally_lock_the_account(monkeypatch):
    """Failures from one source must not deny service to the real owner.

    Account-wide hard lockout is an unauthenticated DoS primitive: five bad
    passwords from any IP would block the administrator everywhere.  The
    per-IP+username throttle stays, and a correct login from another source
    must still succeed.
    """
    import asyncio

    from app.core.cache import cache

    authenticate = AsyncMock(side_effect=ValueError("用户名或密码错误"))
    monkeypatch.setattr(admin_auth, "authenticate_admin", authenticate)
    app.dependency_overrides[get_db] = _override_db
    try:
        for _ in range(settings.ADMIN_LOGIN_MAX_FAILURES):
            response = client.post(
                "/api/admin/v1/auth/login",
                json={"username": "admin", "password": "wrong"},
            )
            assert response.status_code == 401
        blocked = client.post(
            "/api/admin/v1/auth/login",
            json={"username": "admin", "password": "wrong"},
        )
        assert blocked.status_code == 429

        user = _admin_user()
        token = create_admin_token(user)
        monkeypatch.setattr(
            admin_auth,
            "authenticate_admin",
            AsyncMock(return_value=user),
        )
        monkeypatch.setattr(
            admin_auth,
            "build_admin_login_response",
            AsyncMock(return_value=(token, "refresh", user, _role(), ["dashboard:read"])),
        )
        class SourceOverride:
            async def __call__(self, scope, receive, send):
                scope = {**scope, "client": ("198.51.100.7", 50000)}
                await app(scope, receive, send)

        other_source = TestClient(SourceOverride())
        allowed = other_source.post(
            "/api/admin/v1/auth/login",
            json={"username": "admin", "password": "right"},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)
        asyncio.run(cache.delete_strict(_ip_rate_key("admin")))
        asyncio.run(cache.delete_strict(admin_auth._account_fail_key("admin")))

    assert allowed.status_code == 200


def test_account_delay_grows_and_saturates():
    """Account-level throttling adds latency, never a denial."""
    threshold = settings.ADMIN_LOGIN_MAX_FAILURES

    assert admin_auth._account_login_delay(0) == 0.0
    assert admin_auth._account_login_delay(threshold - 1) == 0.0
    first = admin_auth._account_login_delay(threshold)
    second = admin_auth._account_login_delay(threshold + 1)
    assert 0 < first < second
    assert admin_auth._account_login_delay(10_000) == admin_auth._ACCOUNT_DELAY_MAX_SEC
    # The reserved CAPTCHA seam saturates the delay instead of denying.
    assert admin_auth._account_captcha_required(threshold * 2)
    assert not admin_auth._account_captcha_required(threshold * 2 - 1)


def test_account_delay_is_charged_only_to_rejected_attempts(monkeypatch):
    """Spraying pays the latency; a correct login never waits on it.

    The delay used to run before verification, so every attempt against a
    sprayed account was slowed - including the real owner's correct login -
    while a proxy pool still got roughly one guess per two seconds. Charging it
    after a rejection keeps the cost on the guesser.
    """
    import asyncio

    from app.core.cache import cache

    threshold = settings.ADMIN_LOGIN_MAX_FAILURES
    monkeypatch.setattr(
        admin_auth,
        "authenticate_admin",
        AsyncMock(side_effect=ValueError("用户名或密码错误")),
    )
    sleeps: list[float] = []

    async def record_sleep(seconds):
        sleeps.append(seconds)

    monkeypatch.setattr(admin_auth.asyncio, "sleep", record_sleep)
    app.dependency_overrides[get_db] = _override_db
    try:
        # Below the budget each rejection is free: the delay must not tax
        # ordinary mistyped passwords.
        for _ in range(threshold - 1):
            client.post(
                "/api/admin/v1/auth/login",
                json={"username": "admin", "password": "wrong"},
            )
        assert sleeps == []

        reaching = client.post(
            "/api/admin/v1/auth/login",
            json={"username": "admin", "password": "wrong"},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)
        asyncio.run(cache.delete_strict(_ip_rate_key("admin")))
        asyncio.run(cache.delete_strict(admin_auth._account_fail_key("admin")))

    assert reaching.status_code == 401
    assert len(sleeps) == 1
    assert 0 < sleeps[0] <= admin_auth._ACCOUNT_DELAY_MAX_SEC


def test_correct_login_pays_no_account_delay(monkeypatch):
    """An over-budget account still logs in immediately with the right password."""
    import asyncio

    from app.core.cache import cache

    threshold = settings.ADMIN_LOGIN_MAX_FAILURES
    monkeypatch.setattr(
        admin_auth,
        "authenticate_admin",
        AsyncMock(side_effect=ValueError("用户名或密码错误")),
    )
    sleeps: list[float] = []

    async def record_sleep(seconds):
        sleeps.append(seconds)

    monkeypatch.setattr(admin_auth.asyncio, "sleep", record_sleep)
    app.dependency_overrides[get_db] = _override_db
    try:
        # Someone else burned the account budget from another source.
        for _ in range(threshold + 2):
            client.post(
                "/api/admin/v1/auth/login",
                json={"username": "admin", "password": "wrong"},
            )
        sleeps.clear()

        user = _admin_user()
        monkeypatch.setattr(
            admin_auth, "authenticate_admin", AsyncMock(return_value=user)
        )
        monkeypatch.setattr(
            admin_auth,
            "build_admin_login_response",
            AsyncMock(
                return_value=(
                    create_admin_token(user),
                    "refresh",
                    user,
                    _role(),
                    ["dashboard:read"],
                )
            ),
        )

        class SourceOverride:
            async def __call__(self, scope, receive, send):
                scope = {**scope, "client": ("198.51.100.8", 50000)}
                await app(scope, receive, send)

        allowed = TestClient(SourceOverride()).post(
            "/api/admin/v1/auth/login",
            json={"username": "admin", "password": "right"},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)
        asyncio.run(cache.delete_strict(_ip_rate_key("admin")))
        asyncio.run(cache.delete_strict(admin_auth._account_fail_key("admin")))

    assert allowed.status_code == 200
    assert sleeps == []


def test_login_failure_burst_is_reported(monkeypatch):
    """Cross-IP failure bursts are alerted once instead of hard-locking."""
    monkeypatch.setattr(
        admin_auth,
        "authenticate_admin",
        AsyncMock(side_effect=ValueError("用户名或密码错误")),
    )
    report = AsyncMock()
    monkeypatch.setattr(admin_auth, "_report_login_failure_burst", report)
    app.dependency_overrides[get_db] = _override_db
    try:
        for _ in range(settings.ADMIN_LOGIN_MAX_FAILURES):
            client.post(
                "/api/admin/v1/auth/login",
                json={"username": "admin", "password": "wrong"},
            )
    finally:
        app.dependency_overrides.pop(get_db, None)

    report.assert_awaited_once()


# ── 密码策略 ──


def test_change_password_weak_password_returns_400(monkeypatch):
    """PasswordPolicyError from the service is surfaced as 400, not 401."""

    async def override_current_admin():
        return AdminPrincipal(_admin_user(), {"jti": "token-id", "exp": 4102444800})

    async def _weak(*args, **kwargs):
        raise PasswordPolicyError("密码需包含大写字母")

    monkeypatch.setattr(admin_auth, "change_admin_password", _weak)
    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[admin_auth.get_current_admin_any_scope] = override_current_admin
    try:
        resp = client.post(
            "/api/admin/v1/auth/change-password",
            json={"old_password": "old-password", "new_password": "lowercasepassword12"},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(admin_auth.get_current_admin_any_scope, None)

    assert resp.status_code == 400
    error = resp.json()["error"]
    assert error["code"] == "HTTP_400"
    assert error["retryable"] is False
    assert "大写" not in str(resp.json())


