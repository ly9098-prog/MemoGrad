import asyncio
import json
import re

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1 import auth_password
from app.core.cache import cache
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.time_utils import utcnow
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.models.user_password import UserPasswordCredential
from app.models.user_security_event import UserSecurityEvent
from app.services import (
    email_otp_service,
    slider_captcha_service,
    user_auth_service,
    user_password_service,
)

TEST_PASSWORD = "MemoGrad" + "2026#Test"


@pytest_asyncio.fixture()
async def password_client(tmp_path, monkeypatch):
    import app.models  # noqa: F401

    monkeypatch.setattr(cache, "_enabled", False)
    cache._local.clear()
    monkeypatch.setattr(settings, "USER_WEB_BASE_URL", "http://user.test")
    monkeypatch.setattr(
        email_otp_service.secrets, "randbelow", lambda bound: 123456 % bound
    )

    async def deliver(**kwargs):
        return None

    async def consume_ticket(**kwargs):
        return None

    monkeypatch.setattr(email_otp_service, "send_auth_email", deliver)
    monkeypatch.setattr(slider_captcha_service, "consume_ticket", consume_ticket)

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'password.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr("app.core.database.async_session", factory)

    async def database():
        async with factory() as session:
            yield session

    app = FastAPI()
    app.include_router(auth_password.router)
    app.dependency_overrides[get_db] = database
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://user.test",
        headers={"Origin": "http://user.test"},
    ) as client:
        yield client, factory
    await engine.dispose()
    cache._local.clear()


async def security_event_actions(factory, *, status: str | None = None):
    async with factory() as db:
        query = select(UserSecurityEvent.action).order_by(UserSecurityEvent.id)
        if status is not None:
            query = query.where(UserSecurityEvent.status == status)
        return list((await db.scalars(query)).all())


def registration_payload(
    *,
    username: str = "study-user",
    email: str = "study@example.com",
    password: str = TEST_PASSWORD,
) -> dict:
    return {
        "username": username,
        "email": email,
        "password": password,
        "captcha_ticket": "a" * 32,
        "accepted_terms": True,
        "agreement_version": settings.USER_AGREEMENT_VERSION,
        "privacy_version": settings.PRIVACY_POLICY_VERSION,
    }


@pytest.mark.asyncio
@pytest.mark.parametrize("legacy_challenge", [False, True])
async def test_password_registration_verifies_email_and_logs_in(
    password_client, monkeypatch, legacy_challenge
):
    client, _factory = password_client
    started = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(),
    )
    assert started.status_code == 200, started.json()

    challenge = await cache.get_strict(
        email_otp_service._challenge_key(started.json()["challenge_id"])
    )
    assert challenge["metadata"]["username"] == "study-user"
    assert "username_display" not in challenge["metadata"]
    serialized = json.dumps(challenge)
    assert TEST_PASSWORD not in serialized
    assert challenge["metadata"]["password_hash"].startswith("$2")

    if legacy_challenge:
        consume_otp = email_otp_service.consume_otp

        async def consume_legacy(**kwargs):
            result = await consume_otp(**kwargs)
            result["metadata"]["username_display"] = "study-user"
            return result

        monkeypatch.setattr(email_otp_service, "consume_otp", consume_legacy)

    verified = await client.post(
        "/api/v1/auth/password/register/verify",
        json={
            "challenge_id": started.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
    )
    assert verified.status_code == 200, verified.json()
    assert re.fullmatch(r"用户[1-9]\d{7}", verified.json()["user"]["nickname"])
    assert {
        identity["provider"] for identity in verified.json()["user"]["identities"]
    } == {"email", "password"}
    assert client.cookies.get("user_refresh_token")

    logged_in = await client.post(
        "/api/v1/auth/password/login",
        json={
            "account": "STUDY-USER",
            "password": TEST_PASSWORD,
            "client": "web",
        },
    )
    assert logged_in.status_code == 200, logged_in.json()
    assert logged_in.json()["user"]["id"] == verified.json()["user"]["id"]
    assert logged_in.json()["user"]["nickname"] == verified.json()["user"]["nickname"]

    email_login = await client.post(
        "/api/v1/auth/password/login",
        json={
            "account": "study@example.com",
            "password": TEST_PASSWORD,
            "client": "web",
        },
    )
    assert email_login.status_code == 200
    assert (await security_event_actions(_factory, status="success")).count(
        "user.session.issued"
    ) == 3


@pytest.mark.asyncio
async def test_password_login_rejects_wrong_password_without_exposing_account_state(
    password_client,
):
    client, _factory = password_client
    started = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(),
    )
    verified = await client.post(
        "/api/v1/auth/password/register/verify",
        json={
            "challenge_id": started.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
    )
    assert verified.status_code == 200

    wrong = await client.post(
        "/api/v1/auth/password/login",
        json={
            "account": "study-user",
            "password": "WrongPassword9!",
            "client": "web",
        },
    )
    unknown = await client.post(
        "/api/v1/auth/password/login",
        json={
            "account": "missing-user",
            "password": "WrongPassword9!",
            "client": "web",
        },
    )
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json()["detail"] == unknown.json()["detail"] == "账号或密码错误"
    assert (await security_event_actions(_factory, status="failed")).count(
        "user.auth.failed"
    ) == 2


@pytest.mark.asyncio
async def test_registration_conflict_is_only_revealed_after_verification(
    password_client,
):
    client, _factory = password_client
    first = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(),
    )
    verified = await client.post(
        "/api/v1/auth/password/register/verify",
        json={
            "challenge_id": first.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
    )
    assert verified.status_code == 200

    # 起始接口对已存在的用户名也返回 200，避免注册接口枚举账号。
    duplicate_start = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(email="another@example.com"),
    )
    assert duplicate_start.status_code == 200

    duplicate = await client.post(
        "/api/v1/auth/password/register/verify",
        json={
            "challenge_id": duplicate_start.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
    )
    assert duplicate.status_code == 409
    # 冲突原因不区分用户名/邮箱。
    assert duplicate.json()["detail"] == "注册信息不可用，请检查后重试"


@pytest.mark.asyncio
async def test_registration_start_does_not_reveal_an_existing_email(password_client):
    client, _factory = password_client
    first = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(),
    )
    verified = await client.post(
        "/api/v1/auth/password/register/verify",
        json={
            "challenge_id": first.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
    )
    assert verified.status_code == 200
    await cache.delete_strict(
        email_otp_service._resend_key("user", "register", "study@example.com")
    )

    duplicate_start = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(username="other-user"),
    )
    assert duplicate_start.status_code == 200

    duplicate = await client.post(
        "/api/v1/auth/password/register/verify",
        json={
            "challenge_id": duplicate_start.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"] == "注册信息不可用，请检查后重试"


@pytest.mark.asyncio
async def test_registration_start_is_rate_limited_per_ip(password_client, monkeypatch):
    client, _factory = password_client
    monkeypatch.setattr(settings, "PASSWORD_REGISTER_START_IP_HOURLY_LIMIT", 1)

    first = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(),
    )
    assert first.status_code == 200

    limited = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(username="other-user", email="other@example.com"),
    )
    assert limited.status_code == 429


@pytest.mark.asyncio
async def test_password_login_rate_limits_repeated_failures(password_client):
    client, _factory = password_client
    started = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(),
    )
    verified = await client.post(
        "/api/v1/auth/password/register/verify",
        json={
            "challenge_id": started.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
    )
    assert verified.status_code == 200

    for _attempt in range(5):
        response = await client.post(
            "/api/v1/auth/password/login",
            json={
                "account": "study-user",
                "password": "WrongPassword9!",
                "client": "web",
            },
        )
        assert response.status_code == 401

    locked = await client.post(
        "/api/v1/auth/password/login",
        json={
            "account": "STUDY-USER",
            "password": TEST_PASSWORD,
            "client": "web",
        },
    )
    assert locked.status_code == 429
    assert locked.headers["retry-after"] == str(settings.USER_LOGIN_WINDOW_SEC)
    assert "user.auth.blocked" in await security_event_actions(
        _factory, status="blocked"
    )


@pytest.mark.asyncio
async def test_password_login_shares_one_limit_across_username_and_email_aliases(
    password_client,
    monkeypatch,
):
    client, _factory = password_client

    async def skip_simulated_hash(_password):
        return None

    monkeypatch.setattr(
        user_password_service,
        "simulate_password_verify",
        skip_simulated_hash,
    )
    started = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(),
    )
    verified = await client.post(
        "/api/v1/auth/password/register/verify",
        json={
            "challenge_id": started.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
    )
    assert verified.status_code == 200

    for account in (
        "study-user",
        "study@example.com",
        "STUDY-USER",
        "study@example.com",
        "study-user",
    ):
        response = await client.post(
            "/api/v1/auth/password/login",
            json={
                "account": account,
                "password": "WrongPassword9!",
                "client": "web",
            },
        )
        assert response.status_code == 401

    alias_rejected = await client.post(
        "/api/v1/auth/password/login",
        json={
            "account": "study@example.com",
            "password": TEST_PASSWORD,
            "client": "web",
        },
    )
    assert alias_rejected.status_code == 401
    assert alias_rejected.json()["detail"] == "账号或密码错误"

    for index in range(6):
        missing = await client.post(
            "/api/v1/auth/password/login",
            json={
                "account": f"unknown-{index}",
                "password": "WrongPassword9!",
                "client": "web",
            },
        )
        assert missing.status_code == 401
        assert missing.json()["detail"] == "账号或密码错误"


@pytest.mark.asyncio
async def test_password_login_success_clears_all_identity_alias_failures(
    password_client,
):
    client, _factory = password_client
    started = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(),
    )
    verified = await client.post(
        "/api/v1/auth/password/register/verify",
        json={
            "challenge_id": started.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
    )
    assert verified.status_code == 200

    for _attempt in range(4):
        response = await client.post(
            "/api/v1/auth/password/login",
            json={
                "account": "study-user",
                "password": "WrongPassword9!",
                "client": "web",
            },
        )
        assert response.status_code == 401

    email_success = await client.post(
        "/api/v1/auth/password/login",
        json={
            "account": "study@example.com",
            "password": TEST_PASSWORD,
            "client": "web",
        },
    )
    assert email_success.status_code == 200

    one_more_failure = await client.post(
        "/api/v1/auth/password/login",
        json={
            "account": "study-user",
            "password": "WrongPassword9!",
            "client": "web",
        },
    )
    assert one_more_failure.status_code == 401
    recovered = await client.post(
        "/api/v1/auth/password/login",
        json={
            "account": "study-user",
            "password": TEST_PASSWORD,
            "client": "web",
        },
    )
    assert recovered.status_code == 200


@pytest.mark.asyncio
async def test_password_login_rate_limits_account_spraying_from_one_ip(
    password_client,
    monkeypatch,
):
    client, _factory = password_client

    async def skip_simulated_hash(_password):
        return None

    monkeypatch.setattr(
        user_password_service,
        "simulate_password_verify",
        skip_simulated_hash,
    )
    for index in range(settings.USER_LOGIN_MAX_FAILURES):
        response = await client.post(
            "/api/v1/auth/password/login",
            json={
                "account": f"missing-{index}",
                "password": "WrongPassword9!",
                "client": "web",
            },
        )
        assert response.status_code == 401

    blocked = await client.post(
        "/api/v1/auth/password/login",
        json={
            "account": "missing-final",
            "password": "WrongPassword9!",
            "client": "web",
        },
    )
    assert blocked.status_code == 429
    assert blocked.headers["retry-after"] == str(settings.USER_LOGIN_WINDOW_SEC)


@pytest.mark.asyncio
async def test_password_login_reserves_rate_limit_before_concurrent_verification(
    password_client,
):
    client, _factory = password_client
    payload = registration_payload(
        username="parallel-user",
        email="parallel@example.com",
    )
    started = await client.post(
        "/api/v1/auth/password/register/start",
        json=payload,
    )
    verified = await client.post(
        "/api/v1/auth/password/register/verify",
        json={
            "challenge_id": started.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
    )
    assert verified.status_code == 200

    responses = await asyncio.gather(
        *[
            client.post(
                "/api/v1/auth/password/login",
                json={
                    "account": "parallel-user",
                    "password": "wrong-password",
                    "client": "web",
                },
            )
            for _attempt in range(12)
        ]
    )
    statuses = [response.status_code for response in responses]
    assert statuses.count(401) == 5
    assert statuses.count(429) == 7


async def _register_and_get_session(client, *, username="rotate-user", email="rotate@example.com"):
    started = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(username=username, email=email),
    )
    assert started.status_code == 200
    verified = await client.post(
        "/api/v1/auth/password/register/verify",
        json={
            "challenge_id": started.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
    )
    assert verified.status_code == 200
    return verified.json()


@pytest.mark.asyncio
async def test_user_password_change_rotates_and_revokes_sessions(password_client):
    client, _factory = password_client
    session = await _register_and_get_session(client)
    headers = {"Authorization": f"Bearer {session['access_token']}"}
    new_password = "2026#Test" + "Rotated"

    changed = await client.post(
        "/api/v1/auth/password/change",
        json={
            "current_password": TEST_PASSWORD,
            "new_password": new_password,
        },
        headers=headers,
    )
    assert changed.status_code == 200, changed.json()
    assert changed.json()["reauthentication_required"] is True

    old_login = await client.post(
        "/api/v1/auth/password/login",
        json={"account": "rotate-user", "password": TEST_PASSWORD, "client": "web"},
    )
    new_login = await client.post(
        "/api/v1/auth/password/login",
        json={"account": "rotate-user", "password": new_password, "client": "web"},
    )
    assert old_login.status_code == 401
    assert new_login.status_code == 200


@pytest.mark.asyncio
async def test_user_password_reset_requires_step_up(password_client):
    client, _factory = password_client
    session = await _register_and_get_session(client, username="reset-user", email="reset@example.com")
    headers = {"Authorization": f"Bearer {session['access_token']}"}
    email_identity = next(
        item for item in session["user"]["identities"] if item["provider"] == "email"
    )
    proof = await user_auth_service.issue_step_up_token(
        session["user"]["id"], email_identity["id"]
    )

    missing = await client.post(
        "/api/v1/auth/password/reset",
        json={"new_password": "2026#Test" + "Reset"},
        headers=headers,
    )
    assert missing.status_code == 422

    rejected = await client.post(
        "/api/v1/auth/password/reset",
        json={
            "step_up_token": "x" * 32,
            "new_password": "2026#Test" + "Reset",
        },
        headers=headers,
    )
    assert rejected.status_code == 401
    assert "user.security.password_reset_failed" in await security_event_actions(
        _factory, status="failed"
    )

    reset = await client.post(
        "/api/v1/auth/password/reset",
        json={
            "step_up_token": proof,
            "new_password": "2026#Test" + "Reset",
        },
        headers=headers,
    )
    assert reset.status_code == 200, reset.json()

    login = await client.post(
        "/api/v1/auth/password/login",
        json={
            "account": "reset-user",
            "password": "2026#Test" + "Reset",
            "client": "web",
        },
    )
    assert login.status_code == 200


@pytest.mark.parametrize(
    "password",
    [
        "abcdefgh",
        "12345678",
        "ab cd ef",
        "考研 学习 2027",
        "😀" * 8,
        "学" * 24,
    ],
)
def test_user_password_policy_accepts_simple_unicode_and_spaces(password):
    user_password_service.validate_user_password(password)


@pytest.mark.parametrize("password", ["1234567", "😀" * 7])
def test_user_password_policy_rejects_below_minimum_length(password):
    with pytest.raises(ValueError, match="至少需要 8"):
        user_password_service.validate_user_password(password)


@pytest.mark.parametrize("password", ["a" * 73, "学" * 25, "学" * 24 + "a"])
def test_user_password_policy_rejects_more_than_72_utf8_bytes(password):
    with pytest.raises(ValueError, match="72 字节"):
        user_password_service.validate_user_password(password)


def test_username_and_login_account_normalization():
    assert user_password_service.normalize_username("  ＬＥＡＲＮＥＲ_２０２６ ") == (
        "LEARNER_2026",
        "learner_2026",
    )
    assert user_password_service.normalize_optional_username(None) is None
    assert user_password_service.normalize_optional_username("  \u3000 ") is None
    assert user_password_service.normalize_optional_username("  Ｆｏｏ  ") == (
        "Foo",
        "foo",
    )
    assert user_password_service.normalize_login_account(
        "  ＬＥＡＲＮＥＲ_２０２６ "
    ) == ("password", "learner_2026")
    assert user_password_service.normalize_login_account(
        " owner@ＴＥＳＴ．ＩＮＶＡＬＩＤ "
    ) == ("email", "owner@test.invalid")


def test_generate_username_candidate_is_valid_and_not_sequential():
    candidates = [
        user_password_service.generate_username_candidate() for _ in range(120)
    ]
    assert all(candidate.startswith("mg-") for candidate in candidates)
    assert all(len(candidate) == 15 for candidate in candidates)
    assert all(
        user_password_service.normalize_username(candidate)[1] == candidate
        for candidate in candidates
    )
    assert len(set(candidates)) >= 115


@pytest.mark.asyncio
async def test_registration_accepts_eight_character_password(password_client):
    client, _factory = password_client
    started = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(password="abcdefgh"),
    )
    assert started.status_code == 200, started.json()
    verified = await client.post(
        "/api/v1/auth/password/register/verify",
        json={
            "challenge_id": started.json()["challenge_id"],
            "code": "123456",
            "client": "web",
        },
    )
    assert verified.status_code == 200, verified.json()
    login = await client.post(
        "/api/v1/auth/password/login",
        json={"account": "study-user", "password": "abcdefgh", "client": "web"},
    )
    assert login.status_code == 200


@pytest.mark.asyncio
@pytest.mark.parametrize("password", ["1234567", "学" * 25, "a" * 73])
async def test_registration_rejects_invalid_password(password_client, password):
    client, _factory = password_client
    started = await client.post(
        "/api/v1/auth/password/register/start",
        json=registration_payload(password=password),
    )
    assert started.status_code == 422


@pytest.mark.asyncio
async def test_password_change_accepts_simple_eight_character_password(password_client):
    client, _factory = password_client
    session = await _register_and_get_session(
        client, username="policy-user", email="policy@example.com"
    )
    headers = {"Authorization": f"Bearer {session['access_token']}"}
    for password in ("1234567", "学" * 25):
        rejected = await client.post(
            "/api/v1/auth/password/change",
            json={"current_password": TEST_PASSWORD, "new_password": password},
            headers=headers,
        )
        assert rejected.status_code == 422
    changed = await client.post(
        "/api/v1/auth/password/change",
        json={"current_password": TEST_PASSWORD, "new_password": "abcdefgh"},
        headers=headers,
    )
    assert changed.status_code == 200, changed.json()
    login = await client.post(
        "/api/v1/auth/password/login",
        json={"account": "policy-user", "password": "abcdefgh", "client": "web"},
    )
    assert login.status_code == 200


@pytest.mark.asyncio
async def test_password_reset_accepts_unicode_password(password_client):
    client, _factory = password_client
    session = await _register_and_get_session(
        client, username="policy-reset", email="policy-reset@example.com"
    )
    headers = {"Authorization": f"Bearer {session['access_token']}"}
    email_identity = next(
        item for item in session["user"]["identities"] if item["provider"] == "email"
    )
    proof = await user_auth_service.issue_step_up_token(
        session["user"]["id"], email_identity["id"]
    )
    for password in ("1234567", "学" * 25):
        rejected = await client.post(
            "/api/v1/auth/password/reset",
            json={"step_up_token": proof, "new_password": password},
            headers=headers,
        )
        assert rejected.status_code == 422
    unicode_password = "考研 学习 2027"
    reset = await client.post(
        "/api/v1/auth/password/reset",
        json={"step_up_token": proof, "new_password": unicode_password},
        headers=headers,
    )
    assert reset.status_code == 200, reset.json()
    login = await client.post(
        "/api/v1/auth/password/login",
        json={
            "account": "policy-reset",
            "password": unicode_password,
            "client": "web",
        },
    )
    assert login.status_code == 200


@pytest.mark.asyncio
async def test_login_accepts_existing_short_password_but_rejects_unverified_email(
    password_client,
):
    client, factory = password_client
    hashed = user_password_service.password_context.hash("old12")
    async with factory() as db:
        user = User(nickname="legacy")
        db.add(user)
        await db.flush()
        password_identity = UserAuthIdentity(
            user_id=user.id,
            provider="password",
            namespace="user",
            subject="legacy-user",
            verified_at=utcnow(),
        )
        db.add(password_identity)
        await db.flush()
        db.add(
            UserPasswordCredential(
                identity_id=password_identity.id,
                password_hash=hashed,
                password_changed_at=utcnow(),
            )
        )
        db.add(
            UserAuthIdentity(
                user_id=user.id,
                provider="email",
                namespace="user",
                subject="legacy@example.com",
                verified_at=None,
            )
        )
        await db.commit()
    login = await client.post(
        "/api/v1/auth/password/login",
        json={"account": "legacy-user", "password": "old12", "client": "web"},
    )
    assert login.status_code == 200, login.text
    email_login = await client.post(
        "/api/v1/auth/password/login",
        json={"account": "legacy@example.com", "password": "old12", "client": "web"},
    )
    assert email_login.status_code == 401
    overlong = await client.post(
        "/api/v1/auth/password/login",
        json={"account": "legacy-user", "password": "学" * 25, "client": "web"},
    )
    assert overlong.status_code == 422
