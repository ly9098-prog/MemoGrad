"""Mini-side ownership proof and explicit consent. Never issues Admin JWTs."""

from time import time

from fastapi import HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import AdminPrincipal
from app.core.security import read_user_nbf
from app.core.time_utils import utcnow
from app.models.admin import AdminUser, Role
from app.models.app_user_admin_binding import AppUserAdminBinding
from app.models.user import User
from app.services import admin_mini_binding_service as flow
from app.services import admin_wechat_authorization as authorization
from app.services import admin_wechat_binding_service as binding
from app.services import identity_service, user_service
from app.services.mini_binding_identity_service import mini_identity
from app.services.mini_binding_status_service import receipt


async def preview(db: AsyncSession, user: User, locator: str) -> dict:
    flow.require_available()
    await mini_identity(db, user)
    row = await flow.locate(db, locator, allow_terminal=True)
    if row.state not in flow.ACTIVE and row.user_id != user.id:
        raise HTTPException(409, "关联码无效或已过期，请在 Web 重新生成")
    if row.user_id is not None and row.user_id != user.id:
        raise HTTPException(409, "此请求已由其他学习账号确认，请重新生成")
    admin = await db.get(AdminUser, row.admin_user_id)
    role = await db.get(Role, admin.role_id)
    return {
        "request_id": row.id,
        "state": row.state,
        "expires_at": flow.summary(row)["expires_at"],
        "admin": {
            "name": admin.display_name or admin.username,
            "username": admin.username,
            "role": role.display_name,
        },
        "account": binding.account_summary(user),
        "status_token": receipt(row) if row.user_id == user.id else None,
    }


async def decide(
    db: AsyncSession,
    user_id: int,
    locator: str,
    code: str,
    agree: bool,
    payload: dict,
    request: Request | None = None,
) -> dict:
    flow.require_available()
    # Exchange before acquiring DB locks; never create/merge a learning user here.
    subject = await user_service.resolve_wechat_subject(code)
    row = await flow.locate(db, locator)
    # locate already locks the fixed owner. Reject before locking a second user,
    # so crossed requests can never acquire User rows in opposite orders.
    if row.user_id is not None and row.user_id != user_id:
        raise HTTPException(409, "此请求已由其他学习账号确认，不能替换或撤销")
    user = await identity_service._lock_user(db, user_id)
    marker = await read_user_nbf(user.id)
    if (marker and payload["iat"] < marker) or payload["exp"] <= time():
        raise HTTPException(401, "小程序会话已失效，请重新登录")
    identity = await mini_identity(db, user, subject=subject)
    if not agree:
        return await flow.cancel(db, row)
    await ensure_unbound(db, user.id, row.admin_user_id)
    admin = await authorization.validate_admin(db, row.admin_context)
    if row.expires_at <= utcnow():
        raise HTTPException(409, "关联请求已过期，请在 Web 重新生成")
    row.user_id, row.identity_id = user.id, identity.id
    row.mini_context = {
        "namespace": identity.namespace,
        "subject": authorization.digest(identity.subject),
        "nbf": marker,
        "access_exp": payload["exp"],
        "account": binding.account_summary(user),
    }
    row.state, row.confirmed_at = "mini_confirmed", utcnow()
    if row.admin_context.get("completion_mode") == "mini":
        if request is None:
            raise HTTPException(400, "缺少关联请求上下文")
        principal = AdminPrincipal(admin, {"jti": row.admin_context["admin_jti"]})
        await flow.finalize(db, principal, request, row)
    else:
        await db.commit()
    return {**flow.summary(row), "status_token": receipt(row)}


async def ensure_unbound(db: AsyncSession, user_id: int, admin_id: int) -> None:
    conflict = await db.scalar(
        select(AppUserAdminBinding.id).where(
            (AppUserAdminBinding.user_id == user_id)
            | (AppUserAdminBinding.admin_user_id == admin_id)
        )
    )
    if conflict is not None:
        raise HTTPException(409, "管理账号或学习账号已有绑定，请先解除原关联")
