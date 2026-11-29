"""Both-owner proof, primary-account preservation, migration and fail-closed boundaries."""

from datetime import timedelta

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1 import auth, auth_email, mini_admin_binding, user_mini_binding
from app.core.cache import cache
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import create_token, read_user_nbf
from app.core.time_utils import utcnow
from app.core.user_web_auth import USER_REFRESH_COOKIE_KEY
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.models.user_mini_binding_request import UserMiniBindingRequest
from app.models.user_recommend_preference import UserRecommendPreference
from app.services import slider_captcha_service as captcha
from app.services import token_service, user_auth_service, user_service
from app.services import user_mini_binding_service as flow
from app.services.admin_app_user_service import (
    get_user_type,
    list_app_users,
    load_user_identities_by_user,
)

WEB = "/api/v1/auth/mini-binding"
MINI = "/api/v1/auth/admin-binding"


@pytest_asyncio.fixture
async def binding(tmp_path, monkeypatch):
    import app.models  # noqa: F401

    monkeypatch.setattr(cache, "_enabled", False)
    for key, value in {
        "APP_ENV": "test",
        "USER_WEB_BASE_URL": "http://user.test",
        "WECHAT_APP_ID": "mini-user-test",
        "WECHAT_APP_SECRET": "test",
        "USER_MINI_BINDING_ENABLED": True,
        "USER_MINI_BINDING_CLIENT_READY": True,
    }.items():
        monkeypatch.setattr(settings, key, value)
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'users.db'}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def database():
        async with factory() as db:
            yield db

    app = FastAPI()
    app.include_router(user_mini_binding.router)
    app.include_router(mini_admin_binding.router)
    app.include_router(auth.router)
    app.include_router(auth_email.router)
    app.dependency_overrides[get_db] = database
    async with factory() as db:
        web, mini = User(nickname="Web本人"), User(nickname="小程序本人")
        db.add_all([web, mini])
        await db.flush()
        email = UserAuthIdentity(
            user_id=web.id,
            provider="email",
            namespace="user",
            subject="owner@example.com",
            verified_at=utcnow(),
        )
        wechat = UserAuthIdentity(
            user_id=mini.id,
            provider="wechat",
            namespace="mini-user-test",
            subject="wx-owner",
            verified_at=utcnow(),
        )
        db.add_all([email, wechat])
        await db.commit()
        raw = await token_service.create_refresh_token(db, web.id)
        await token_service.create_refresh_token(db, mini.id)

    async def consume(**kwargs):
        assert kwargs["domain"] == "user" and kwargs["purpose"] == "bindmini"
        assert kwargs["email"].endswith("@user-binding.invalid")

    async def subject(code):
        return "wx-owner" if code == "wx-code" else "wrong"

    monkeypatch.setattr(captcha, "consume_ticket", consume)
    monkeypatch.setattr(user_service, "resolve_wechat_subject", subject)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://user.test"
    ) as client:
        client.cookies.set(USER_REFRESH_COOKIE_KEY, raw, path="/api/v1/auth")
        yield client, factory, web, mini, email
    await engine.dispose()


def bearer(user):
    return {"Authorization": f"Bearer {create_token(user.id)[0]}"}


async def start(binding, **extra):
    client, _, web, _, email = binding
    body = {
        "captcha_ticket": "x" * 64,
        "accept_unification": True,
        **extra,
    }
    return await client.post(WEB + "/start", json=body, headers=bearer(web))


async def decide(binding, row, **extra):
    client, _, _, mini, _ = binding
    return await client.post(
        MINI + "/decision",
        json={
            "locator": row["code"],
            "code": "wx-code",
            "agree": True,
            "supports_user_unification": True,
            "consent_version": flow.CONSENT_VERSION,
            "nickname_source": "miniprogram",
            "nickname_value": binding[2].nickname if extra.get("nickname_source") == "web" else mini.nickname,
            **extra,
        },
        headers=bearer(mini),
    )


@pytest.mark.asyncio
async def test_merge_preserves_mini_id_and_transfers_existing_data_and_login(binding):
    client, factory, web, mini, email = binding
    async with factory() as db:
        db.add(UserRecommendPreference(user_id=web.id))
        await db.commit()
    started = await start(binding)
    assert started.status_code == 200, started.text
    row = started.json()
    preview = await client.post(
        MINI + "/lookup",
        json={"locator": row["code"], "supports_user_unification": True},
        headers=bearer(mini),
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["kind"] == "user" and preview.json()["consent"]
    assert preview.json()["admin"] is None
    assert preview.json()["migration_records"] == 2
    done = await decide(binding, row)
    assert done.status_code == 200, done.text
    assert done.json()["account"]["id"] == mini.id
    async with factory() as db:
        assert (await db.get(User, web.id)).lifecycle_status == "merged"
        assert (await db.get(User, mini.id)).lifecycle_status == "active"
        assert (await db.get(UserAuthIdentity, email.id)).user_id == mini.id
        assert await db.scalar(select(UserRecommendPreference.user_id)) == mini.id
        assert not list(
            (
                await db.scalars(
                    select(RefreshToken).where(RefreshToken.revoked_at.is_(None))
                )
            )
        )
        request = await db.get(UserMiniBindingRequest, row["request_id"])
        assert request.mini_context["migrated"]["user_recommend_preference"] == 1
        # The admin list, total and type filters must show one dual-client owner.
        users, total = await list_app_users(db, 1, 20)
        assert total == 1 and [u.id for u in users] == [mini.id]
        identities = await load_user_identities_by_user(db, [mini.id])
        assert get_user_type(identities[mini.id]) == "both"
        users, total = await list_app_users(db, 1, 20, user_type="both")
        assert total == 1 and [u.id for u in users] == [mini.id]
        for kind in ("web", "miniprogram"):
            assert await list_app_users(db, 1, 20, user_type=kind) == ([], 0)
        assert await list_app_users(db, 1, 20, keyword="Web本人") == ([], 0)
        assert await list_app_users(db, 1, 20, keyword="owner@example.com") == (users, 1)
    assert await read_user_nbf(web.id) and await read_user_nbf(mini.id)
    # Deliberately revoked bearer remains irrelevant to read-only result.
    result = await client.post(
        WEB + "/status",
        json={"request_id": row["request_id"], "status_token": row["status_token"]},
        headers=bearer(web),
    )
    assert result.status_code == 200 and result.json()["state"] == "bound"
    assert "access_token" not in result.json()
    mini_status = await client.post(
        MINI + "/status",
        json={
            "request_id": row["request_id"],
            "status_token": done.json()["status_token"],
        },
    )
    assert mini_status.status_code == 200
    wrong_side = await client.post(
        WEB + "/status",
        json={
            "request_id": row["request_id"],
            "status_token": done.json()["status_token"],
        },
    )
    assert wrong_side.status_code == 404


@pytest.mark.asyncio
async def test_conflicting_learning_state_rolls_back_everything(binding):
    _, factory, web, mini, email = binding
    async with factory() as db:
        db.add_all(
            [
                UserRecommendPreference(user_id=web.id),
                UserRecommendPreference(user_id=mini.id),
            ]
        )
        await db.commit()
    row = (await start(binding)).json()
    response = await decide(binding, row)
    assert response.status_code == 409, response.text
    async with factory() as db:
        assert (await db.get(UserAuthIdentity, email.id)).user_id == web.id
        assert (await db.get(User, web.id)).lifecycle_status == "active"
        assert (
            await db.get(UserMiniBindingRequest, row["request_id"])
        ).state == "pending"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "failure",
    [
        "wrong_wechat",
        "cancelled",
        "expired",
        "source_banned",
        "source_revoked",
        "target_banned",
        "identity_changed",
    ],
)
async def test_revalidate_both_owners_and_terminal_state(binding, failure):
    _, factory, web, mini, email = binding
    row = (await start(binding)).json()
    async with factory() as db:
        request = await db.get(UserMiniBindingRequest, row["request_id"])
        if failure == "cancelled":
            request.state = "cancelled"
        if failure == "expired":
            request.expires_at = utcnow() - timedelta(seconds=1)
        if failure == "source_banned":
            (await db.get(User, web.id)).is_banned = True
        if failure == "target_banned":
            (await db.get(User, mini.id)).is_banned = True
        if failure == "identity_changed":
            (await db.get(UserAuthIdentity, email.id)).user_id = mini.id
        if failure == "source_revoked":
            for token in await db.scalars(
                select(RefreshToken).where(RefreshToken.user_id == web.id)
            ):
                token.revoked_at = utcnow()
        await db.commit()
    response = await decide(
        binding, row, **({"code": "wrong"} if failure == "wrong_wechat" else {})
    )
    assert response.status_code in {401, 403, 409}, response.text
    async with factory() as db:
        assert (await db.get(User, web.id)).lifecycle_status == "active"
        assert (
            await db.get(UserMiniBindingRequest, row["request_id"])
        ).state != "bound"


@pytest.mark.asyncio
async def test_reject_cancels_without_merging(binding):
    _, factory, web, _, email = binding
    row = (await start(binding)).json()
    response = await decide(binding, row, agree=False)
    assert response.status_code == 200 and response.json()["state"] == "cancelled"
    async with factory() as db:
        assert (await db.get(UserAuthIdentity, email.id)).user_id == web.id


@pytest.mark.asyncio
async def test_explicit_consent_and_existing_session_replace_separate_identity_proof(binding):
    client, _, web, _, email = binding
    assert (await start(binding, accept_unification=False)).status_code == 422
    proof = await user_auth_service.issue_step_up_token(web.id, email.id)
    assert (await start(binding, step_up_token=proof)).status_code == 200
    assert (await start(binding)).status_code == 200
    client.cookies.clear()
    assert (await start(binding)).status_code == 401
    assert (await client.post(WEB + "/start", json={})).status_code in {401, 403, 422}


@pytest.mark.asyncio
async def test_gate_is_independent_from_website_oauth(binding, monkeypatch):
    monkeypatch.setattr(settings, "WECHAT_WEB_ENABLED", False)
    assert (await start(binding)).status_code == 200
    monkeypatch.setattr(settings, "USER_MINI_BINDING_CLIENT_READY", False)
    assert (await start(binding)).status_code == 503


@pytest.mark.asyncio
async def test_cache_failure_cannot_partially_merge(binding, monkeypatch):
    from app.core.cache import CacheUnavailableError

    _, factory, web, _, email = binding
    row = (await start(binding)).json()

    async def fail(_):
        raise CacheUnavailableError("unavailable")

    monkeypatch.setattr(flow, "set_user_nbf", fail)
    assert (await decide(binding, row)).status_code == 503
    async with factory() as db:
        assert (await db.get(UserAuthIdentity, email.id)).user_id == web.id
        assert (await db.get(User, web.id)).lifecycle_status == "active"


@pytest.mark.asyncio
async def test_legacy_client_cannot_implicitly_agree_to_account_unification(binding):
    client, _, _, mini, _ = binding
    row = (await start(binding)).json()
    response = await client.post(
        MINI + "/lookup", json={"locator": row["code"]}, headers=bearer(mini)
    )
    assert response.status_code == 409
    assert (
        await decide(binding, row, supports_user_unification=False)
    ).status_code == 409
    assert (await decide(binding, row, consent_version=None)).status_code == 409
    assert (await decide(binding, row, consent_version="2026-11-29")).status_code == 409


@pytest.mark.asyncio
@pytest.mark.parametrize("conflict", ["wechat", "email", "policy", "question_state"])
async def test_identity_policy_and_question_conflicts_cannot_overwrite_data(
    binding, conflict
):
    from app.models.user_ai_policy import UserAIPolicyOverride
    from app.models.user_question_state import UserQuestionState

    _, factory, web, mini, email = binding
    async with factory() as db:
        if conflict == "wechat":
            db.add(
                UserAuthIdentity(
                    user_id=web.id,
                    provider="wechat",
                    namespace="mini-user-test",
                    subject="different-wx",
                    verified_at=utcnow(),
                )
            )
        elif conflict == "email":
            db.add(
                UserAuthIdentity(
                    user_id=mini.id,
                    provider="email",
                    namespace="user",
                    subject="mini@example.com",
                    verified_at=utcnow(),
                )
            )
        elif conflict == "policy":
            db.add(UserAIPolicyOverride(user_id=web.id, daily_token_limit=-1))
        else:
            db.add_all(
                [
                    UserQuestionState(user_id=web.id, question_id=123),
                    UserQuestionState(user_id=mini.id, question_id=123),
                ]
            )
        await db.commit()
    row = (await start(binding)).json()
    response = await decide(binding, row)
    assert response.status_code == 409, response.text
    async with factory() as db:
        assert (await db.get(UserAuthIdentity, email.id)).user_id == web.id
        assert (await db.get(User, web.id)).lifecycle_status == "active"


@pytest.mark.asyncio
async def test_diagnosis_leases_block_merge_then_clear_old_analysis_and_release(
    binding,
):
    _, factory, web, mini, email = binding
    row = (await start(binding)).json()
    lease = f"ai_diagnosis_job_lease:v1:{mini.id}"
    await cache.acquire_lock_strict(lease, "fixture-running", ttl=90)
    response = await decide(binding, row)
    assert response.status_code == 409 and "AI 诊断" in response.text
    async with factory() as db:
        assert (await db.get(UserAuthIdentity, email.id)).user_id == web.id
    # The failed attempt releases only its own source lease, never the running job.
    assert await cache.acquire_lock_strict(
        f"ai_diagnosis_job_lease:v1:{web.id}", "check", ttl=90
    )
    await cache.release_lock(f"ai_diagnosis_job_lease:v1:{web.id}", "check")
    await cache.release_lock(lease, "fixture-running")
    for user in (web, mini):
        await cache.set(
            f"ai_diagnosis_job:v1:{user.id}",
            {"data": {"status": "ready", "summary": "old"}},
            ttl=600,
        )
    assert (await decide(binding, row)).status_code == 200
    for user in (web, mini):
        assert await cache.get_strict(f"ai_diagnosis_job:v1:{user.id}") is None
        assert await cache.acquire_lock_strict(
            f"ai_diagnosis_job_lease:v1:{user.id}", "after", ttl=90
        )
        await cache.release_lock(f"ai_diagnosis_job_lease:v1:{user.id}", "after")
