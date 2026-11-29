"""Mini sheet unlinks each scope without splitting records or losing WeChat."""

import pytest
from sqlalchemy import select

from app.core.cache import CacheUnavailableError
from app.core.time_utils import utcnow
from app.models.admin import AdminUser, AuditLog, Role
from app.models.app_user_admin_binding import AppUserAdminBinding
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.services import user_auth_service
from tests.test_api import test_user_mini_binding as fixtures
from tests.test_api.test_user_mini_binding import MINI, bearer

binding = fixtures.binding


async def link_web(binding):
    _, factory, _, mini, _ = binding
    async with factory() as db:
        db.add(
            UserAuthIdentity(
                user_id=mini.id,
                provider="email",
                namespace="user",
                subject="mini@example.test",
                verified_at=utcnow(),
            )
        )
        await db.commit()


async def link_admin(binding, active=True):
    _, factory, _, mini, _ = binding
    async with factory() as db:
        role = Role(name="profile_admin", display_name="管理员")
        db.add(role)
        await db.flush()
        admin = AdminUser(
            username="sheet-admin",
            password_hash="unused",
            role_id=role.id,
            is_active=active,
        )
        db.add(admin)
        await db.flush()
        db.add(AppUserAdminBinding(user_id=mini.id, admin_user_id=admin.id))
        await db.commit()


async def unlink(binding, kind="user", **extra):
    client, _, _, mini, _ = binding
    state = (await client.get(MINI + "/current", headers=bearer(mini))).json()
    return await client.post(
        MINI + "/unlink",
        headers=bearer(mini),
        json={
            "kind": kind,
            "code": "wx-code",
            "link_key": state[kind + "_link_key"],
            **extra,
        },
    )


@pytest.mark.asyncio
async def test_user_unlink_keeps_wechat_owner_profile_and_other_web_user(binding):
    client, factory, web, mini, email = binding
    await link_web(binding)
    await link_admin(binding)
    old_token = bearer(mini)
    response = await unlink(binding)
    assert response.status_code == 200, response.text
    assert response.json()["reauthentication_required"] is True
    assert (await client.get(MINI + "/current", headers=old_token)).status_code == 401
    async with factory() as db:
        identities = list(
            await db.scalars(
                select(UserAuthIdentity).where(UserAuthIdentity.user_id == mini.id)
            )
        )
        assert [i.provider for i in identities] == ["wechat"]
        assert (await db.get(UserAuthIdentity, email.id)).user_id == web.id
        assert (await db.get(User, mini.id)).nickname == mini.nickname
        assert await db.scalar(
            select(AppUserAdminBinding).where(AppUserAdminBinding.user_id == mini.id)
        )
        assert all(
            t.revoked_at
            for t in await db.scalars(
                select(RefreshToken).where(RefreshToken.user_id == mini.id)
            )
        )


@pytest.mark.asyncio
@pytest.mark.parametrize("active", [True, False])
async def test_admin_unlink_preserves_web_methods_and_learning_session(binding, active):
    client, factory, _, mini, _ = binding
    await link_web(binding)
    await link_admin(binding, active)
    token = bearer(mini)
    response = await unlink(binding, "admin")
    assert response.status_code == 200, response.text
    assert response.json()["reauthentication_required"] is False
    state = await client.get(MINI + "/current", headers=token)
    assert (
        state.status_code == 200
        and state.json()["user_bound"]
        and not state.json()["bound"]
    )
    async with factory() as db:
        assert await db.scalar(
            select(RefreshToken.id).where(
                RefreshToken.user_id == mini.id, RefreshToken.revoked_at.is_(None)
            )
        )
        audit = await db.scalar(
            select(AuditLog).where(AuditLog.action == "mini_profile.admin_unlink")
        )
        assert (
            audit
            and audit.operator_id is None
            and audit.detail["actor_user_id"] == mini.id
        )


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["user", "admin"])
async def test_wrong_wechat_proof_cannot_unlink_either_scope(binding, kind):
    await link_web(binding)
    await link_admin(binding)
    response = await unlink(binding, kind, code="another-wechat")
    assert response.status_code == 403, response.text
    client, _, _, mini, _ = binding
    state = (await client.get(MINI + "/current", headers=bearer(mini))).json()
    assert state["bound"] and state["user_bound"]


@pytest.mark.asyncio
async def test_changed_web_login_after_confirmation_requires_refresh(binding):
    client, factory, _, mini, _ = binding
    await link_web(binding)
    state = (await client.get(MINI + "/current", headers=bearer(mini))).json()
    async with factory() as db:
        row = await db.scalar(
            select(UserAuthIdentity).where(
                UserAuthIdentity.user_id == mini.id,
                UserAuthIdentity.provider == "email",
            )
        )
        row.subject = "changed@example.test"
        await db.commit()
    response = await client.post(
        MINI + "/unlink",
        headers=bearer(mini),
        json={"kind": "user", "code": "wx-code", "link_key": state["user_link_key"]},
    )
    assert response.status_code == 409
    assert (await client.get(MINI + "/current", headers=bearer(mini))).json()[
        "user_bound"
    ]


@pytest.mark.asyncio
async def test_session_service_failure_rolls_back_removed_logins(binding, monkeypatch):
    await link_web(binding)

    async def unavailable(*args):
        raise CacheUnavailableError("unavailable")

    monkeypatch.setattr(user_auth_service, "invalidate_user_sessions", unavailable)
    response = await unlink(binding)
    assert response.status_code == 503, response.text
    client, factory, _, mini, _ = binding
    assert (await client.get(MINI + "/current", headers=bearer(mini))).json()[
        "user_bound"
    ]
    async with factory() as db:
        assert (
            await db.scalar(
                select(AuditLog.id).where(AuditLog.action == "mini_profile.user_unlink")
            )
            is None
        )


@pytest.mark.asyncio
async def test_unlink_available_when_new_binding_is_disabled(binding, monkeypatch):
    from app.core.config import settings

    await link_admin(binding)
    monkeypatch.setattr(settings, "ADMIN_MINI_BINDING_ENABLED", False)
    assert (await unlink(binding, "admin")).status_code == 200


@pytest.mark.asyncio
async def test_revoked_session_during_wechat_check_cannot_unlink(binding, monkeypatch):
    from app.core.security import set_user_nbf
    from app.services import user_service

    await link_web(binding)
    mini = binding[3]

    async def subject(code):
        await set_user_nbf(mini.id)
        return "wx-owner"

    monkeypatch.setattr(user_service, "resolve_wechat_subject", subject)
    assert (await unlink(binding)).status_code == 401
    async with binding[1]() as db:
        assert await db.scalar(
            select(UserAuthIdentity.id).where(
                UserAuthIdentity.user_id == mini.id,
                UserAuthIdentity.provider == "email",
            )
        )
