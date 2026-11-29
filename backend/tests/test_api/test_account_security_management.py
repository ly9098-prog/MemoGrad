"""Browser slider approval and complete password lifecycle on one learning owner."""

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1 import auth_email, auth_password
from app.core.cache import cache
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import issue_user_token
from app.core.time_utils import utcnow
from app.core.user_web_auth import USER_REFRESH_COOKIE_KEY
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.models.user_password import UserPasswordCredential
from app.services import slider_captcha_service as captcha
from app.services import token_service, user_auth_service
from app.services import user_password_management_service as management
from app.services import user_password_service as credentials

BASE = "/api/v1/auth"
PASSWORD = "{{SECRET_x3zq9rfm}}"


@pytest_asyncio.fixture
async def browser(tmp_path, monkeypatch):
    import app.models  # noqa: F401

    monkeypatch.setattr(cache, "_enabled", False)
    await cache.clear()
    monkeypatch.setattr(settings, "USER_WEB_BASE_URL", "http://user.test")
    monkeypatch.setattr(
        captcha,
        "_render_challenge",
        lambda: captcha._RenderedChallenge(
            image="data:image/png;base64,AA==",
            thumb="data:image/png;base64,AA==",
            target_x=150,
            target_y=90,
            thumb_x=24,
            thumb_y=90,
            piece_size=64,
        ),
    )
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'account.db'}")
    async with engine.begin() as c:
        await c.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def database():
        async with factory() as db:
            yield db

    app = FastAPI()
    app.include_router(auth_email.router)
    app.include_router(auth_password.router)
    app.dependency_overrides[get_db] = database
    async with factory() as db:
        user = User(nickname="本人")
        db.add(user)
        await db.flush()
        email = UserAuthIdentity(
            user_id=user.id,
            provider="email",
            namespace="user",
            subject="owner@test.invalid",
            verified_at=utcnow(),
        )
        db.add(email)
        await db.commit()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://user.test",
        headers={"Origin": "http://user.test"},
    ) as client:

        async def session():
            async with factory() as db:
                refresh = await token_service.create_refresh_token(db, user.id)
            access, _ = await issue_user_token(user.id)
            client.headers["Authorization"] = "Bearer " + access
            client.cookies.set(USER_REFRESH_COOKIE_KEY, refresh, path="/api/v1/auth")
            return access

        await session()
        yield client, factory, user, email, session
    await engine.dispose()
    await cache.clear()


async def ticket(client):
    result = await client.post(BASE + "/account-approval/captcha/slider/start")
    assert result.status_code == 200, result.text
    verified = await client.post(
        BASE + "/account-approval/captcha/slider/verify",
        json={
            "captcha_id": result.json()["captcha_id"],
            "x": 150,
            "y": 90,
            "trajectory": [
                {"x": 24, "y": 90, "t": 0},
                {"x": 80, "y": 90, "t": 280},
                {"x": 150, "y": 90, "t": 620},
            ],
        },
    )
    assert verified.status_code == 200, verified.text
    return verified.json()["ticket"]


async def approve(client, **extra):
    response = await client.post(
        BASE + "/account-approval",
        json={"captcha_ticket": await ticket(client), **extra},
    )
    assert response.status_code == 200, response.text
    return response.json()["step_up_token"]


@pytest.mark.asyncio
async def test_slider_approval_ticket_is_single_use_and_bound_to_exact_session(browser):
    client, _, _, _, session = browser
    value = await ticket(client)
    await session()
    assert (
        await client.post(BASE + "/account-approval", json={"captcha_ticket": value})
    ).status_code == 400
    value = await ticket(client)
    assert (
        await client.post(BASE + "/account-approval", json={"captcha_ticket": value})
    ).status_code == 200
    assert (
        await client.post(BASE + "/account-approval", json={"captcha_ticket": value})
    ).status_code == 400


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "failure", ["missing_cookie", "revoked_cookie", "missing_access", "origin"]
)
async def test_approval_requires_live_same_origin_browser_session(browser, failure):
    client, factory, user, _, _ = browser
    if failure == "missing_cookie":
        client.cookies.clear()
    elif failure == "missing_access":
        client.headers.pop("Authorization")
    elif failure == "origin":
        client.headers["Origin"] = "http://other.invalid"
    else:
        async with factory() as db:
            await db.execute(
                update(RefreshToken)
                .where(RefreshToken.user_id == user.id)
                .values(revoked_at=utcnow())
            )
            await db.commit()
    assert (
        await client.post(BASE + "/account-approval/captcha/slider/start")
    ).status_code in {401, 403}


@pytest.mark.asyncio
async def test_full_password_lifecycle_preserves_owner_and_removes_login(browser):
    client, factory, user, email, session = browser
    response = await client.post(
        BASE + "/password/set",
        json={
            "username": "Learning.Owner",
            "new_password": PASSWORD,
            "step_up_token": await approve(client),
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["reauthentication_required"]
    async with factory() as db:
        assert await db.scalar(select(func.count()).select_from(User)) == 1
        record = await credentials.find_password_credential(
            db, provider="password", subject="learning.owner"
        )
        assert record[1].id == user.id
        assert record[2].password_hash != PASSWORD
        assert credentials.verify_user_password(PASSWORD, record[2].password_hash)
        assert all(t.revoked_at for t in (await db.scalars(select(RefreshToken))).all())
    login = await client.post(
        BASE + "/password/login",
        json={"account": "owner@test.invalid", "password": PASSWORD, "client": "web"},
    )
    assert login.status_code == 200 and login.json()["user"]["id"] == user.id
    client.headers["Authorization"] = "Bearer " + login.json()["access_token"]
    changed = await client.post(
        BASE + "/password/reset",
        json={
            "new_password": PASSWORD + "Changed",
            "step_up_token": await approve(client),
        },
    )
    assert changed.status_code == 200, changed.text
    await session()
    deleted = await client.request(
        "DELETE", BASE + "/password", json={"step_up_token": await approve(client)}
    )
    assert deleted.status_code == 200, deleted.text
    async with factory() as db:
        assert (
            await db.scalar(select(func.count()).select_from(UserPasswordCredential))
            == 0
        )
        assert (await db.scalars(select(UserAuthIdentity))).one().id == email.id
    login = await client.post(
        BASE + "/password/login",
        json={
            "account": "learning.owner",
            "password": PASSWORD + "Changed",
            "client": "web",
        },
    )
    assert login.status_code == 401


@pytest.mark.asyncio
async def test_last_password_identity_cannot_be_removed(browser):
    client, factory, user, email, session = browser
    async with factory() as db:
        await management.set_password(db, user.id, "only.owner", PASSWORD)
        db_email = await db.get(UserAuthIdentity, email.id)
        await db.delete(db_email)
        await db.commit()
    await session()
    result = await client.request(
        "DELETE", BASE + "/password", json={"step_up_token": await approve(client)}
    )
    assert result.status_code == 409
    async with factory() as db:
        assert (
            await db.scalar(select(func.count()).select_from(UserPasswordCredential))
            == 1
        )


@pytest.mark.asyncio
async def test_set_password_rejects_replay_and_existing_username(browser):
    client, factory, user, email, _ = browser
    proof = await approve(client)
    async with factory() as db:
        other = User(nickname="他人")
        db.add(other)
        await db.flush()
        db.add(
            UserAuthIdentity(
                user_id=other.id,
                provider="password",
                namespace="user",
                subject="taken",
                verified_at=utcnow(),
            )
        )
        await db.commit()
    body = {"username": "taken", "new_password": PASSWORD, "step_up_token": proof}
    assert (await client.post(BASE + "/password/set", json=body)).status_code == 409
    body["username"] = "another"
    assert (await client.post(BASE + "/password/set", json=body)).status_code == 401


@pytest.mark.asyncio
async def test_excluding_wechat_excludes_both_wechat_login_variants(browser):
    client, factory, user, email, _ = browser
    async with factory() as db:
        variants = [
            UserAuthIdentity(
                user_id=user.id,
                provider=p,
                namespace="test",
                subject=p,
                verified_at=utcnow(),
            )
            for p in ["wechat", "wechat_web"]
        ]
        db.add_all(variants)
        await db.commit()
    token = await approve(client, exclude_identity_id=variants[0].id)
    assert await user_auth_service.consume_step_up_token(token, user.id) == email.id


@pytest.mark.asyncio
async def test_cache_failure_rolls_back_new_credential_and_identity(
    browser, monkeypatch
):
    client, factory, user, _, _ = browser

    async def unavailable(user_id):
        raise RuntimeError("revocation unavailable")

    monkeypatch.setattr(management, "set_user_nbf", unavailable)
    async with factory() as db:
        with pytest.raises(RuntimeError, match="revocation unavailable"):
            await management.set_password(db, user.id, "new.login", PASSWORD)
        await db.rollback()
    async with factory() as db:
        assert (
            await db.scalar(select(func.count()).select_from(UserPasswordCredential))
            == 0
        )
        assert (await db.scalars(select(UserAuthIdentity))).one().provider == "email"
        assert all(
            t.revoked_at is None for t in (await db.scalars(select(RefreshToken))).all()
        )


@pytest.mark.asyncio
@pytest.mark.parametrize("operation", ["set", "delete"])
async def test_archived_owner_cannot_change_credentials(browser, operation):
    _, factory, user, _, _ = browser
    async with factory() as db:
        await db.execute(
            update(User).where(User.id == user.id).values(lifecycle_status="merged")
        )
        await db.commit()
    async with factory() as db:
        from app.services.identity_service import IdentityUnavailableError

        with pytest.raises(IdentityUnavailableError):
            if operation == "set":
                await management.set_password(db, user.id, "archived", PASSWORD)
            else:
                await management.delete_password(db, user.id)
