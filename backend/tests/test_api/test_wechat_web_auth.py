from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1 import auth_wechat_web
from app.core.cache import CacheUnavailableError, cache
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import (
    create_token,
    issue_user_token,
    read_user_nbf,
    set_user_nbf,
)
from app.core.user_web_auth import USER_REFRESH_COOKIE_KEY
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.services import (
    identity_service,
    user_auth_service,
    wechat_oauth_service,
    wechat_union_service,
)

CONSENT = {
    "accepted_terms": True,
    "agreement_version": settings.USER_AGREEMENT_VERSION,
    "privacy_version": settings.PRIVACY_POLICY_VERSION,
    "return_to": "/dashboard",
}


@pytest_asyncio.fixture()
async def web_flow(tmp_path, monkeypatch):
    import app.models  # noqa: F401

    for key, value in {
        "APP_ENV": "test",
        "USER_WEB_BASE_URL": "http://user.test",
        "WECHAT_WEB_ENABLED": True,
        "WECHAT_WEB_APP_ID": "website-app",
        "WECHAT_WEB_APP_SECRET": "fixture-secret",
        "WECHAT_APP_SECRET": "mini-fixture-secret",
        "WECHAT_APP_ID": "mini-app",
        "WECHAT_OPEN_PLATFORM_NAMESPACE": "platform-test",
        "WECHAT_WEB_CALLBACK_URL": "http://user.test/api/v1/auth/wechat/callback",
    }.items():
        monkeypatch.setattr(settings, key, value)
    monkeypatch.setattr(cache, "_enabled", False)
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'web.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def database():
        async with factory() as db:
            yield db

    app = FastAPI()
    app.include_router(auth_wechat_web.router)
    app.dependency_overrides[get_db] = database
    async with factory() as db:
        user, email = await identity_service.authenticate_identity(
            db,
            provider="email",
            namespace="user",
            subject="owner@example.test",
            allow_register=True,
        )
    token, _ = create_token(user.id)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://user.test",
        headers={"Authorization": f"Bearer {token}"},
    ) as client:
        client.cookies.set(
            USER_REFRESH_COOKIE_KEY,
            "browser-fixture",
            domain="user.test",
            path="/api/v1",
        )
        yield client, factory, user, email
    await engine.dispose()


async def start(client):
    result = await client.post("/api/v1/auth/wechat/start", json=CONSENT)
    assert result.status_code == 200
    return result.json()["state"]


async def callback(client, state, code="fixture"):
    return await client.get(
        "/api/v1/auth/wechat/callback", params={"state": state, "code": code}
    )


def mock_profile(monkeypatch, *, unionid="union-one"):
    async def exchange(code):
        return {"openid": "web-openid", "unionid": unionid}

    monkeypatch.setattr(wechat_oauth_service, "exchange_wechat_code", exchange)


@pytest.mark.asyncio
async def test_credential_exchange_does_not_log_secret_or_code(monkeypatch, caplog):
    def provider(request):
        return httpx.Response(200, json={"openid": "openid", "unionid": "unionid"})

    original_client = httpx.AsyncClient
    monkeypatch.setattr(settings, "WECHAT_WEB_APP_SECRET", "fixture-provider-secret")
    monkeypatch.setattr(
        wechat_oauth_service.httpx,
        "AsyncClient",
        lambda **kwargs: original_client(transport=httpx.MockTransport(provider)),
    )
    with caplog.at_level("INFO", logger="httpx"):
        await wechat_oauth_service.exchange_wechat_code("fixture-authorization-code")
    assert "[REDACTED]" in caplog.text
    assert "fixture-provider-secret" not in caplog.text
    assert "fixture-authorization-code" not in caplog.text


@pytest.mark.asyncio
async def test_start_uses_website_scope_and_host_only_browser_cookie(web_flow):
    client, *_ = web_flow
    response = await client.post("/api/v1/auth/wechat/start", json=CONSENT)
    assert response.status_code == 200
    url = urlsplit(response.json()["authorization_url"])
    params = parse_qs(url.query)
    assert url.netloc == "open.weixin.qq.com"
    assert params["scope"] == ["snsapi_login"]
    assert params["appid"] == ["website-app"]
    assert "fixture-secret" not in response.text
    cookie = response.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=lax" in cookie
    assert "Domain=" not in cookie


@pytest.mark.asyncio
async def test_disabled_and_invalid_config_fail_closed_without_affecting_capabilities(
    web_flow, monkeypatch
):
    client, *_ = web_flow
    monkeypatch.setattr(settings, "WECHAT_WEB_ENABLED", False)
    capabilities = await client.get("/api/v1/auth/wechat/capabilities")
    assert capabilities.json() == {"enabled": False}
    assert capabilities.headers["cache-control"] == "no-store"
    response = await client.post("/api/v1/auth/wechat/start", json=CONSENT)
    assert response.status_code == 503


@pytest.mark.asyncio
async def test_consent_and_foreign_browser_origin_are_rejected(web_flow):
    client, *_ = web_flow
    denied = await client.post(
        "/api/v1/auth/wechat/start", json={**CONSENT, "accepted_terms": False}
    )
    assert denied.status_code == 422
    cross_origin = await client.post(
        "/api/v1/auth/wechat/start",
        json=CONSENT,
        headers={"Origin": "https://other.test"},
    )
    assert cross_origin.status_code == 403


@pytest.mark.asyncio
@pytest.mark.parametrize("state", ["x" * 32, "汉" * 32])
async def test_invalid_state_is_rejected_without_server_error(web_flow, state):
    client, *_ = web_flow
    response = await callback(client, state)
    assert response.status_code == 303
    assert "wechat_failed" in response.headers["location"]


@pytest.mark.asyncio
async def test_callback_requires_cookie_and_cancel_consumes_state(web_flow):
    client, *_ = web_flow
    state = await start(client)
    client.cookies.delete("wechat_oauth_state")
    denied = await callback(client, state)
    assert "wechat_failed" in denied.headers["location"]
    client.cookies.set(
        "wechat_oauth_state", state, domain="user.test", path="/api/v1/auth/wechat"
    )
    cancelled = await client.get(
        "/api/v1/auth/wechat/callback", params={"state": state}
    )
    assert "wechat_cancelled" in cancelled.headers["location"]
    with pytest.raises(wechat_oauth_service.WechatOAuthError):
        await wechat_oauth_service.consume_wechat_state(state)


@pytest.mark.asyncio
async def test_web_login_enters_original_miniprogram_owner_and_replay_is_rejected(
    web_flow, monkeypatch
):
    client, factory, *_ = web_flow
    async with factory() as db:
        original, _ = await wechat_union_service.resolve_verified_wechat(
            db,
            provider="wechat",
            app_id="mini-app",
            openid="mini-openid",
            unionid="union-one",
            allow_register=True,
        )
        original_id = original.id
    mock_profile(monkeypatch)
    state = await start(client)
    response = await callback(client, state)
    assert response.status_code == 303
    assert response.headers["location"] == "http://user.test/dashboard"
    assert USER_REFRESH_COOKIE_KEY in response.headers["set-cookie"]
    async with factory() as db:
        identity = await db.scalar(
            select(UserAuthIdentity).where(UserAuthIdentity.provider == "wechat_web")
        )
        assert identity.user_id == original_id
    client.cookies.set(
        "wechat_oauth_state", state, domain="user.test", path="/api/v1/auth/wechat"
    )
    replay = await callback(client, state)
    assert "wechat_failed" in replay.headers["location"]


@pytest.mark.asyncio
async def test_unknown_web_identity_does_not_register_blank_account(
    web_flow, monkeypatch
):
    client, factory, *_ = web_flow
    mock_profile(monkeypatch)
    response = await callback(client, await start(client))
    assert "wechat_not_linked" in response.headers["location"]
    async with factory() as db:
        assert await db.scalar(select(func.count()).select_from(User)) == 1


async def link_start(client, user, email):
    proof = await user_auth_service.issue_step_up_token(user.id, email.id)
    result = await client.post(
        "/api/v1/users/me/identities/wechat/start", json={"step_up_token": proof}
    )
    assert result.status_code == 200, result.text
    return result.json()["state"]


@pytest.mark.asyncio
async def test_link_requires_proof_and_issues_new_web_session(web_flow, monkeypatch):
    client, factory, user, email = web_flow
    missing = await client.post("/api/v1/users/me/identities/wechat/start", json={})
    assert missing.status_code == 422
    mock_profile(monkeypatch)
    state = await link_start(client, user, email)
    response = await callback(client, state)
    assert (
        response.headers["location"]
        == "http://user.test/account/settings?linked=wechat"
    )
    assert USER_REFRESH_COOKIE_KEY in response.headers["set-cookie"]
    async with factory() as db:
        identity = await db.scalar(
            select(UserAuthIdentity).where(UserAuthIdentity.provider == "wechat_web")
        )
        assert identity.user_id == user.id
    assert await read_user_nbf(user.id) is not None


@pytest.mark.asyncio
async def test_link_conflict_keeps_both_accounts_untouched(web_flow, monkeypatch):
    client, factory, user, email = web_flow
    async with factory() as db:
        await wechat_union_service.resolve_verified_wechat(
            db,
            provider="wechat",
            app_id="mini-app",
            openid="mini",
            unionid="union-one",
            allow_register=True,
        )
    mock_profile(monkeypatch)
    result = await callback(client, await link_start(client, user, email))
    assert "wechat_identity_conflict" in result.headers["location"]
    async with factory() as db:
        assert await db.scalar(select(func.count()).select_from(User)) == 2
        assert (
            await db.scalar(
                select(UserAuthIdentity.id).where(
                    UserAuthIdentity.provider == "wechat_web"
                )
            )
            is None
        )


@pytest.mark.asyncio
@pytest.mark.parametrize("change", ["browser", "nbf"])
async def test_link_rejects_browser_switch_and_revoked_session(
    web_flow, monkeypatch, change
):
    client, factory, user, email = web_flow
    mock_profile(monkeypatch)
    state = await link_start(client, user, email)
    if change == "browser":
        client.cookies.set(
            USER_REFRESH_COOKIE_KEY, "other-session", domain="user.test", path="/api/v1"
        )
    else:
        await set_user_nbf(user.id)
    result = await callback(client, state)
    assert "account_unavailable" in result.headers["location"]
    async with factory() as db:
        assert (
            await db.scalar(
                select(UserAuthIdentity.id).where(
                    UserAuthIdentity.provider == "wechat_web"
                )
            )
            is None
        )


@pytest.mark.asyncio
async def test_step_up_cannot_add_new_wechat_identity(web_flow, monkeypatch):
    client, factory, *_ = web_flow
    mock_profile(monkeypatch)
    result = await client.post("/api/v1/users/me/identities/wechat/web/step-up/start")
    assert result.status_code == 200
    response = await callback(client, result.json()["state"])
    assert "wechat_verification_failed" in response.headers["location"]
    async with factory() as db:
        assert (
            await db.scalar(
                select(UserAuthIdentity.id).where(
                    UserAuthIdentity.provider == "wechat_web"
                )
            )
            is None
        )


@pytest.mark.asyncio
async def test_verified_wechat_step_up_returns_proof_for_existing_identity(
    web_flow, monkeypatch
):
    client, factory, user, email = web_flow
    mock_profile(monkeypatch)
    linked = await callback(client, await link_start(client, user, email))
    assert "linked=wechat" in linked.headers["location"]
    access_token, _ = await issue_user_token(user.id)
    client.headers["Authorization"] = f"Bearer {access_token}"
    started = await client.post("/api/v1/users/me/identities/wechat/web/step-up/start")
    assert started.status_code == 200
    verified = await callback(client, started.json()["state"])
    assert "verified=wechat" in verified.headers["location"]
    result = await client.post("/api/v1/users/me/identities/wechat/web/step-up/result")
    assert result.status_code == 200
    identity_id = await user_auth_service.consume_step_up_token(
        result.json()["step_up_token"], user.id
    )
    async with factory() as db:
        identity = await db.get(UserAuthIdentity, identity_id)
        assert identity.user_id == user.id and identity.provider == "wechat_web"
        assert await db.scalar(select(func.count()).select_from(UserAuthIdentity)) == 2


@pytest.mark.asyncio
async def test_changed_provider_configuration_invalidates_inflight_state(
    web_flow, monkeypatch
):
    client, *_ = web_flow
    state = await start(client)
    monkeypatch.setattr(
        settings, "WECHAT_OPEN_PLATFORM_NAMESPACE", "different-platform"
    )
    result = await callback(client, state)
    assert "wechat_failed" in result.headers["location"]


@pytest.mark.asyncio
async def test_rate_limits_and_redis_failure_reject_start(web_flow, monkeypatch):
    client, *_ = web_flow
    for _ in range(20):
        assert (
            await client.post("/api/v1/auth/wechat/start", json=CONSENT)
        ).status_code == 200
    assert (
        await client.post("/api/v1/auth/wechat/start", json=CONSENT)
    ).status_code == 429

    async def unavailable(*args):
        raise CacheUnavailableError("fixture")

    monkeypatch.setattr(cache, "reserve_rate_limits_strict", unavailable)
    assert (
        await client.post("/api/v1/auth/wechat/start", json=CONSENT)
    ).status_code == 503


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "payload", [{"openid": "x"}, {"openid": "x", "unionid": 12}, {"errcode": 40029}]
)
async def test_provider_missing_unionid_and_error_responses_are_rejected(
    monkeypatch, payload
):
    def provider(request):
        return httpx.Response(200, json=payload)

    original_client = httpx.AsyncClient
    monkeypatch.setattr(
        wechat_oauth_service.httpx,
        "AsyncClient",
        lambda **kwargs: original_client(transport=httpx.MockTransport(provider)),
    )
    with pytest.raises(wechat_oauth_service.WechatOAuthError):
        await wechat_oauth_service.exchange_wechat_code("fixture")
