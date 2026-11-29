"""Resolve trusted WeChat subjects without merging existing account owners."""

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import read_user_nbf
from app.core.time_utils import utcnow
from app.models.user import User
from app.models.user_auth import UserAuthIdentity, UserWechatUnionBinding
from app.services import identity_service
from app.services.identity_tombstone_service import is_tombstoned

WECHAT_PROVIDERS = ("wechat", "wechat_web")


async def _union_owner(db: AsyncSession, unionid: str) -> UserWechatUnionBinding | None:
    namespace = settings.WECHAT_OPEN_PLATFORM_NAMESPACE.strip()
    if not namespace:
        raise identity_service.IdentityUnavailableError("微信跨端身份服务尚未配置")
    if await is_tombstoned(db, "wechat_union", namespace, unionid):
        raise identity_service.IdentityUnavailableError("该微信关联的账号已注销")
    return await db.scalar(
        select(UserWechatUnionBinding).where(
            UserWechatUnionBinding.namespace == namespace,
            UserWechatUnionBinding.unionid == unionid,
        )
    )


async def _claim_union(db: AsyncSession, user: User, unionid: str) -> None:
    binding = await _union_owner(db, unionid)
    if binding is not None:
        if binding.user_id != user.id:
            raise identity_service.IdentityConflictError(
                "该微信已属于其他账号，请使用原账号登录"
            )
        return
    namespace = settings.WECHAT_OPEN_PLATFORM_NAMESPACE.strip()
    previous = await db.scalar(
        select(UserWechatUnionBinding).where(
            UserWechatUnionBinding.user_id == user.id,
            UserWechatUnionBinding.namespace == namespace,
        )
    )
    if previous is not None:
        raise identity_service.IdentityConflictError("当前账号已关联其他微信，请先解绑")
    db.add(
        UserWechatUnionBinding(user_id=user.id, namespace=namespace, unionid=unionid)
    )
    await db.flush()


async def _subject_owner(
    db: AsyncSession, provider: str, app_id: str, openid: str
) -> tuple[UserAuthIdentity | None, User | None]:
    identity, owner = await identity_service.find_identity_user(
        db, provider=provider, namespace=app_id, subject=openid
    )
    if owner is None and provider == "wechat":
        owner = await db.scalar(select(User).where(User.openid == openid))
        if owner is not None:
            identity = await db.scalar(
                select(UserAuthIdentity).where(
                    UserAuthIdentity.provider == "wechat",
                    UserAuthIdentity.user_id == owner.id,
                    UserAuthIdentity.subject == openid,
                )
            )
            if identity is not None:
                identity.namespace = app_id
    return identity, owner


async def _select_owner(
    db: AsyncSession,
    *,
    owner: User | None,
    unionid: str,
    target: User | None,
    allow_register: bool,
    allow_detached_registration: bool = False,
) -> User:
    binding = await _union_owner(db, unionid)
    candidates = {
        item
        for item in (
            owner.id if owner else None,
            binding.user_id if binding else None,
            target.id if target else None,
        )
        if item is not None
    }
    if len(candidates) > 1:
        raise identity_service.IdentityConflictError(
            "该微信已属于其他账号，请使用原账号登录"
        )
    if candidates:
        return await identity_service._lock_user(db, candidates.pop())
    if not allow_register:
        raise identity_service.IdentityUnavailableError(
            "请先在小程序微信登录一次，再返回网页重试"
        )
    if not allow_detached_registration:
        from app.services.detached_wechat_service import (
            require_registration_confirmation,
        )

        await require_registration_confirmation(
            db, "wechat_union", settings.WECHAT_OPEN_PLATFORM_NAMESPACE.strip(), unionid
        )
    user = User(lifecycle_status="active", registration_source="miniprogram")
    db.add(user)
    await db.flush()
    return user


async def _require_miniprogram_backfill(
    db: AsyncSession, user: User, provider: str, unionid: str
) -> None:
    if provider != "wechat_web" or await _union_owner(db, unionid) is not None:
        return
    mini_identity = await db.scalar(
        select(UserAuthIdentity.id).where(
            UserAuthIdentity.user_id == user.id,
            UserAuthIdentity.provider == "wechat",
        )
    )
    if mini_identity is not None:
        raise identity_service.IdentityUnavailableError(
            "请先在小程序微信登录一次，再返回网页重试"
        )


async def _attach_subject(
    db: AsyncSession,
    user: User,
    identity: UserAuthIdentity | None,
    provider: str,
    app_id: str,
    openid: str,
) -> UserAuthIdentity:
    if identity is None:
        identity = await identity_service.bind_identity(
            db,
            user=user,
            provider=provider,
            namespace=app_id,
            subject=openid,
            commit=False,
        )
    identity.last_authenticated_at = utcnow()
    return identity


async def resolve_verified_wechat(
    db: AsyncSession,
    *,
    provider: str,
    app_id: str,
    openid: str,
    unionid: str,
    target: User | None = None,
    allow_register: bool = False,
    expected_nbf: int | None = None,
    allow_detached_registration: bool = False,
) -> tuple[User, UserAuthIdentity]:
    """Inputs must come exclusively from a server-to-WeChat token exchange."""
    if provider not in WECHAT_PROVIDERS or any(
        not isinstance(value, str) or not value.strip() or len(value) > maximum
        for value, maximum in ((app_id, 96), (openid, 256), (unionid, 256))
    ):
        raise identity_service.IdentityUnavailableError("微信身份信息不完整")
    try:
        identity, owner = await _subject_owner(db, provider, app_id, openid)
        if owner is None and allow_register and not allow_detached_registration:
            from app.services.detached_wechat_service import (
                require_registration_confirmation,
            )

            await require_registration_confirmation(db, provider, app_id, openid)
        user = await _select_owner(
            db,
            owner=owner,
            unionid=unionid,
            target=target,
            allow_register=allow_register,
            allow_detached_registration=allow_detached_registration,
        )
        await _require_miniprogram_backfill(db, user, provider, unionid)
        await _claim_union(db, user, unionid)
        identity = await _attach_subject(db, user, identity, provider, app_id, openid)
        if target is not None and await read_user_nbf(user.id) != expected_nbf:
            raise identity_service.IdentityUnavailableError(
                "当前会话已失效，请重新登录"
            )
        await db.commit()
        return user, identity
    except IntegrityError as exc:
        await db.rollback()
        raise identity_service.IdentityConflictError(
            "微信关联冲突，请重新登录后重试"
        ) from exc
    except (
        identity_service.IdentityConflictError,
        identity_service.IdentityUnavailableError,
    ):
        await db.rollback()
        raise
