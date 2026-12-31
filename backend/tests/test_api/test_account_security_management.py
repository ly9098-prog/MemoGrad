"""Browser slider approval and complete password lifecycle on one learning owner."""

import asyncio

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI, HTTPException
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
from app.models.user_auth import UserAuthIdentity, UserIdentityTombstone
from app.models.user_password import UserPasswordCredential
from app.services import identity_service, token_service, user_auth_service
from app.services import slider_captcha_service as captcha
from app.services import user_password_management_service as management
from app.services import user_password_service as credentials
from app.services.identity_tombstone_service import identity_subject_digest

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


async def replace_email_with_github(factory, user, email):
    async with factory() as db:
        stored_email = await db.get(UserAuthIdentity, email.id)
        await db.delete(stored_email)
        db.add(
            UserAuthIdentity(
                user_id=user.id,
                provider="github",
                namespace="github.com",
                subject="10001",
                verified_at=utcnow(),
            )
        )
        await db.commit()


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
    payload = response.json()
    assert payload["reauthentication_required"]
    assert payload["status"] == "ok"
    assert payload["login_account"] == "owner@test.invalid"
    assert payload["login_account_type"] == "email"
    assert payload["email_verified"] is True
    async with factory() as db:
        first_subject = await db.scalar(
            select(UserAuthIdentity.subject).where(
                UserAuthIdentity.user_id == user.id,
                UserAuthIdentity.provider == "password",
            )
        )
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
    async with factory() as db:
        assert (
            await db.scalar(
                select(UserAuthIdentity.subject).where(
                    UserAuthIdentity.user_id == user.id,
                    UserAuthIdentity.provider == "password",
                )
            )
            == first_subject
        )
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
@pytest.mark.parametrize("username_marker", ["omitted", None, "", "   ", "\u3000"])
async def test_password_set_generates_for_omitted_or_blank_username(
    browser, username_marker
):
    client, factory, user, email, _ = browser
    await replace_email_with_github(factory, user, email)
    body = {"new_password": "abcdefgh", "step_up_token": await approve(client)}
    if username_marker != "omitted":
        body["username"] = username_marker
    response = await client.post(BASE + "/password/set", json=body)
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["reauthentication_required"] is True
    assert payload["login_account_type"] == "username"
    assert payload["email_verified"] is False
    generated = payload["login_account"]
    assert generated.startswith("mg-")
    assert generated == credentials.normalize_username(generated)[1]


@pytest.mark.asyncio
async def test_github_only_user_sets_password_silently_and_logs_in(browser):
    client, factory, user, email, _ = browser
    await replace_email_with_github(factory, user, email)
    response = await client.post(
        BASE + "/password/set",
        json={"new_password": "abcdefgh", "step_up_token": await approve(client)},
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    generated = payload["login_account"]
    assert payload["login_account_type"] == "username"
    assert payload["email_verified"] is False
    async with factory() as db:
        assert await db.scalar(select(func.count()).select_from(User)) == 1
        identities = (
            await db.scalars(
                select(UserAuthIdentity).where(UserAuthIdentity.user_id == user.id)
            )
        ).all()
        password_identity = next(i for i in identities if i.provider == "password")
        assert password_identity.subject == generated
        assert password_identity.namespace == "user"
        assert password_identity.verified_at is not None
        assert (
            await db.scalar(select(func.count()).select_from(UserPasswordCredential))
            == 1
        )
        assert all(
            token.revoked_at is not None
            for token in (await db.scalars(select(RefreshToken))).all()
        )
    login = await client.post(
        BASE + "/password/login",
        json={"account": generated, "password": "abcdefgh", "client": "web"},
    )
    assert login.status_code == 200, login.text
    assert login.json()["user"]["id"] == user.id
    displayed_identity = next(
        identity
        for identity in login.json()["user"]["identities"]
        if identity["provider"] == "password"
    )
    assert displayed_identity["masked_subject"] == generated


@pytest.mark.asyncio
async def test_github_reauth_and_session_refresh_keep_generated_alias(browser):
    client, factory, user, email, _ = browser
    await replace_email_with_github(factory, user, email)
    response = await client.post(
        BASE + "/password/set",
        json={"new_password": "abcdefgh", "step_up_token": await approve(client)},
    )
    assert response.status_code == 200, response.text
    generated = response.json()["login_account"]

    async with factory() as db:
        await identity_service.authenticate_identity(
            db,
            provider="github",
            namespace="github.com",
            subject="10001",
            allow_register=False,
        )
        raw_refresh = await token_service.create_refresh_token(db, user.id)
        token_record = await token_service.verify_refresh_token(db, raw_refresh)
        assert token_record is not None
        await token_service.rotate_refresh_token(db, token_record)
        await db.commit()
        subjects = (
            await db.scalars(
                select(UserAuthIdentity.subject).where(
                    UserAuthIdentity.user_id == user.id,
                    UserAuthIdentity.provider == "password",
                )
            )
        ).all()
        assert subjects == [generated]
        assert (
            await db.scalar(select(func.count()).select_from(UserPasswordCredential))
            == 1
        )


@pytest.mark.asyncio
async def test_unverified_email_is_not_returned_or_allowed_for_password_login(browser):
    client, factory, user, email, _ = browser
    async with factory() as db:
        stored_email = await db.get(UserAuthIdentity, email.id)
        stored_email.verified_at = None
        db.add(
            UserAuthIdentity(
                user_id=user.id,
                provider="github",
                namespace="github.com",
                subject="10002",
                verified_at=utcnow(),
            )
        )
        await db.commit()
    response = await client.post(
        BASE + "/password/set",
        json={"new_password": "abcdefgh", "step_up_token": await approve(client)},
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["login_account_type"] == "username"
    assert payload["email_verified"] is False
    assert payload["login_account"] != "owner@test.invalid"
    email_login = await client.post(
        BASE + "/password/login",
        json={
            "account": "owner@test.invalid",
            "password": "abcdefgh",
            "client": "web",
        },
    )
    assert email_login.status_code == 401
    name_login = await client.post(
        BASE + "/password/login",
        json={
            "account": payload["login_account"],
            "password": "abcdefgh",
            "client": "web",
        },
    )
    assert name_login.status_code == 200, name_login.text


@pytest.mark.asyncio
async def test_legacy_username_is_normalized_and_can_log_in(browser):
    client, factory, user, email, _ = browser
    await replace_email_with_github(factory, user, email)
    response = await client.post(
        BASE + "/password/set",
        json={
            "username": "  ＬＥＡＲＮＥＲ_２０２６  ",
            "new_password": "abcdefgh",
            "step_up_token": await approve(client),
        },
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["login_account"] == "learner_2026"
    assert payload["login_account_type"] == "username"
    assert payload["email_verified"] is False
    async with factory() as db:
        assert (
            await db.scalar(
                select(UserAuthIdentity.subject).where(
                    UserAuthIdentity.user_id == user.id,
                    UserAuthIdentity.provider == "password",
                )
            )
            == "learner_2026"
        )
    for account in ("LEARNER_2026", "  ｌｅａｒｎｅｒ＿２０２６ "):
        login = await client.post(
            BASE + "/password/login",
            json={"account": account, "password": "abcdefgh", "client": "web"},
        )
        assert login.status_code == 200, login.text


@pytest.mark.asyncio
async def test_generated_username_retries_on_identity_tombstone_and_race(
    browser, monkeypatch
):
    client, factory, user, email, _ = browser
    await replace_email_with_github(factory, user, email)
    hashed = await credentials.hash_user_password_async("abcdefgh")
    async with factory() as db:
        for index, subject in enumerate(("mg-collision1", "mg-race000003")):
            other = User(nickname=f"他人{index}")
            db.add(other)
            await db.flush()
            identity = UserAuthIdentity(
                user_id=other.id,
                provider="password",
                namespace="user",
                subject=subject,
                verified_at=utcnow(),
            )
            db.add(identity)
            await db.flush()
            db.add(
                UserPasswordCredential(
                    identity_id=identity.id,
                    password_hash=hashed,
                    password_changed_at=utcnow(),
                )
            )
        db.add(
            UserIdentityTombstone(
                provider="password",
                namespace="user",
                subject_digest=identity_subject_digest(
                    "password", "user", "mg-collision2"
                ),
            )
        )
        await db.commit()
    candidates = iter(
        ["mg-collision1", "mg-collision2", "mg-race000003", "mg-fresh000004"]
    )
    monkeypatch.setattr(credentials, "generate_username_candidate", lambda: next(candidates))
    original_find_identity = management.identity_service.find_identity

    async def racing_find_identity(db, *, provider, namespace, subject):
        if subject == "mg-race000003":
            return None
        return await original_find_identity(
            db, provider=provider, namespace=namespace, subject=subject
        )

    monkeypatch.setattr(
        management.identity_service, "find_identity", racing_find_identity
    )
    response = await client.post(
        BASE + "/password/set",
        json={"new_password": "abcdefgh", "step_up_token": await approve(client)},
    )
    assert response.status_code == 200, response.text
    assert response.json()["login_account"] == "mg-fresh000004"
    async with factory() as db:
        rows = (
            await db.scalars(
                select(UserAuthIdentity).where(
                    UserAuthIdentity.user_id == user.id,
                    UserAuthIdentity.provider == "password",
                )
            )
        ).all()
        assert [row.subject for row in rows] == ["mg-fresh000004"]
        assert (
            await db.scalar(
                select(func.count())
                .select_from(UserPasswordCredential)
                .where(UserPasswordCredential.identity_id == rows[0].id)
            )
            == 1
        )
        assert (
            await db.scalar(
                select(func.count())
                .select_from(UserAuthIdentity)
                .where(UserAuthIdentity.subject == "mg-race000003")
            )
            == 1
        )
        assert (
            await db.scalar(
                select(func.count()).select_from(UserIdentityTombstone)
            )
            == 1
        )
    login = await client.post(
        BASE + "/password/login",
        json={
            "account": "mg-fresh000004",
            "password": "abcdefgh",
            "client": "web",
        },
    )
    assert login.status_code == 200, login.text


@pytest.mark.asyncio
async def test_generated_username_exhaustion_leaves_no_partial_identity(browser, monkeypatch):
    _, factory, user, email, _ = browser
    await replace_email_with_github(factory, user, email)
    hashed = await credentials.hash_user_password_async("abcdefgh")
    async with factory() as db:
        other = User(nickname="他人")
        db.add(other)
        await db.flush()
        identity = UserAuthIdentity(
            user_id=other.id,
            provider="password",
            namespace="user",
            subject="mg-alreadyused",
            verified_at=utcnow(),
        )
        db.add(identity)
        await db.flush()
        db.add(
            UserPasswordCredential(
                identity_id=identity.id,
                password_hash=hashed,
                password_changed_at=utcnow(),
            )
        )
        await db.commit()
    monkeypatch.setattr(
        credentials, "generate_username_candidate", lambda: "mg-alreadyused"
    )
    async with factory() as db:
        with pytest.raises(HTTPException) as exc:
            await management.set_password(db, user.id, None, "abcdefgh")
        assert exc.value.status_code == 409
        await db.rollback()
    async with factory() as db:
        assert (
            await db.scalar(
                select(func.count())
                .select_from(UserAuthIdentity)
                .where(
                    UserAuthIdentity.user_id == user.id,
                    UserAuthIdentity.provider == "password",
                )
            )
            == 0
        )
        assert (
            await db.scalar(select(func.count()).select_from(UserPasswordCredential))
            == 1
        )
        assert all(
            token.revoked_at is None
            for token in (await db.scalars(select(RefreshToken))).all()
        )


@pytest.mark.asyncio
async def test_generated_alias_and_verified_email_are_both_usable_after_set(browser):
    client, factory, user, email, _ = browser
    response = await client.post(
        BASE + "/password/set",
        json={
            "new_password": "learn 2027",
            "step_up_token": await approve(client),
        },
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["login_account"] == "owner@test.invalid"
    assert payload["login_account_type"] == "email"
    assert payload["email_verified"] is True

    async with factory() as db:
        generated = await db.scalar(
            select(UserAuthIdentity.subject).where(
                UserAuthIdentity.user_id == user.id,
                UserAuthIdentity.provider == "password",
            )
        )
        assert generated is not None
        assert generated.startswith("mg-")
    for account in ("owner@test.invalid", generated):
        login = await client.post(
            BASE + "/password/login",
            json={
                "account": account,
                "password": "learn 2027",
                "client": "web",
            },
        )
        assert login.status_code == 200, login.text
        assert login.json()["user"]["id"] == user.id


@pytest.mark.asyncio
async def test_password_set_accepts_unicode_spaces_and_enforces_bounds(browser):
    client, factory, user, email, _ = browser
    await replace_email_with_github(factory, user, email)
    for invalid in ("1234567", "学" * 25):
        rejected = await client.post(
            BASE + "/password/set",
            json={
                "new_password": invalid,
                "step_up_token": await approve(client),
            },
        )
        assert rejected.status_code == 422
    async with factory() as db:
        assert (
            await db.scalar(select(func.count()).select_from(UserPasswordCredential))
            == 0
        )

    accepted_value = "考研 学习 2027"
    accepted = await client.post(
        BASE + "/password/set",
        json={
            "new_password": accepted_value,
            "step_up_token": await approve(client),
        },
    )
    assert accepted.status_code == 200, accepted.text
    login = await client.post(
        BASE + "/password/login",
        json={
            "account": accepted.json()["login_account"],
            "password": accepted_value,
            "client": "web",
        },
    )
    assert login.status_code == 200, login.text


@pytest.mark.asyncio
async def test_delete_password_then_reset_generates_new_alias(browser, monkeypatch):
    client, factory, user, email, session = browser
    await replace_email_with_github(factory, user, email)
    candidates = iter(["mg-firstalias01", "mg-secondalias2"])
    monkeypatch.setattr(
        credentials, "generate_username_candidate", lambda: next(candidates)
    )
    first = await client.post(
        BASE + "/password/set",
        json={"new_password": "abcdefgh", "step_up_token": await approve(client)},
    )
    assert first.status_code == 200, first.text
    first_alias = first.json()["login_account"]
    assert first_alias == "mg-firstalias01"
    login = await client.post(
        BASE + "/password/login",
        json={"account": first_alias, "password": "abcdefgh", "client": "web"},
    )
    assert login.status_code == 200, login.text
    client.headers["Authorization"] = "Bearer " + login.json()["access_token"]
    deleted = await client.request(
        "DELETE", BASE + "/password", json={"step_up_token": await approve(client)}
    )
    assert deleted.status_code == 200, deleted.text
    async with factory() as db:
        assert (
            await db.scalar(
                select(func.count())
                .select_from(UserAuthIdentity)
                .where(
                    UserAuthIdentity.user_id == user.id,
                    UserAuthIdentity.provider == "password",
                )
            )
            == 0
        )
        assert (
            await db.scalar(select(func.count()).select_from(UserPasswordCredential))
            == 0
        )
    await session()
    second = await client.post(
        BASE + "/password/set",
        json={"new_password": "abcdefgh", "step_up_token": await approve(client)},
    )
    assert second.status_code == 200, second.text
    second_alias = second.json()["login_account"]
    assert second_alias == "mg-secondalias2"
    old_login = await client.post(
        BASE + "/password/login",
        json={"account": first_alias, "password": "abcdefgh", "client": "web"},
    )
    new_login = await client.post(
        BASE + "/password/login",
        json={"account": second_alias, "password": "abcdefgh", "client": "web"},
    )
    assert old_login.status_code == 401
    assert new_login.status_code == 200, new_login.text


@pytest.mark.asyncio
async def test_concurrent_password_set_creates_one_identity(browser):
    _, factory, user, email, _ = browser
    await replace_email_with_github(factory, user, email)

    async def set_once():
        async with factory() as db:
            return await management.set_password(db, user.id, None, "abcdefgh")

    results = await asyncio.gather(set_once(), set_once(), return_exceptions=True)
    successes = [result for result in results if isinstance(result, management.PasswordSetResult)]
    failures = [result for result in results if isinstance(result, HTTPException)]
    assert len(successes) == 1
    assert len(failures) == 1
    assert failures[0].status_code == 409
    async with factory() as db:
        password_identities = (
            await db.scalars(
                select(UserAuthIdentity).where(
                    UserAuthIdentity.user_id == user.id,
                    UserAuthIdentity.provider == "password",
                )
            )
        ).all()
        assert [item.subject for item in password_identities] == [
            successes[0].login_account
        ]
        assert (
            await db.scalar(select(func.count()).select_from(UserPasswordCredential))
            == 1
        )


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
    async with factory() as db:
        assert (
            await db.scalar(select(func.count()).select_from(UserPasswordCredential))
            == 0
        )
    body["username"] = "another"
    assert (await client.post(BASE + "/password/set", json=body)).status_code == 401


@pytest.mark.asyncio
async def test_manual_username_rejects_casefolded_and_tombstoned_aliases(browser):
    client, factory, user, email, _ = browser
    await replace_email_with_github(factory, user, email)
    async with factory() as db:
        other = User(nickname="他人")
        db.add(other)
        await db.flush()
        db.add(
            UserAuthIdentity(
                user_id=other.id,
                provider="password",
                namespace="user",
                subject="casefolded",
                verified_at=utcnow(),
            )
        )
        db.add(
            UserIdentityTombstone(
                provider="password",
                namespace="user",
                subject_digest=identity_subject_digest(
                    "password", "user", "retired"
                ),
            )
        )
        await db.commit()

    for candidate in ("  ＣＡＳＥＦＯＬＤＥＤ  ", "RETIRED"):
        response = await client.post(
            BASE + "/password/set",
            json={
                "username": candidate,
                "new_password": "abcdefgh",
                "step_up_token": await approve(client),
            },
        )
        assert response.status_code == 409
    async with factory() as db:
        assert (
            await db.scalar(
                select(func.count())
                .select_from(UserAuthIdentity)
                .where(
                    UserAuthIdentity.user_id == user.id,
                    UserAuthIdentity.provider == "password",
                )
            )
            == 0
        )
        assert (
            await db.scalar(select(func.count()).select_from(UserPasswordCredential))
            == 0
        )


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
@pytest.mark.parametrize("username", [None, "new.login"])
async def test_cache_failure_rolls_back_new_credential_and_identity(
    browser, monkeypatch, username
):
    client, factory, user, _, _ = browser

    async def unavailable(user_id):
        raise RuntimeError("revocation unavailable")

    monkeypatch.setattr(management, "set_user_nbf", unavailable)
    async with factory() as db:
        with pytest.raises(RuntimeError, match="revocation unavailable"):
            await management.set_password(db, user.id, username, PASSWORD)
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
