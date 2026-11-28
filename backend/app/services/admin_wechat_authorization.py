"""Original Admin browser session proof, independent of website OAuth."""

import hashlib
import hmac
from time import time

from fastapi import HTTPException, Request
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import (
    REFRESH_COOKIE_KEY,
    AdminPrincipal,
    decode_admin_refresh_token,
    get_admin_token_issued_at,
)
from app.core.cache import cache
from app.core.runtime_paths import API_ADMIN_V1_PREFIX
from app.models.admin import AdminUser, RolePermission

PATH = f"{API_ADMIN_V1_PREFIX}/auth/wechat-binding"
TTL = 300


class AdminBindingSessionInvalid(HTTPException):
    """Admin proof failed; a mini caller's own learning session may still be valid."""

    def __init__(self, detail: str):
        super().__init__(status_code=401, detail=detail)


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


async def lock_admin(db: AsyncSession, admin_id: int) -> AdminUser:
    # Serializes SQLite too. Fixed targets lock User before Request, like erasure.
    if db.get_bind().dialect.name == "sqlite":
        await db.execute(
            update(AdminUser)
            .where(AdminUser.id == admin_id)
            .values(is_active=AdminUser.is_active, updated_at=AdminUser.updated_at)
        )
    admin = await db.scalar(
        select(AdminUser)
        .where(AdminUser.id == admin_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if admin is None or not admin.is_active or admin.must_change_password:
        raise AdminBindingSessionInvalid("管理员状态已变化，请重新登录")
    return admin


async def permission_digest(db: AsyncSession, role_id: int) -> str:
    ids = (
        await db.scalars(
            select(RolePermission.permission_id)
            .where(RolePermission.role_id == role_id)
            .order_by(RolePermission.permission_id)
        )
    ).all()
    return digest(",".join(map(str, ids)))


async def browser_fingerprint(request: Request, admin_id: int) -> str:
    raw = request.cookies.get(REFRESH_COOKIE_KEY, "")
    payload = decode_admin_refresh_token(raw)
    marker = await get_admin_token_issued_at(admin_id)
    if (
        int(payload["sub"]) != admin_id
        or (marker and payload["iat"] < marker)
        or await cache.get_strict(f"admin:jwt:blacklist:{payload['jti']}")
        or await cache.get_strict(f"admin:refresh:used:{payload['jti']}")
    ):
        raise AdminBindingSessionInvalid("请使用原管理员会话重新发起绑定")
    return digest(raw)


async def snapshot(
    db: AsyncSession, principal: AdminPrincipal, request: Request
) -> dict:
    credential = principal.user.password_hash
    admin = await lock_admin(db, principal.id)
    if admin.password_hash != credential:
        raise AdminBindingSessionInvalid("密码已变化，请重新验证")
    return {
        "admin_id": principal.id,
        "admin_jti": principal.token_payload["jti"],
        "access_exp": principal.token_payload["exp"],
        "access_iat": principal.token_payload["iat"],
        "browser": await browser_fingerprint(request, principal.id),
        "nbf": await get_admin_token_issued_at(principal.id),
        "credential": digest(admin.password_hash),
        "role_id": admin.role_id,
        "permissions": await permission_digest(db, admin.role_id),
        "refresh": decode_admin_refresh_token(
            request.cookies.get(REFRESH_COOKIE_KEY, "")
        ),
    }


async def validate_admin(db: AsyncSession, context: dict) -> AdminUser:
    admin = await lock_admin(db, context["admin_id"])
    marker = await get_admin_token_issued_at(admin.id)
    if (
        admin.role_id != context["role_id"]
        or not hmac.compare_digest(digest(admin.password_hash), context["credential"])
        or await permission_digest(db, admin.role_id) != context["permissions"]
        or marker != context.get("nbf")
        or context["access_iat"] < (marker or 0)
        or context["refresh"]["iat"] < (marker or 0)
        or await cache.get_strict(f"admin:jwt:blacklist:{context['admin_jti']}")
        or context["access_exp"] <= time()
        or context["refresh"]["exp"] <= time()
        or await cache.get_strict(f"admin:jwt:blacklist:{context['refresh']['jti']}")
        or await cache.get_strict(f"admin:refresh:used:{context['refresh']['jti']}")
    ):
        raise AdminBindingSessionInvalid("绑定会话已失效，请重新发起")
    return admin


async def validate_context(
    db: AsyncSession, context: dict, request: Request, principal: AdminPrincipal
) -> AdminUser:
    if (
        principal.id != context["admin_id"]
        or principal.token_payload["jti"] != context["admin_jti"]
    ):
        raise AdminBindingSessionInvalid("请使用发起关联的原管理员会话")
    admin = await validate_admin(db, context)
    if not hmac.compare_digest(
        await browser_fingerprint(request, admin.id), context["browser"]
    ):
        raise AdminBindingSessionInvalid("请使用发起关联的原浏览器")
    return admin
