"""Two-party binding without website credentials, UnionID or super-admin."""

import asyncio
from datetime import timedelta

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1 import admin_wechat_binding, mini_admin_binding
from app.core.admin_security import (
    REFRESH_COOKIE_KEY,
    create_admin_refresh_token,
    create_admin_token,
    decode_admin_refresh_token,
    decode_admin_token,
    hash_admin_password,
    set_admin_user_nbf,
)
from app.core.cache import CacheUnavailableError, cache
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import (
    authenticate_user_token,
    create_token,
    read_user_nbf,
    set_user_nbf,
)
from app.core.time_utils import utcnow
from app.models.admin import AdminUser, AuditLog, Role
from app.models.admin_mini_binding_request import AdminMiniBindingRequest
from app.models.app_user_admin_binding import AppUserAdminBinding
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.services import admin_wechat_binding_service as binding
from app.services import user_service

PATH = "/api/admin/v1/auth/wechat-binding"
MINI = "/api/v1/auth/admin-binding"
PWD = "fixture-admin-credential"
BODY = {"current_password": PWD}


@pytest_asyncio.fixture
async def flow(tmp_path, monkeypatch):
    import app.models  # noqa: F401

    for key, value in {
        "APP_ENV": "test",
        "ADMIN_WEB_BASE_URL": "http://admin.test",
        "WECHAT_WEB_ENABLED": False,
        "WECHAT_WEB_APP_ID": "",
        "WECHAT_WEB_APP_SECRET": "",
        "WECHAT_OPEN_PLATFORM_NAMESPACE": "",
        "WECHAT_APP_ID": "mini-app",
        "WECHAT_APP_SECRET": "test-mini",
        "ADMIN_MINI_BINDING_ENABLED": True,
        "ADMIN_MINI_BINDING_CLIENT_READY": True,
    }.items():
        monkeypatch.setattr(settings, key, value)
    monkeypatch.setattr(cache, "_enabled", False)
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'binding.db'}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def database():
        async with factory() as db:
            yield db

    app = FastAPI()
    app.include_router(admin_wechat_binding.router)
    app.include_router(mini_admin_binding.router)
    app.dependency_overrides[get_db] = database
    async with factory() as db:
        role = Role(name="editor", display_name="编辑")
        db.add(role)
        await db.flush()
        admin = AdminUser(
            username="editor", role_id=role.id, password_hash=hash_admin_password(PWD)
        )
        user = User(nickname="原学习账号")
        db.add_all([admin, user])
        await db.flush()
        db.add(
            UserAuthIdentity(
                user_id=user.id,
                provider="wechat",
                namespace="mini-app",
                subject="original-mini",
                verified_at=utcnow(),
            )
        )
        db.add(
            RefreshToken(
                user_id=user.id,
                token_hash="fixture",
                expires_at=utcnow() + timedelta(days=1),
            )
        )
        await db.commit()

    async def subject(code):
        return "original-mini" if code == "wx-fixture" else "wrong-mini"

    monkeypatch.setattr(user_service, "resolve_wechat_subject", subject)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://admin.test",
        headers={"Authorization": f"Bearer {create_admin_token(admin)}"},
    ) as client:
        client.cookies.set(
            REFRESH_COOKIE_KEY,
            create_admin_refresh_token(admin),
            domain="admin.test",
            path="/api/admin/v1/auth",
        )
        client._binding_factory = factory
        yield client, factory, admin, user
    await engine.dispose()


def mini_headers(user):
    return {"Authorization": f"Bearer {create_token(user.id)[0]}"}


async def start(client, *, direct=False):
    result = await client.post(f"{PATH}/start", json=await slider_ticket(client))
    assert result.status_code == 200, result.text
    row = result.json()
    if not direct:
        # Pre-release requests retain their original two-sided consent contract.
        async with client._binding_factory() as db:
            saved = await db.get(AdminMiniBindingRequest, row["request_id"])
            saved.admin_context = {
                k: v for k, v in saved.admin_context.items() if k != "completion_mode"
            }
            await db.commit()
    return row


async def slider_ticket(client, headers=None):
    challenge = await client.post(f"{PATH}/captcha/slider/start", headers=headers)
    assert challenge.status_code == 200, challenge.text
    challenge_id = challenge.json()["captcha_id"]
    saved = await cache.get_strict(f"auth:slider:challenge:{challenge_id}")
    verified = await client.post(
        f"{PATH}/captcha/slider/verify",
        headers=headers,
        json={
            "captcha_id": challenge_id,
            "x": saved["target_x"],
            "y": saved["target_y"],
            "trajectory": [
                {"x": saved["thumb_x"], "y": saved["thumb_y"], "t": 0},
                {"x": saved["target_x"], "y": saved["target_y"], "t": 300},
            ],
        },
    )
    assert verified.status_code == 200, verified.text
    return {"captcha_ticket": verified.json()["ticket"]}


async def confirm(client, user, row, *, agree=True, code="wx-fixture"):
    return await client.post(
        f"{MINI}/decision",
        json={"locator": row["request_id"], "code": code, "agree": agree},
        headers=mini_headers(user),
    )


async def ready(client, user):
    row = await start(client)
    result = await confirm(client, user, row)
    assert result.status_code == 200, result.text
    return row


@pytest.mark.asyncio
async def test_status_reads_account_after_waiting_for_binding_completion(flow, monkeypatch):
    from app.services import admin_mini_binding_service as binding_flow

    client, factory, _, user = flow
    await ready(client, user)
    original = binding_flow.owner_request

    async def complete_while_waiting(db, principal, request, request_id):
        row = await original(db, principal, request, request_id)
        await binding_flow.complete(db, principal, request, row)
        return row

    monkeypatch.setattr(binding_flow, "owner_request", complete_while_waiting)
    result = await client.get(PATH)
    assert result.status_code == 200, result.text
    assert result.json()["request"]["state"] == "bound"
    assert result.json()["account"]["id"] == user.id
    assert await count(factory, AuditLog) == 1


async def count(factory, model):
    async with factory() as db:
        return await db.scalar(select(func.count()).select_from(model))


@pytest.mark.asyncio
async def test_slider_ticket_is_required_one_use_and_bound_to_admin_session(flow):
    client, _, admin, _ = flow
    assert (await client.post(f"{PATH}/start", json=BODY)).status_code == 422
    ticket = await slider_ticket(client)
    other_headers = {"Authorization": f"Bearer {create_admin_token(admin)}"}
    assert (
        await client.post(f"{PATH}/start", json=ticket, headers=other_headers)
    ).status_code == 400
    assert (await client.post(f"{PATH}/start", json=ticket)).status_code == 200
    assert (await client.post(f"{PATH}/start", json=ticket)).status_code == 400


@pytest.mark.asyncio
async def test_status_receipt_observes_bound_after_old_user_session_is_revoked(flow):
    client, factory, _, user = flow
    row = await start(client)
    assert (
        await client.post(
            f"{MINI}/status",
            json={"request_id": row["request_id"], "status_token": "0" * 64},
        )
    ).status_code == 404
    old_headers = mini_headers(user)
    consent = (await confirm(client, user, row)).json()
    body = {"request_id": row["request_id"], "status_token": consent["status_token"]}
    assert (
        await client.post(f"{MINI}/status", json=body, headers={"Authorization": ""})
    ).json()["state"] == "mini_confirmed"
    assert (
        await client.post(f"{PATH}/complete", json={"request_id": row["request_id"]})
    ).status_code == 200
    assert (
        await client.post(
            f"{MINI}/lookup", json={"locator": row["request_id"]}, headers=old_headers
        )
    ).status_code == 401
    result = await client.post(
        f"{MINI}/status", json=body, headers={"Authorization": ""}
    )
    assert result.status_code == 200 and result.json()["state"] == "bound"
    assert set(result.json()) == {"request_id", "state", "expires_at"}
    assert result.headers["cache-control"] == "no-store"
    assert (
        await client.post(
            f"{MINI}/decision",
            json={"locator": row["request_id"], "code": "wx-fixture", "agree": True},
            headers={"Authorization": f"Bearer {body['status_token']}"},
        )
    ).status_code == 401
    async with factory() as db:
        saved = await db.get(AdminMiniBindingRequest, row["request_id"])
        saved.expires_at = utcnow() - timedelta(minutes=2)
        await db.commit()
    assert (await client.post(f"{MINI}/status", json=body)).status_code == 404


@pytest.mark.asyncio
async def test_explicit_double_consent_idempotent_complete_and_unlink(flow):
    client, factory, admin, user = flow
    assert (await client.get(PATH)).json()["enabled"] is True
    row = await start(client)
    assert row["qr_code"] is None
    lookup = await client.post(
        f"{MINI}/lookup", json={"locator": row["code"]}, headers=mini_headers(user)
    )
    assert lookup.status_code == 200, lookup.text
    assert lookup.json()["admin"]["role"] == "编辑"
    assert await count(factory, AppUserAdminBinding) == 0
    body = {"request_id": row["request_id"]}
    assert (await client.post(f"{PATH}/complete", json=body)).status_code == 409
    assert (await confirm(client, user, row)).json()["state"] == "mini_confirmed"
    assert (await confirm(client, user, row)).status_code == 200
    assert await count(factory, AppUserAdminBinding) == 0
    result = await client.post(f"{PATH}/complete", json=body)
    assert result.status_code == 200, result.text
    assert result.json()["state"] == "bound"
    assert result.json()["account"]["id"] == user.id
    assert (await client.post(f"{PATH}/complete", json=body)).json() == result.json()
    assert await count(factory, AuditLog) == 1
    assert await read_user_nbf(user.id) is not None
    async with factory() as db:
        mapping = await db.scalar(select(AppUserAdminBinding))
        assert (mapping.user_id, mapping.admin_user_id) == (user.id, admin.id)
        assert (await db.scalar(select(RefreshToken))).revoked_at is not None
        assert (
            await db.get(AdminMiniBindingRequest, row["request_id"])
        ).state == "bound"
    assert (await client.request("DELETE", PATH, json=BODY)).status_code == 204
    assert await count(factory, AppUserAdminBinding) == 0
    assert await count(factory, User) == await count(factory, UserAuthIdentity) == 1
    assert await count(factory, AuditLog) == 2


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
        "permissions",
        "disabled",
        "other-session",
        "different_admin",
    ],
)
async def test_original_admin_context_revalidated(flow, change):
    client, factory, admin, user = flow
    row = await ready(client, user)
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
        payload = decode_admin_refresh_token(client.cookies.get(REFRESH_COOKIE_KEY))
        key = "admin:jwt:blacklist" if change == "refresh" else "admin:refresh:used"
        await cache.set_strict(f"{key}:{payload['jti']}", 1, ttl=300)
    elif change == "other-session":
        client.headers["Authorization"] = f"Bearer {create_admin_token(admin)}"
    else:
        async with factory() as db:
            current = await db.get(AdminUser, admin.id)
            if change == "credential":
                current.password_hash = hash_admin_password("changed-credential")
            elif change == "role":
                current.role_id += 1
            elif change == "permissions":
                from app.models.admin import Permission, RolePermission

                permission = Permission(
                    name="fixture:new",
                    resource="fixture",
                    action="new",
                    category="fixture",
                )
                db.add(permission)
                await db.flush()
                db.add(
                    RolePermission(role_id=current.role_id, permission_id=permission.id)
                )
            elif change == "different_admin":
                current = AdminUser(
                    username="other",
                    role_id=admin.role_id,
                    password_hash=admin.password_hash,
                )
                db.add(current)
            else:
                current.is_active = False
            await db.commit()
            if change == "different_admin":
                client.headers["Authorization"] = (
                    f"Bearer {create_admin_token(current)}"
                )
    assert (
        await client.post(f"{PATH}/complete", json={"request_id": row["request_id"]})
    ).status_code in {401, 404}
    assert await count(factory, AppUserAdminBinding) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("change", ["banned", "erased", "identity", "nbf", "conflict"])
async def test_learning_target_revalidated(flow, change):
    client, factory, admin, user = flow
    row = await ready(client, user)
    if change == "nbf":
        await set_user_nbf(user.id)
    else:
        async with factory() as db:
            current = await db.get(User, user.id)
            if change == "banned":
                current.is_banned = True
            elif change == "erased":
                current.lifecycle_status = "erased"
            elif change == "identity":
                await db.delete(await db.scalar(select(UserAuthIdentity)))
            else:
                db.add(AppUserAdminBinding(user_id=user.id, admin_user_id=admin.id))
            await db.commit()
    result = await client.post(
        f"{PATH}/complete", json={"request_id": row["request_id"]}
    )
    assert result.status_code in {403, 409}, result.text
    assert await count(factory, AuditLog) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("end", ["cancel", "reject", "expire", "regenerate"])
async def test_terminal_requests_cannot_complete(flow, end):
    client, factory, _, user = flow
    row = await ready(client, user)
    body = {"request_id": row["request_id"]}
    if end == "cancel":
        assert (await client.post(f"{PATH}/cancel", json=body)).json()[
            "state"
        ] == "cancelled"
    elif end == "reject":
        assert (await confirm(client, user, row, agree=False)).json()[
            "state"
        ] == "cancelled"
    elif end == "regenerate":
        await start(client)
    else:
        async with factory() as db:
            (await db.get(AdminMiniBindingRequest, row["request_id"])).expires_at = (
                utcnow() - timedelta(seconds=1)
            )
            await db.commit()
    assert (await client.post(f"{PATH}/complete", json=body)).status_code == 409
    assert await count(factory, AppUserAdminBinding) == 0


@pytest.mark.asyncio
async def test_wrong_wechat_and_other_target_cannot_replace_or_cancel(flow):
    client, factory, _, user = flow
    row = await start(client)
    assert (await confirm(client, user, row, code="wrong")).status_code == 403
    await confirm(client, user, row)
    async with factory() as db:
        other = User(nickname="other")
        db.add(other)
        await db.flush()
        db.add(
            UserAuthIdentity(
                user_id=other.id,
                provider="wechat",
                namespace="mini-app",
                subject="wrong-mini",
                verified_at=utcnow(),
            )
        )
        await db.commit()
    for agree in (True, False):
        assert (
            await confirm(client, other, row, code="wrong", agree=agree)
        ).status_code == 409
    assert await count(factory, AppUserAdminBinding) == 0


@pytest.mark.asyncio
async def test_cache_failure_rolls_back_and_request_can_be_reconfirmed(
    flow, monkeypatch
):
    client, factory, _, user = flow
    row = await ready(client, user)

    async def unavailable(*args):
        raise CacheUnavailableError("fixture")

    monkeypatch.setattr(
        "app.services.admin_wechat_binding_service.set_user_nbf", unavailable
    )
    assert (
        await client.post(f"{PATH}/complete", json={"request_id": row["request_id"]})
    ).status_code == 503
    assert (
        await count(factory, AppUserAdminBinding) == await count(factory, AuditLog) == 0
    )
    async with factory() as db:
        assert (await db.scalar(select(RefreshToken))).revoked_at is None
        assert (
            await db.get(AdminMiniBindingRequest, row["request_id"])
        ).state == "mini_confirmed"


@pytest.mark.asyncio
async def test_concurrent_completion_returns_same_result_once(flow):
    client, factory, _, user = flow
    row = await ready(client, user)
    results = await asyncio.gather(
        *[
            client.post(f"{PATH}/complete", json={"request_id": row["request_id"]})
            for _ in range(2)
        ]
    )
    assert [r.status_code for r in results] == [200, 200]
    assert results[0].json() == results[1].json()
    assert (
        await count(factory, AppUserAdminBinding) == await count(factory, AuditLog) == 1
    )


@pytest.mark.asyncio
async def test_gates_origin_auth_and_rate_limits(flow, monkeypatch):
    client, _, _, user = flow
    assert (
        await client.post(f"{PATH}/start", json={"captcha_ticket": "0" * 32})
    ).status_code == 400
    assert (
        await client.post(
            f"{PATH}/start",
            json={"captcha_ticket": "0" * 32},
            headers={"Origin": "http://evil.test"},
        )
    ).status_code == 403
    row = await start(client)
    assert (
        await client.post(
            f"{MINI}/decision",
            json={
                "locator": row["code"],
                "code": "wx-fixture",
                "agree": True,
                "user_id": user.id,
            },
            headers=mini_headers(user),
        )
    ).status_code == 422
    assert (
        await client.post(
            f"{MINI}/decision",
            json={"locator": row["code"], "code": "wx-fixture", "agree": "yes"},
            headers=mini_headers(user),
        )
    ).status_code == 422
    assert (
        await client.post(
            f"{MINI}/decision",
            json={"locator": row["code"], "code": "wx-fixture", "agree": True},
        )
    ).status_code == 401
    failures = [
        await client.post(
            f"{MINI}/lookup",
            json={"locator": "UNKNOWN2345"},
            headers=mini_headers(user),
        )
        for _ in range(6)
    ]
    assert failures[-1].status_code == 429
    monkeypatch.setattr(settings, "ADMIN_MINI_BINDING_CLIENT_READY", False)
    assert (await client.get(PATH)).json()["enabled"] is False
    assert (
        await client.post(f"{PATH}/start", json={"captcha_ticket": "0" * 32})
    ).status_code == 503


@pytest.mark.asyncio
async def test_two_learning_users_racing_cannot_replace_the_winner(flow):
    client, factory, _, user = flow
    row = await start(client)
    async with factory() as db:
        other = User(nickname="other")
        db.add(other)
        await db.flush()
        db.add(
            UserAuthIdentity(
                user_id=other.id,
                provider="wechat",
                namespace="mini-app",
                subject="wrong-mini",
                verified_at=utcnow(),
            )
        )
        await db.commit()
    results = await asyncio.gather(
        confirm(client, user, row), confirm(client, other, row, code="wrong")
    )
    assert sorted(r.status_code for r in results) == [200, 409]
    winner = user if results[0].status_code == 200 else other
    current = await client.get(f"{PATH}/requests/{row['request_id']}")
    assert current.json()["account"]["id"] == winner.id
    assert await count(factory, AppUserAdminBinding) == 0


@pytest.mark.asyncio
async def test_two_admin_requests_racing_for_same_learning_user(flow):
    client, factory, admin, user = flow
    row = await ready(client, user)
    async with factory() as db:
        other = AdminUser(
            username="second-editor",
            role_id=admin.role_id,
            password_hash=admin.password_hash,
        )
        db.add(other)
        await db.commit()
    headers = {
        "Authorization": f"Bearer {create_admin_token(other)}",
        "Cookie": f"{REFRESH_COOKIE_KEY}={create_admin_refresh_token(other)}",
    }
    started = await client.post(
        f"{PATH}/start", json=await slider_ticket(client, headers), headers=headers
    )
    assert started.status_code == 200, started.text
    other_row = started.json()
    assert (await confirm(client, user, other_row)).status_code == 200
    results = await asyncio.gather(
        client.post(f"{PATH}/complete", json={"request_id": row["request_id"]}),
        client.post(
            f"{PATH}/complete",
            json={"request_id": other_row["request_id"]},
            headers=headers,
        ),
    )
    assert sorted(r.status_code for r in results) == [200, 409]
    assert (
        await count(factory, AppUserAdminBinding) == await count(factory, AuditLog) == 1
    )


@pytest.mark.asyncio
async def test_database_commit_failure_keeps_request_and_mapping_consistent(
    flow, monkeypatch
):
    from sqlalchemy.exc import SQLAlchemyError
    from sqlalchemy.ext.asyncio import AsyncSession

    client, factory, _, user = flow
    row = await ready(client, user)
    commit = AsyncSession.commit

    async def fail_final_commit(session):
        if any(
            isinstance(item, AdminMiniBindingRequest) and item.state == "bound"
            for item in session.dirty
        ):
            raise SQLAlchemyError("fixture commit unavailable")
        await commit(session)

    with monkeypatch.context() as scoped:
        scoped.setattr(AsyncSession, "commit", fail_final_commit)
        with pytest.raises(SQLAlchemyError):
            await client.post(
                f"{PATH}/complete", json={"request_id": row["request_id"]}
            )
    assert (
        await count(factory, AppUserAdminBinding) == await count(factory, AuditLog) == 0
    )
    async with factory() as db:
        assert (
            await db.get(AdminMiniBindingRequest, row["request_id"])
        ).state == "mini_confirmed"
        assert (await db.scalar(select(RefreshToken))).revoked_at is None
    # Redis may already have invalidated sessions; explicit fresh mini consent
    # recovers without inventing a cross-store atomic transaction.
    fresh, _ = create_token(user.id, issued_at=await read_user_nbf(user.id))
    result = await client.post(
        f"{MINI}/decision",
        json={"locator": row["request_id"], "code": "wx-fixture", "agree": True},
        headers={"Authorization": f"Bearer {fresh}"},
    )
    assert result.status_code == 200, result.text
    assert (
        await client.post(f"{PATH}/complete", json={"request_id": row["request_id"]})
    ).status_code == 200


@pytest.mark.asyncio
async def test_expired_confirmed_code_does_not_reveal_accounts_to_other_holders(flow):
    client, factory, _, user = flow
    row = await ready(client, user)
    async with factory() as db:
        (await db.get(AdminMiniBindingRequest, row["request_id"])).expires_at = (
            utcnow() - timedelta(seconds=1)
        )
        other = User(nickname="other")
        db.add(other)
        await db.flush()
        db.add(
            UserAuthIdentity(
                user_id=other.id,
                provider="wechat",
                namespace="mini-app",
                subject="other",
                verified_at=utcnow(),
            )
        )
        await db.commit()
    result = await client.post(
        f"{MINI}/lookup", json={"locator": row["code"]}, headers=mini_headers(other)
    )
    unknown = await client.post(
        f"{MINI}/lookup", json={"locator": "UNKNOWN2345"}, headers=mini_headers(other)
    )
    assert result.status_code == unknown.status_code == 409
    assert result.json() == unknown.json()


@pytest.mark.asyncio
async def test_expiry_during_finalization_rolls_back_all_database_effects(
    flow, monkeypatch
):
    from app.services import admin_mini_binding_service as service
    from app.services import admin_wechat_binding_service as binding_service

    client, factory, _, user = flow
    row = await ready(client, user)
    original = binding_service.set_user_nbf

    async def expire_after_invalidation(user_id):
        await original(user_id)
        monkeypatch.setattr(service, "utcnow", lambda: utcnow() + timedelta(minutes=6))

    monkeypatch.setattr(binding_service, "set_user_nbf", expire_after_invalidation)
    assert (
        await client.post(f"{PATH}/complete", json={"request_id": row["request_id"]})
    ).status_code == 409
    assert (
        await count(factory, AppUserAdminBinding) == await count(factory, AuditLog) == 0
    )
    async with factory() as db:
        assert (
            await db.get(AdminMiniBindingRequest, row["request_id"])
        ).state == "mini_confirmed"
        assert (await db.scalar(select(RefreshToken))).revoked_at is None


@pytest.mark.asyncio
async def test_polling_request_preserves_admin_profile_update_timestamp(flow):
    client, factory, admin, _ = flow
    past = utcnow() - timedelta(days=1)
    async with factory() as db:
        (await db.get(AdminUser, admin.id)).updated_at = past
        await db.commit()
    row = await start(client)
    assert (await client.get(f"{PATH}/requests/{row['request_id']}")).status_code == 200
    async with factory() as db:
        assert (await db.get(AdminUser, admin.id)).updated_at == past


@pytest.mark.asyncio
@pytest.mark.parametrize("endpoint", ["lookup", "decision"])
@pytest.mark.parametrize("change", ["nbf", "disabled", "access", "rotation"])
async def test_mini_admin_context_failure_preserves_learning_auth(
    flow, endpoint, change
):
    client, factory, admin, user = flow
    row = await ready(client, user)
    headers = mini_headers(user)
    if change == "nbf":
        await set_admin_user_nbf(admin.id)
    elif change == "disabled":
        async with factory() as db:
            (await db.get(AdminUser, admin.id)).is_active = False
            await db.commit()
    elif change == "access":
        payload = decode_admin_token(client.headers["Authorization"].split()[1])
        await cache.set_strict(f"admin:jwt:blacklist:{payload['jti']}", 1, ttl=300)
    else:
        payload = decode_admin_refresh_token(client.cookies.get(REFRESH_COOKIE_KEY))
        await cache.set_strict(f"admin:refresh:used:{payload['jti']}", 1, ttl=300)
    body = {"locator": row["request_id"]}
    if endpoint == "decision":
        body.update(code="wx-fixture", agree=True)
    result = await client.post(f"{MINI}/{endpoint}", json=body, headers=headers)
    assert result.status_code == 409, result.text
    assert "Web" in result.json()["detail"]
    async with factory() as db:
        current, _ = await authenticate_user_token(
            headers["Authorization"].split()[1], db
        )
        assert current.id == user.id
    assert await count(factory, AppUserAdminBinding) == 0


@pytest.mark.asyncio
async def test_mini_final_admin_recheck_does_not_mask_learning_401(flow, monkeypatch):
    from app.services import admin_wechat_authorization as authorization

    client, factory, admin, user = flow
    row = await start(client)
    validate = authorization.validate_admin
    calls = 0

    async def revoke_after_first_check(db, context):
        nonlocal calls
        calls += 1
        result = await validate(db, context)
        if calls == 1:
            await set_admin_user_nbf(admin.id)
        return result

    monkeypatch.setattr(authorization, "validate_admin", revoke_after_first_check)
    result = await confirm(client, user, row)
    assert calls == 2
    assert result.status_code == 409, result.text
    assert await count(factory, AppUserAdminBinding) == 0
    # A genuinely revoked learning token must still produce a learning-domain 401.
    headers = mini_headers(user)
    await set_user_nbf(user.id)
    result = await client.post(
        f"{MINI}/lookup", json={"locator": row["request_id"]}, headers=headers
    )
    assert result.status_code == 401, result.text


@pytest.mark.asyncio
async def test_crossed_fixed_targets_are_rejected_before_locking_callers(
    flow, monkeypatch
):
    from app.services import identity_service

    client, factory, admin, user = flow
    first = await ready(client, user)
    async with factory() as db:
        other_admin = AdminUser(
            username="crossed_editor",
            role_id=admin.role_id,
            password_hash=admin.password_hash,
        )
        other_user = User(nickname="另一个学习账号")
        db.add_all([other_admin, other_user])
        await db.flush()
        db.add(
            UserAuthIdentity(
                user_id=other_user.id,
                provider="wechat",
                namespace="mini-app",
                subject="wrong-mini",
                verified_at=utcnow(),
            )
        )
        await db.commit()
    headers = {
        "Authorization": f"Bearer {create_admin_token(other_admin)}",
        "Cookie": f"{REFRESH_COOKIE_KEY}={create_admin_refresh_token(other_admin)}",
    }
    started = await client.post(
        f"{PATH}/start", json=await slider_ticket(client, headers), headers=headers
    )
    assert started.status_code == 200, started.text
    second = started.json()
    async with factory() as db:
        saved = await db.get(AdminMiniBindingRequest, second["request_id"])
        saved.admin_context = {
            k: v for k, v in saved.admin_context.items() if k != "completion_mode"
        }
        await db.commit()
    assert (await confirm(client, other_user, second, code="wrong")).status_code == 200

    async def unexpected_caller_lock(*args, **kwargs):
        pytest.fail("A mismatched fixed target must not lock a second learning user")

    monkeypatch.setattr(identity_service, "_lock_user", unexpected_caller_lock)
    for agree in (True, False):
        results = await asyncio.gather(
            confirm(client, other_user, first, code="wrong", agree=agree),
            confirm(client, user, second, agree=agree),
        )
        assert [result.status_code for result in results] == [409, 409]
    async with factory() as db:
        assert (
            await db.get(AdminMiniBindingRequest, first["request_id"])
        ).user_id == user.id
        assert (
            await db.get(AdminMiniBindingRequest, second["request_id"])
        ).user_id == other_user.id
    assert (
        await count(factory, AppUserAdminBinding) == await count(factory, AuditLog) == 0
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("agent", ["test-client", "MicroMessenger/" + "x" * 1000])
async def test_new_six_character_code_completes_in_mini_without_web_step(flow, agent):
    client, factory, admin, user = flow
    row = await start(client, direct=True)
    assert len(row["code"]) == 6 and set(row["code"]) <= set(
        "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
    )
    headers = mini_headers(user)
    current = await client.get(f"{MINI}/current", headers=headers)
    assert current.json()["bound"] is False
    preview = await client.post(
        f"{MINI}/lookup", json={"locator": row["code"]}, headers=headers
    )
    assert preview.status_code == 200 and await count(factory, AppUserAdminBinding) == 0
    result = await client.post(
        f"{MINI}/decision",
        json={"locator": row["code"], "code": "wx-fixture", "agree": True},
        headers={**headers, "User-Agent": agent},
    )
    assert result.status_code == 200, result.text
    assert result.json()["state"] == "bound"
    assert (
        await count(factory, AppUserAdminBinding) == await count(factory, AuditLog) == 1
    )
    assert (await client.get(PATH)).json()["account"]["id"] == user.id
    assert (await client.get(f"{PATH}/requests/{row['request_id']}")).json()[
        "state"
    ] == "bound"
    status = await client.post(
        f"{MINI}/status",
        json={
            "request_id": row["request_id"],
            "status_token": result.json()["status_token"],
        },
    )
    assert status.json()["state"] == "bound"
    assert (await client.get(f"{MINI}/current", headers=headers)).status_code == 401
    # Advance JWT iat beyond NBF without waiting in real time.
    async with factory() as db:
        saved = await db.get(AdminMiniBindingRequest, row["request_id"])
        assert saved.state == "bound" and saved.user_id == user.id
        assert (await db.scalar(select(RefreshToken))).revoked_at is not None
        assert (await db.scalar(select(AuditLog))).user_agent == agent[:256]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "change", ["disabled", "credential", "role", "expired", "wechat", "cancelled"]
)
async def test_direct_confirmation_rejects_changed_authority(flow, change):
    client, factory, admin, user = flow
    row = await start(client, direct=True)
    async with factory() as db:
        owner = await db.get(AdminUser, admin.id)
        request = await db.get(AdminMiniBindingRequest, row["request_id"])
        if change == "disabled":
            owner.is_active = False
        if change == "credential":
            owner.password_hash = hash_admin_password("OtherPassword123!")
        if change == "role":
            role = Role(name="other", display_name="其他")
            db.add(role)
            await db.flush()
            owner.role_id = role.id
        if change == "expired":
            request.expires_at = utcnow() - timedelta(seconds=1)
        if change == "cancelled":
            request.state = "cancelled"
        await db.commit()
    result = await confirm(
        client, user, row, code="wrong" if change == "wechat" else "wx-fixture"
    )
    assert result.status_code in {403, 409}
    assert (
        await count(factory, AppUserAdminBinding) == await count(factory, AuditLog) == 0
    )


@pytest.mark.asyncio
async def test_direct_cache_failure_does_not_commit_relationship(flow, monkeypatch):
    client, factory, _, user = flow
    row = await start(client, direct=True)

    async def unavailable(*args):
        raise CacheUnavailableError("fixture")

    with monkeypatch.context() as scoped:
        scoped.setattr(
            "app.services.admin_wechat_binding_service.set_user_nbf", unavailable
        )
        assert (await confirm(client, user, row)).status_code == 503
    assert (
        await count(factory, AppUserAdminBinding) == await count(factory, AuditLog) == 0
    )
    async with factory() as db:
        assert (
            await db.get(AdminMiniBindingRequest, row["request_id"])
        ).state == "pending"
        assert (await db.scalar(select(RefreshToken))).revoked_at is None
    assert (await confirm(client, user, row)).json()["state"] == "bound"


@pytest.mark.asyncio
async def test_direct_expiry_during_commit_rolls_back(flow, monkeypatch):
    client, factory, _, user = flow
    row = await start(client, direct=True)
    original = binding.bind_verified_account

    async def expire_while_binding(db, *args):
        result = await original(db, *args)
        request = await db.get(AdminMiniBindingRequest, row["request_id"])
        request.expires_at = utcnow() - timedelta(seconds=1)
        return result

    monkeypatch.setattr(binding, "bind_verified_account", expire_while_binding)
    assert (await confirm(client, user, row)).status_code == 409
    assert (
        await count(factory, AppUserAdminBinding) == await count(factory, AuditLog) == 0
    )


@pytest.mark.asyncio
async def test_current_binding_state_is_owned_and_not_inferred_from_role(flow):
    client, factory, admin, user = flow
    headers = mini_headers(user)
    assert (await client.get(f"{MINI}/current")).status_code == 401
    async with factory() as db:
        db.add(
            AppUserAdminBinding(
                user_id=user.id, admin_user_id=admin.id, created_by=admin.id
            )
        )
        owner = await db.get(AdminUser, admin.id)
        owner.is_active = False
        await db.commit()
    result = await client.get(f"{MINI}/current", headers=headers)
    assert result.status_code == 200
    assert result.json()["bound"] is True and result.json()["active"] is False
    assert result.json()["admin"]["username"] == admin.username
    assert result.headers["cache-control"] == "no-store"


@pytest.mark.asyncio
async def test_direct_database_commit_failure_rolls_back_all_mutations(
    flow, monkeypatch
):
    from sqlalchemy.exc import SQLAlchemyError
    from sqlalchemy.ext.asyncio import AsyncSession

    client, factory, _, user = flow
    row = await start(client, direct=True)
    original = AsyncSession.commit

    async def failing(session):
        if any(
            isinstance(item, AdminMiniBindingRequest) and item.state == "bound"
            for item in session.dirty
        ):
            raise SQLAlchemyError("fixture")
        await original(session)

    with monkeypatch.context() as scoped:
        scoped.setattr(AsyncSession, "commit", failing)
        with pytest.raises(SQLAlchemyError):
            await confirm(client, user, row)
    assert (
        await count(factory, AppUserAdminBinding) == await count(factory, AuditLog) == 0
    )
    async with factory() as db:
        assert (
            await db.get(AdminMiniBindingRequest, row["request_id"])
        ).state == "pending"
        assert (await db.scalar(select(RefreshToken))).revoked_at is None


@pytest.mark.asyncio
async def test_six_character_collision_retries_without_overwriting_request(
    flow, monkeypatch
):
    from app.services import admin_mini_binding_service as state_flow

    client, factory, _, _ = flow
    first = await start(client, direct=True)
    candidates = iter(first["code"] + "Z" * 6)
    monkeypatch.setattr(state_flow.secrets, "choice", lambda _: next(candidates))
    second = await start(client, direct=True)
    assert second["code"] == "Z" * 6 and first["request_id"] != second["request_id"]
    async with factory() as db:
        assert (
            await db.get(AdminMiniBindingRequest, first["request_id"])
        ).state == "cancelled"


@pytest.mark.asyncio
async def test_unlink_preserves_learning_session_and_removes_admin_permission(flow):
    from fastapi import HTTPException

    from app.core.security import require_app_permission
    from app.models.admin import Permission, RolePermission

    client, factory, admin, user = flow
    async with factory() as db:
        permission = Permission(name="import:write", resource="import", action="write", category="content")
        db.add(permission)
        await db.flush()
        db.add(RolePermission(role_id=admin.role_id, permission_id=permission.id))
        db.add(AppUserAdminBinding(user_id=user.id, admin_user_id=admin.id))
        await db.commit()
    headers = mini_headers(user)
    token = headers["Authorization"].split()[1]
    async with factory() as db:
        current, _ = await authenticate_user_token(token, db)
        assert await require_app_permission("import:write")(current, db) is current
    nbf_before = await read_user_nbf(user.id)
    assert (await client.request("DELETE", PATH, json=BODY)).status_code == 204
    # The identical bearer and refresh token remain usable for learning only.
    assert (await client.get(f"{MINI}/current", headers=headers)).json()["bound"] is False
    assert await read_user_nbf(user.id) == nbf_before
    async with factory() as db:
        current, _ = await authenticate_user_token(token, db)
        assert (await db.scalar(select(RefreshToken))).revoked_at is None
        payload = await user_service.get_user_response(db, current)
        assert payload.is_admin is False and payload.permissions == []
        with pytest.raises(HTTPException) as denied:
            await require_app_permission("import:write")(current, db)
        assert denied.value.status_code == 403
    assert await count(factory, AuditLog) == 1
