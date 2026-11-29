import asyncio

from fastapi import HTTPException, Request
from sqlalchemy import or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import AdminPrincipal, verify_admin_password
from app.core.cache import cache
from app.core.security import set_user_nbf
from app.core.time_utils import utcnow
from app.models.admin_mini_binding_request import AdminMiniBindingRequest
from app.models.app_user_admin_binding import AppUserAdminBinding
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.services import admin_wechat_authorization as authorization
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


async def record_binding_change(
    db: AsyncSession,
    principal: AdminPrincipal,
    user: User,
    request: Request,
    *,
    action: str,
    request_id: str | None = None,
) -> None:
    await write_admin_audit(
        db,
        principal,
        f"admin_profile.wechat_{action}",
        "app_user",
        user.id,
        severity="critical",
        detail={"admin_user_id": principal.id, "request_id": request_id},
        request=request,
    )
    # Learning JWTs contain an owner ID, not administrator privileges. Every
    # protected app request checks the current mapping and active admin in SQL.
    # Removing that mapping revokes authority without logging the learner out.
    if action == "unbind":
        return
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )
    await set_user_nbf(user.id)


async def bind_verified_account(
    db: AsyncSession,
    principal: AdminPrincipal,
    user: User,
    request: Request,
    request_id: str,
) -> User:
    try:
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
        await record_binding_change(
            db, principal, user, request, action="bind", request_id=request_id
        )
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
    admin = await authorization.lock_admin(db, principal.id)
    if admin.password_hash != credential:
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
    await db.execute(
        update(AdminMiniBindingRequest)
        .where(
            AdminMiniBindingRequest.admin_user_id == principal.id,
            AdminMiniBindingRequest.state.in_(["pending", "mini_confirmed"]),
        )
        .values(state="cancelled")
    )
    await record_binding_change(db, principal, user, request, action="unbind")
    await db.commit()
