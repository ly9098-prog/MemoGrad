import asyncio
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1 import admin_wechat_binding, auth_wechat_web
from app.core.admin_security import (
    REFRESH_COOKIE_KEY,
    create_admin_refresh_token,
    create_admin_token,
    decode_admin_token,
    hash_admin_password,
    set_admin_user_nbf,
)
from app.core.cache import CacheUnavailableError, cache
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import read_user_nbf
from app.core.time_utils import utcnow
from app.models.admin import AdminUser, AuditLog, Role
from app.models.app_user_admin_binding import AppUserAdminBinding
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.services import admin_wechat_authorization as authorization
from app.services import wechat_oauth_service, wechat_union_service

PATH = "/api/admin/v1/auth/wechat-binding"
PASSWORD = "BindingTest123!"
PASSWORD_BODY = {"current_password": PASSWORD}


@pytest_asyncio.fixture
async def flow(tmp_path, monkeypatch):
    import app.models  # noqa: F401

    for key, value in {
        "APP_ENV": "test",
        "ADMIN_WEB_BASE_URL": "http://admin.test",
        "USER_WEB_BASE_URL": "http://user.test",
        "WECHAT_WEB_ENABLED": True,
        "WECHAT_WEB_APP_ID": "website-app",
        "WECHAT_WEB_APP_SECRET": "test-website",
        "WECHAT_APP_ID": "mini-app",
        "WECHAT_APP_SECRET": "test-mini",
        "WECHAT_OPEN_PLATFORM_NAMESPACE": "platform-test",
        "WECHAT_WEB_CALLBACK_URL": "http://user.test/api/v1/auth/wechat/callback",
    }.items():
        monkeypatch.setattr(settings, key, value)
    monkeypatch.setattr(cache, "_enabled", False)
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'admin-binding.db'}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def database():
        async with factory() as db:
            yield db

    app = FastAPI()
    app.include_router(admin_wechat_binding.router)
    app.include_router(auth_wechat_web.router)
    app.dependency_overrides[get_db] = database
    async with factory() as db:
        role = Role(name="editor", display_name="编辑")
        db.add(role)
        await db.flush()
        admin = AdminUser(
            username="binding-owner",
            role_id=role.id,
            password_hash=hash_admin_password(PASSWORD),
        )
        db.add(admin)
        await db.commit()
        user, _ = await wechat_union_service.resolve_verified_wechat(
            db,
            provider="wechat",
            app_id="mini-app",
            openid="original-mini",
            unionid="union-one",
            allow_register=True,
        )
        user.nickname = "原学习账号"
        db.add(
            RefreshToken(
                user_id=user.id,
                token_hash="test-refresh",
                expires_at=utcnow() + timedelta(days=1),
            )
        )
        await db.commit()

    async def exchange(code):
        return {"openid": "web-openid", "unionid": "union-one"}

    monkeypatch.setattr(wechat_oauth_service, "exchange_wechat_code", exchange)
    token = create_admin_token(admin)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://admin.test",
        headers={"Authorization": f"Bearer {token}"},
    ) as client:
        client.cookies.set(
            REFRESH_COOKIE_KEY,
            create_admin_refresh_token(admin),
            domain="admin.test",
            path="/api/admin/v1/auth",
        )
        yield client, factory, admin, user
    await engine.dispose()


async def start(client):
    response = await client.post(f"{PATH}/start", json=PASSWORD_BODY)
    assert response.status_code == 200, response.text
    state = parse_qs(urlsplit(response.json()["authorization_url"]).query)["state"][0]
    return state, response


async def proof(client):
    state, _ = await start(client)
    bridge = await client.get(
        "http://user.test/api/v1/auth/wechat/callback",
        params={"state": state, "code": "fixture"},
    )
    assert bridge.status_code == 303
    assert bridge.headers["location"].startswith(f"http://admin.test{PATH}/callback?")
    response = await client.get(bridge.headers["location"])
    assert response.status_code == 303
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["referrer-policy"] == "no-referrer"
    fragment = urlsplit(response.headers["location"]).fragment
    assert fragment.startswith("wechat-binding="), fragment
    return {"proof": fragment.split("=", 1)[1]}


@pytest.mark.asyncio
async def test_binding_requires_explicit_confirmation_and_preserves_learning_identity(
    flow,
):
    client, factory, admin, user = flow
    assert (await client.get(PATH)).json() == {"enabled": True, "account": None}
    pending = await proof(client)
    async with factory() as db:
        assert (
            await db.scalar(select(func.count()).select_from(AppUserAdminBinding)) == 0
        )
    preview = await client.post(f"{PATH}/preview", json=pending)
    assert preview.json() == {"id": user.id, "nickname": "原学习账号"}
    result = await client.post(f"{PATH}/complete", json=pending)
    assert result.status_code == 200, result.text
    assert result.json()["id"] == user.id
    assert (await client.post(f"{PATH}/complete", json=pending)).status_code == 409
    assert (await client.get(PATH)).json()["account"]["id"] == user.id
    assert await read_user_nbf(user.id) is not None
    async with factory() as db:
        mapping = await db.scalar(select(AppUserAdminBinding))
        assert (mapping.admin_user_id, mapping.user_id) == (admin.id, user.id)
        assert await db.scalar(select(func.count()).select_from(User)) == 1
        assert await db.scalar(select(func.count()).select_from(UserAuthIdentity)) == 1
        assert (await db.scalar(select(RefreshToken))).revoked_at is not None
        assert (await db.scalar(select(AuditLog))).action == "admin_profile.wechat_bind"
    wrong = await client.request("DELETE", PATH, json={"current_password": "wrong"})
    assert wrong.status_code == 400
    assert (await client.request("DELETE", PATH, json=PASSWORD_BODY)).status_code == 204
    async with factory() as db:
        assert (
            await db.scalar(select(func.count()).select_from(AppUserAdminBinding)) == 0
        )
        assert await db.scalar(select(func.count()).select_from(UserAuthIdentity)) == 1
        assert await db.scalar(select(func.count()).select_from(AuditLog)) == 2


@pytest.mark.asyncio
async def test_cookie_is_host_only_and_required_on_admin_callback(flow):
    client, *_ = flow
    state, response = await start(client)
    cookie = response.headers["set-cookie"]
    assert "Domain=" not in cookie and "HttpOnly" in cookie and "SameSite=lax" in cookie
    client.cookies.delete(authorization.COOKIE)
    result = await client.get(f"{PATH}/callback", params={"state": state, "code": "x"})
    assert result.headers["location"].endswith("#wechat-binding-error")
    assert await cache.get_strict(f"auth:wechat:state:{state}") is not None


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "change",
    [
        "browser",
        "nbf",
        "access",
        "refresh",
        "rotation",
        "credential",
        "role",
        "disabled",
    ],
)
async def test_pending_proof_rejects_changed_or_revoked_original_session(flow, change):
    client, factory, admin, _ = flow
    pending = await proof(client)
    if change == "browser":
        client.cookies.set(
            REFRESH_COOKIE_KEY,
            create_admin_refresh_token(admin),
            domain="admin.test",
            path="/api/admin/v1/auth",
        )
    elif change == "nbf":
        await set_admin_user_nbf(admin.id)
    elif change == "access":
        payload = decode_admin_token(client.headers["Authorization"].split()[1])
        await cache.set_strict(f"admin:jwt:blacklist:{payload['jti']}", 1, ttl=300)
    elif change in {"refresh", "rotation"}:
        from app.core.admin_security import decode_admin_refresh_token

        raw = client.cookies.get(REFRESH_COOKIE_KEY)
        payload = decode_admin_refresh_token(raw)
        key = "admin:jwt:blacklist" if change == "refresh" else "admin:refresh:used"
        await cache.set_strict(f"{key}:{payload['jti']}", 1, ttl=300)
    else:
        async with factory() as db:
            current = await db.get(AdminUser, admin.id)
            if change == "credential":
                current.password_hash = hash_admin_password("OtherTest123!")
            elif change == "role":
                current.role_id += 1
            else:
                current.is_active = False
            await db.commit()
    assert (await client.post(f"{PATH}/complete", json=pending)).status_code == 401
    async with factory() as db:
        assert (
            await db.scalar(select(func.count()).select_from(AppUserAdminBinding)) == 0
        )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "target", ["unknown", "banned", "erased", "other-admin", "existing"]
)
async def test_unavailable_and_conflicting_targets_fail_without_moving_data(
    flow, target
):
    client, factory, admin, user = flow
    pending = await proof(client)
    async with factory() as db:
        current = await db.get(User, user.id)
        if target == "unknown":
            from app.models.user_auth import UserWechatUnionBinding

            union = await db.scalar(select(UserWechatUnionBinding))
            union.unionid = "other"
        elif target == "banned":
            current.is_banned = True
        elif target == "erased":
            current.lifecycle_status = "erased"
        else:
            db.add(
                AppUserAdminBinding(
                    user_id=user.id,
                    admin_user_id=admin.id if target == "existing" else admin.id + 1,
                )
            )
        await db.commit()
    result = await client.post(f"{PATH}/complete", json=pending)
    assert result.status_code == 409, result.text
    async with factory() as db:
        assert await db.scalar(select(func.count()).select_from(User)) == 1
        assert await db.scalar(select(func.count()).select_from(UserAuthIdentity)) == 1
        assert await db.scalar(select(func.count()).select_from(AuditLog)) == 0


@pytest.mark.asyncio
async def test_disabled_capability_origin_password_and_cancel(flow, monkeypatch):
    client, *_ = flow
    assert (
        await client.post(f"{PATH}/start", json={"current_password": "wrong"})
    ).status_code == 400
    assert (
        await client.post(
            f"{PATH}/start", json=PASSWORD_BODY, headers={"Origin": "http://evil.test"}
        )
    ).status_code == 403
    state, _ = await start(client)
    cancelled = await client.get(f"{PATH}/callback", params={"state": state})
    assert cancelled.headers["location"].endswith("#wechat-binding-error")
    assert await cache.get_strict(f"auth:wechat:state:{state}") is None
    monkeypatch.setattr(settings, "WECHAT_WEB_ENABLED", False)
    assert (await client.get(PATH)).json() == {"enabled": False, "account": None}
    assert (await client.post(f"{PATH}/start", json=PASSWORD_BODY)).status_code == 503


@pytest.mark.asyncio
async def test_cache_failure_rolls_back_mapping_audit_and_refresh_revocation(
    flow, monkeypatch
):
    client, factory, _, _ = flow
    pending = await proof(client)

    async def unavailable(*args):
        raise CacheUnavailableError("fixture")

    monkeypatch.setattr(
        "app.services.admin_wechat_binding_service.set_user_nbf", unavailable
    )
    assert (await client.post(f"{PATH}/complete", json=pending)).status_code == 503
    async with factory() as db:
        assert (
            await db.scalar(select(func.count()).select_from(AppUserAdminBinding)) == 0
        )
        assert await db.scalar(select(func.count()).select_from(AuditLog)) == 0
        assert (await db.scalar(select(RefreshToken))).revoked_at is None


@pytest.mark.asyncio
async def test_concurrent_confirmations_are_single_use_and_one_to_one(flow):
    client, factory, *_ = flow
    pending = await proof(client)
    results = await asyncio.gather(
        *[client.post(f"{PATH}/complete", json=pending) for _ in range(2)]
    )
    assert sorted(result.status_code for result in results) == [200, 409]
    async with factory() as db:
        assert (
            await db.scalar(select(func.count()).select_from(AppUserAdminBinding)) == 1
        )
        assert await db.scalar(select(func.count()).select_from(AuditLog)) == 1


@pytest.mark.asyncio
async def test_wrong_admin_user_domain_token_and_expired_proof_are_rejected(flow):
    client, factory, admin, user = flow
    pending = await proof(client)
    async with factory() as db:
        other = AdminUser(
            username="other-admin",
            role_id=admin.role_id,
            password_hash=admin.password_hash,
        )
        db.add(other)
        await db.commit()
    original = client.headers["Authorization"]
    client.headers["Authorization"] = f"Bearer {create_admin_token(other)}"
    assert (await client.post(f"{PATH}/complete", json=pending)).status_code == 401
    from app.core.security import create_token

    token, _ = create_token(user.id)
    client.headers["Authorization"] = f"Bearer {token}"
    assert (await client.get(PATH)).status_code == 403
    client.headers["Authorization"] = original
    await cache.delete_strict(f"admin:wechat:pending:{pending['proof']}")
    assert (await client.post(f"{PATH}/complete", json=pending)).status_code == 409
