import asyncio

from fastapi import HTTPException, Request
from sqlalchemy import or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import AdminPrincipal, verify_admin_password
from app.core.cache import cache
from app.core.config import settings
from app.core.security import set_user_nbf
from app.core.time_utils import utcnow
from app.models.admin import AdminUser
from app.models.app_user_admin_binding import AppUserAdminBinding
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.models.user_auth import UserAuthIdentity, UserWechatUnionBinding
from app.services import identity_service
from app.services.admin_audit_service import write_admin_audit


async def verify_password(principal: AdminPrincipal, password: str) -> None:
    allowed = await cache.reserve_rate_limits_strict(
        [(f"admin:wechat:password:{principal.id}", 5, 300)]
    )
    if not allowed:
        raise HTTPException(429, "密码验证过于频繁，请稍后重试")
    valid = await asyncio.to_thread(
        verify_admin_password, password, principal.user.password_hash
    )
    if not valid:
        raise HTTPException(400, "当前管理员密码不正确")


def account_summary(user: User) -> dict:
    return {"id": user.id, "nickname": user.nickname or f"用户 {user.id}"}


async def bound_account(db: AsyncSession, admin_id: int) -> User | None:
    return await db.scalar(
        select(User)
        .join(AppUserAdminBinding, AppUserAdminBinding.user_id == User.id)
        .where(AppUserAdminBinding.admin_user_id == admin_id)
    )


async def verified_learning_account(db: AsyncSession, unionid: str) -> User:
    user_id = await db.scalar(
        select(UserWechatUnionBinding.user_id).where(
            UserWechatUnionBinding.namespace
            == settings.WECHAT_OPEN_PLATFORM_NAMESPACE.strip(),
            UserWechatUnionBinding.unionid == unionid,
        )
    )
    if user_id is None:
        raise HTTPException(409, "请先在小程序使用微信重新登录，再返回管理端绑定")
    user = await identity_service._lock_user(db, user_id)
    mini_identity = await db.scalar(
        select(UserAuthIdentity.id).where(
            UserAuthIdentity.user_id == user.id,
            UserAuthIdentity.provider == "wechat",
            UserAuthIdentity.namespace == settings.WECHAT_APP_ID,
            UserAuthIdentity.verified_at.isnot(None),
        )
    )
    if mini_identity is None:
        raise HTTPException(409, "该微信尚未关联小程序学习账号，请先登录小程序")
    return user


async def _commit_binding(
    db: AsyncSession,
    principal: AdminPrincipal,
    user: User,
    request: Request,
    *,
    action: str,
) -> None:
    await write_admin_audit(
        db,
        principal,
        f"admin_profile.wechat_{action}",
        "app_user",
        user.id,
        severity="critical",
        detail={"admin_user_id": principal.id},
        request=request,
    )
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )
    await set_user_nbf(user.id)
    await db.commit()


async def bind_verified_account(
    db: AsyncSession,
    principal: AdminPrincipal,
    unionid: str,
    request: Request,
) -> User:
    try:
        user = await verified_learning_account(db, unionid)
        existing = await db.scalar(
            select(AppUserAdminBinding).where(
                or_(
                    AppUserAdminBinding.user_id == user.id,
                    AppUserAdminBinding.admin_user_id == principal.id,
                )
            )
        )
        if existing is not None:
            raise HTTPException(409, "管理员或小程序账号已有绑定，请先解除原关联")
        db.add(
            AppUserAdminBinding(
                user_id=user.id,
                admin_user_id=principal.id,
                created_by=principal.id,
            )
        )
        await db.flush()
        await _commit_binding(db, principal, user, request, action="bind")
        return user
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(409, "账号绑定冲突，请刷新后重试") from error


async def unbind_account(
    db: AsyncSession,
    principal: AdminPrincipal,
    request: Request,
) -> None:
    credential = principal.user.password_hash
    admin = await db.scalar(
        select(AdminUser)
        .where(AdminUser.id == principal.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if (
        admin is None
        or not admin.is_active
        or admin.must_change_password
        or admin.password_hash != credential
    ):
        raise HTTPException(409, "管理员状态已变化，请重新验证")
    binding = await db.scalar(
        select(AppUserAdminBinding).where(
            AppUserAdminBinding.admin_user_id == principal.id
        )
    )
    if binding is None:
        raise HTTPException(409, "当前管理员尚未绑定学习账号")
    user = await identity_service._lock_user(db, binding.user_id, require_active=False)
    # All association mutations lock the learning owner before the mapping.
    # This also matches identity deletion and avoids mapping -> user deadlocks.
    binding = await db.scalar(
        select(AppUserAdminBinding)
        .where(
            AppUserAdminBinding.admin_user_id == principal.id,
            AppUserAdminBinding.user_id == user.id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if binding is None:
        raise HTTPException(409, "关联已变化，请刷新后重试")
    await db.delete(binding)
    await _commit_binding(db, principal, user, request, action="unbind")
