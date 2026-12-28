from datetime import datetime, timezone
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.admin_security import AdminPrincipal
from app.core.orm_base import Base
from app.core.time_utils import utcnow
from app.models.admin import AdminUser
from app.models.app_user_admin_binding import AppUserAdminBinding
from app.models.user import User
from app.schemas.admin_app_users import (
    AdminAppUserBanRequest,
    AdminAppUserUpdateRequest,
)
from app.services import admin_app_user_service, identity_service
from app.services.admin_app_user_service import (
    ban_app_user,
    unban_app_user,
    update_app_user,
)


class _Db:
    def __init__(self, user):
        self.user = user

    async def execute(self, _statement):
        return None

    async def scalar(self, _statement):
        return self.user


def _principal():
    user = AdminUser(
        id=9, username="operator", password_hash="hash", is_active=True, role_id=2
    )
    return AdminPrincipal(user, {})


def _user():
    return User(
        id=1,
        openid="openid",
        nickname="旧昵称",
        is_banned=False,
        lifecycle_status="active",
        created_at=datetime(2026, 5, 29),
        updated_at=datetime(2026, 5, 29),
    )


@pytest.mark.asyncio
async def test_update_app_user_writes_audit(monkeypatch):
    user = _user()
    audit = AsyncMock()
    monkeypatch.setattr(admin_app_user_service, "write_admin_audit", audit)

    result = await update_app_user(
        _Db(user), 1, AdminAppUserUpdateRequest(nickname="新昵称"), _principal()
    )

    assert result.nickname == "新昵称"
    detail = audit.await_args.kwargs["detail"]
    assert detail == {"before": {"nickname": "旧昵称"}, "after": {"nickname": "新昵称"}}


@pytest.mark.asyncio
async def test_ban_app_user_sets_fields_and_audit(monkeypatch):
    user = _user()
    audit = AsyncMock()
    monkeypatch.setattr(admin_app_user_service, "write_admin_audit", audit)

    result = await ban_app_user(
        _Db(user), 1, AdminAppUserBanRequest(reason="违规"), _principal()
    )

    assert result.is_banned is True
    assert result.banned_reason == "违规"
    assert result.banned_by == 9
    assert result.banned_at is not None
    assert audit.await_args.kwargs["severity"] == "critical"


@pytest.mark.asyncio
async def test_unban_app_user_clears_fields(monkeypatch):
    user = _user()
    user.is_banned = True
    user.banned_reason = "违规"
    user.banned_at = datetime(2026, 5, 29)
    user.banned_by = 9
    audit = AsyncMock()
    monkeypatch.setattr(admin_app_user_service, "write_admin_audit", audit)

    result = await unban_app_user(_Db(user), 1, _principal())

    assert result.is_banned is False
    assert result.banned_reason is None
    assert result.banned_at is None
    assert result.banned_by is None
    assert audit.await_args.kwargs["detail"]["after"] == {
        "is_banned": False,
        "banned_reason": None,
        "banned_at": None,
        "banned_by": None,
    }


@pytest_asyncio.fixture
async def managed_db(tmp_path):
    import app.models  # noqa: F401

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'managed.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        yield db, factory
    await engine.dispose()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "state", ["merged", "anonymized", "erasing", "erased", "deleted"]
)
@pytest.mark.parametrize(
    "operation", ["update", "ban", "unban", "bind_admin", "unbind_admin"]
)
async def test_mutations_refresh_and_reject_archived_users(
    managed_db, monkeypatch, state, operation
):
    db, factory = managed_db
    audit = AsyncMock()
    monkeypatch.setattr(admin_app_user_service, "write_admin_audit", audit)
    monkeypatch.setattr(admin_app_user_service, "_ensure_super_admin", AsyncMock())
    user = User(nickname="历史资料", lifecycle_status="active")
    db.add(user)
    await db.commit()
    if operation in {"bind_admin", "unbind_admin"}:
        db.add(
            AdminUser(
                id=123,
                username="admin-fixture",
                password_hash="unused",
                role_id=1,
                is_active=True,
            )
        )
        if operation == "unbind_admin":
            db.add(
                AppUserAdminBinding(user_id=user.id, admin_user_id=123, created_by=9)
            )
        await db.commit()
    # The management request has already loaded the old active user. Account
    # unification/deletion commits in another transaction before this mutation.
    async with factory() as writer:
        changed = (
            {"deleted_at": utcnow()}
            if state == "deleted"
            else {"lifecycle_status": state}
        )
        await writer.execute(update(User).where(User.id == user.id).values(**changed))
        await writer.commit()
    operations = {
        "update": lambda: update_app_user(
            db, user.id, AdminAppUserUpdateRequest(nickname="覆盖"), _principal()
        ),
        "ban": lambda: ban_app_user(
            db, user.id, AdminAppUserBanRequest(reason="封禁"), _principal()
        ),
        "unban": lambda: unban_app_user(db, user.id, _principal()),
        "bind_admin": lambda: admin_app_user_service.bind_app_user_admin(
            db, user.id, 123, _principal()
        ),
        "unbind_admin": lambda: admin_app_user_service.unbind_app_user_admin(
            db, user.id, _principal()
        ),
    }
    with pytest.raises(ValueError, match="已统一或注销"):
        await operations[operation]()
    audit.assert_not_awaited()
    assert (
        await db.scalar(select(User.nickname).where(User.id == user.id)) == "历史资料"
    )


@pytest.mark.asyncio
async def test_shared_lock_preserves_timestamp_and_active_users_can_be_unbanned(
    managed_db, monkeypatch
):
    db, _ = managed_db
    audit = AsyncMock()
    monkeypatch.setattr(admin_app_user_service, "write_admin_audit", audit)
    original_time = datetime(2020, 1, 1)
    user = User(
        nickname="有效账号", lifecycle_status="active", updated_at=original_time
    )
    db.add(user)
    await db.commit()
    assert (await identity_service._lock_user(db, user.id)).updated_at == original_time
    assert (
        await admin_app_user_service._lock_managed_user(db, user.id)
    ).updated_at == original_time
    user.is_banned = True
    await db.commit()
    result = await unban_app_user(db, user.id, _principal())
    assert result.is_banned is False
    assert audit.await_count == 1


@pytest.mark.asyncio
async def test_mutation_rejects_missing_user(managed_db, monkeypatch):
    db, _ = managed_db
    audit = AsyncMock()
    monkeypatch.setattr(admin_app_user_service, "write_admin_audit", audit)
    with pytest.raises(ValueError, match="用户不存在"):
        await unban_app_user(db, 999, _principal())
    audit.assert_not_awaited()


@pytest.mark.asyncio
async def test_active_admin_mapping_is_dual_client_in_filters_and_detail(managed_db):
    from app.models.admin import Role
    from app.models.user_auth import UserAuthIdentity

    db, _ = managed_db
    role = Role(name="editor", display_name="编辑")
    db.add(role)
    await db.flush()
    admin = AdminUser(username="associated", role_id=role.id, password_hash="hash")
    users = [
        User(nickname=name)
        for name in ("管理员关联", "微信", "普通双端", "Web", "已合并")
    ]
    users[-1].lifecycle_status = "merged"
    db.add_all([admin, *users])
    await db.flush()
    for index, providers in enumerate(
        [["wechat"], ["wechat"], ["wechat", "email"], ["email"], ["email"]]
    ):
        for provider in providers:
            db.add(
                UserAuthIdentity(
                    user_id=users[index].id,
                    provider=provider,
                    namespace="test",
                    subject=f"{index}-{provider}",
                )
            )
    mapping = AppUserAdminBinding(user_id=users[0].id, admin_user_id=admin.id)
    db.add(mapping)
    await db.commit()

    async def ids(kind):
        rows, total = await admin_app_user_service.list_app_users(
            db, 1, 20, user_type=kind
        )
        assert total == len(rows)
        return {u.id for u in rows}

    assert await ids("both") == {users[0].id, users[2].id}
    assert await ids("miniprogram") == {users[1].id}
    assert await ids("web") == {users[3].id}
    assert await admin_app_user_service.load_admin_web_bound_user_ids(
        db, [u.id for u in users]
    ) == {users[0].id}
    detail = await admin_app_user_service.get_app_user_detail(db, users[0].id)
    assert detail["user_type"] == "both" and detail["admin_web_bound"] is True
    assert [i["provider"] for i in detail["identities"]] == ["wechat"]
    admin.is_active = False
    await db.commit()
    assert await ids("both") == {users[2].id}
    assert users[0].id in await ids("miniprogram")
    admin.is_active = True
    await db.delete(mapping)
    await db.commit()
    detail = await admin_app_user_service.get_app_user_detail(db, users[0].id)
    assert detail["user_type"] == "miniprogram" and detail["admin_web_bound"] is False


@pytest.mark.asyncio
async def test_app_user_summary_matches_list_filters(managed_db):
    from app.models.admin import Role
    from app.models.user_auth import UserAuthIdentity

    db, _ = managed_db
    role = Role(name="editor", display_name="编辑")
    db.add(role)
    await db.flush()
    admin = AdminUser(
        username="summary-admin",
        password_hash="hash",
        role_id=role.id,
        is_active=True,
    )
    today = datetime(2026, 5, 29, 12, tzinfo=timezone.utc)
    yesterday = datetime(2026, 5, 28, 12, tzinfo=timezone.utc)
    both = User(nickname="双端", created_at=today, is_banned=False)
    web = User(nickname="Web", created_at=today, is_banned=False)
    mini = User(nickname="小程序", created_at=today, is_banned=True)
    unknown = User(nickname="未归类", created_at=yesterday, is_banned=False)
    merged = User(
        nickname="已合并",
        created_at=today,
        lifecycle_status="merged",
    )
    db.add_all([admin, both, web, mini, unknown, merged])
    await db.flush()
    db.add_all(
        [
            UserAuthIdentity(
                user_id=both.id,
                provider="wechat",
                namespace="test",
                subject="both-wechat",
            ),
            AppUserAdminBinding(user_id=both.id, admin_user_id=admin.id),
            UserAuthIdentity(
                user_id=web.id,
                provider="email",
                namespace="test",
                subject="web@example.com",
            ),
            UserAuthIdentity(
                user_id=mini.id,
                provider="wechat",
                namespace="test",
                subject="mini-wechat",
            ),
            UserAuthIdentity(
                user_id=merged.id,
                provider="email",
                namespace="test",
                subject="merged@example.com",
            ),
        ]
    )
    await db.commit()

    summary = await admin_app_user_service.summarize_app_users(
        db,
        datetime(2026, 5, 29, tzinfo=timezone.utc),
        datetime(2026, 5, 29, 23, 59, 59, tzinfo=timezone.utc),
    )

    assert summary == {
        "total": 4,
        "active": 3,
        "banned": 1,
        "today": 3,
        "web": 1,
        "miniprogram": 1,
        "both": 1,
    }
