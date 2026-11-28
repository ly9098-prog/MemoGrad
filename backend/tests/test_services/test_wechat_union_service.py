import asyncio

import pytest
import pytest_asyncio
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.cache import cache
from app.core.config import settings
from app.models.user import User
from app.models.user_auth import UserAuthIdentity, UserWechatUnionBinding
from app.services import identity_service, user_service, wechat_union_service


@pytest_asyncio.fixture()
async def union_db(tmp_path, monkeypatch):
    import app.models  # noqa: F401

    monkeypatch.setattr(cache, "_enabled", False)
    from app.core.orm_base import Base

    monkeypatch.setattr(settings, "WECHAT_OPEN_PLATFORM_NAMESPACE", "platform-test")
    monkeypatch.setattr(settings, "WECHAT_APP_ID", "mini-app")
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'wechat.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        yield db, factory
    await engine.dispose()


async def resolve(
    db, *, provider="wechat", openid="mini-openid", unionid="union-one", **extra
):
    return await wechat_union_service.resolve_verified_wechat(
        db,
        provider=provider,
        app_id="mini-app" if provider == "wechat" else "web-app",
        openid=openid,
        unionid=unionid,
        **extra,
    )


@pytest.mark.asyncio
async def test_old_miniprogram_user_keeps_id_settings_and_web_joins_same_owner(
    union_db,
):
    db, _ = union_db
    user = User(openid="mini-openid", nickname="old learner", lifecycle_status="active")
    db.add(user)
    await db.commit()
    original_id = user.id
    mini, mini_identity = await resolve(db, allow_register=True)
    web, web_identity = await resolve(
        db, provider="wechat_web", openid="website-openid"
    )
    assert mini.id == web.id == original_id
    assert mini.nickname == "old learner"
    assert mini.openid == "mini-openid"
    assert mini_identity.subject == "mini-openid"
    assert web_identity.subject == "website-openid"
    assert mini_identity.namespace == "mini-app"
    assert web_identity.namespace == "web-app"
    assert await db.scalar(select(func.count()).select_from(User)) == 1


@pytest.mark.asyncio
async def test_web_bind_then_first_miniprogram_login_attaches_to_existing_user(
    union_db,
):
    db, _ = union_db
    user, _ = await identity_service.authenticate_identity(
        db,
        provider="email",
        namespace="user",
        subject="learner@example.test",
        allow_register=True,
    )
    web, _ = await resolve(db, provider="wechat_web", openid="web", target=user)
    mini, identity = await resolve(db, allow_register=True)
    assert mini.id == web.id == user.id
    assert identity.provider == "wechat"
    assert mini.openid is None  # legacy field must never receive a website openid
    assert await db.scalar(select(func.count()).select_from(User)) == 1


@pytest.mark.asyncio
async def test_two_existing_owners_never_merge_or_move_identities(union_db):
    db, _ = union_db
    first, _ = await resolve(db, allow_register=True)
    other = User(nickname="web account", lifecycle_status="active")
    db.add(other)
    await db.commit()
    first_id, other_id = first.id, other.id
    with pytest.raises(identity_service.IdentityConflictError):
        await resolve(db, provider="wechat_web", openid="website", target=other)
    assert await db.scalar(select(func.count()).select_from(User)) == 2
    assert (
        await db.scalar(
            select(UserAuthIdentity.id).where(UserAuthIdentity.user_id == other_id)
        )
        is None
    )
    assert await db.scalar(select(UserWechatUnionBinding.user_id)) == first_id


@pytest.mark.asyncio
async def test_unknown_web_login_requires_miniprogram_without_creating_empty_account(
    union_db,
):
    db, _ = union_db
    with pytest.raises(identity_service.IdentityUnavailableError, match="请先在小程序"):
        await resolve(db, provider="wechat_web", openid="new-web")
    assert await db.scalar(select(func.count()).select_from(User)) == 0
    assert await db.scalar(select(UserWechatUnionBinding.id)) is None


@pytest.mark.asyncio
async def test_existing_miniprogram_owner_must_backfill_before_binding_website(
    union_db,
):
    db, _ = union_db
    user, _ = await identity_service.authenticate_identity(
        db,
        provider="wechat",
        namespace="mini-app",
        subject="original-mini",
        allow_register=True,
    )
    with pytest.raises(identity_service.IdentityUnavailableError, match="请先在小程序"):
        await resolve(db, provider="wechat_web", openid="other-wechat", target=user)
    assert await db.scalar(select(UserWechatUnionBinding.id)) is None


@pytest.mark.asyncio
async def test_website_identity_type_changes_from_web_to_both_after_miniprogram_login(
    union_db,
):
    from app.services.admin_app_user_service import get_user_type

    db, _ = union_db
    user = User(lifecycle_status="active")
    db.add(user)
    await db.commit()
    await resolve(db, provider="wechat_web", openid="web", target=user)
    assert (
        get_user_type(await identity_service.list_user_identities(db, user.id)) == "web"
    )
    await resolve(db, allow_register=True)
    assert (
        get_user_type(await identity_service.list_user_identities(db, user.id))
        == "both"
    )


@pytest.mark.asyncio
async def test_changed_union_and_cross_app_conflicts_roll_back(union_db):
    db, _ = union_db
    first, _ = await resolve(db, allow_register=True)
    first_id = first.id
    with pytest.raises(identity_service.IdentityConflictError):
        await resolve(db, unionid="different-wechat", allow_register=True)
    binding = await db.scalar(select(UserWechatUnionBinding))
    assert binding.unionid == "union-one" and binding.user_id == first_id


@pytest.mark.asyncio
@pytest.mark.parametrize("blocked", ["banned", "deleted", "anonymized"])
async def test_cross_app_login_cannot_reactivate_blocked_account(union_db, blocked):
    db, _ = union_db
    user, _ = await resolve(db, allow_register=True)
    if blocked == "banned":
        user.is_banned = True
    elif blocked == "deleted":
        from app.core.time_utils import utcnow

        user.deleted_at = utcnow()
    else:
        user.lifecycle_status = "anonymized"
    await db.commit()
    with pytest.raises(identity_service.IdentityUnavailableError):
        await resolve(db, provider="wechat_web", openid="web")
    assert (
        await db.scalar(
            select(UserAuthIdentity.id).where(UserAuthIdentity.provider == "wechat_web")
        )
        is None
    )


@pytest.mark.asyncio
async def test_tombstone_covers_union_and_rejects_new_app_openid(union_db):
    db, _ = union_db
    user, _ = await resolve(db, allow_register=True)
    await identity_service.tombstone_user_identities(db, user.id)
    await db.commit()
    assert await db.scalar(select(UserWechatUnionBinding.id)) is None
    with pytest.raises(identity_service.IdentityUnavailableError, match="注销"):
        await resolve(db, openid="other-app-openid", allow_register=True)


@pytest.mark.asyncio
async def test_unlink_removes_all_wechat_channels_and_requires_different_retained_method(
    union_db,
):
    db, _ = union_db
    user, mini = await resolve(db, allow_register=True)
    _, web = await resolve(db, provider="wechat_web", openid="web")
    with pytest.raises(identity_service.IdentityConflictError, match="至少需要保留"):
        await identity_service.unbind_identity(db, user_id=user.id, identity_id=web.id)
    email = await identity_service.bind_identity(
        db, user=user, provider="email", namespace="user", subject="keep@example.test"
    )
    with pytest.raises(identity_service.IdentityConflictError, match="准备保留"):
        await identity_service.unbind_identity(
            db, user_id=user.id, identity_id=web.id, retained_identity_id=mini.id
        )
    await identity_service.unbind_identity(
        db, user_id=user.id, identity_id=web.id, retained_identity_id=email.id
    )
    remaining = await identity_service.list_user_identities(db, user.id)
    assert [item.provider for item in remaining] == ["email"]
    assert await db.scalar(select(UserWechatUnionBinding.id)) is None


@pytest.mark.asyncio
async def test_miniprogram_collects_union_and_keeps_openid_only_fallback(
    union_db, monkeypatch
):
    db, _ = union_db

    async def exchange(code):
        return {
            "openid": "mini-openid",
            "unionid": "union-one" if code == "with-union" else "",
        }

    monkeypatch.setattr(user_service, "_resolve_wechat_session", exchange)
    original, _ = await user_service.resolve_wechat_identity(db, "without-union")
    original_id = original.id
    updated, _ = await user_service.resolve_wechat_identity(db, "with-union")
    assert updated.id == original_id
    assert await db.scalar(select(UserWechatUnionBinding.user_id)) == original_id


@pytest.mark.asyncio
async def test_session_revoked_during_binding_rolls_back_new_identity(
    union_db, monkeypatch
):
    from app.core.security import set_user_nbf

    db, _ = union_db
    user, _ = await identity_service.authenticate_identity(
        db,
        provider="email",
        namespace="user",
        subject="safe@example.test",
        allow_register=True,
    )
    original_bind = identity_service.bind_identity

    async def revoke_after_bind(*args, **kwargs):
        identity = await original_bind(*args, **kwargs)
        await set_user_nbf(identity.user_id)
        return identity

    monkeypatch.setattr(identity_service, "bind_identity", revoke_after_bind)
    with pytest.raises(identity_service.IdentityUnavailableError, match="会话已失效"):
        await resolve(db, provider="wechat_web", openid="web", target=user)
    assert await db.scalar(select(UserWechatUnionBinding.id)) is None
    assert (
        await db.scalar(
            select(UserAuthIdentity.id).where(UserAuthIdentity.provider == "wechat_web")
        )
        is None
    )


@pytest.mark.asyncio
async def test_concurrent_first_logins_never_create_two_union_owners(union_db):
    db, factory = union_db

    async def login(openid):
        async with factory() as session:
            try:
                user, _ = await resolve(session, openid=openid, allow_register=True)
                return user.id
            except identity_service.IdentityConflictError:
                return None

    owners = await asyncio.gather(login("first-openid"), login("second-openid"))
    assert len({owner for owner in owners if owner is not None}) == 1
    assert (
        await db.scalar(select(func.count()).select_from(UserWechatUnionBinding)) == 1
    )
    assert await db.scalar(select(func.count()).select_from(User)) == 1
