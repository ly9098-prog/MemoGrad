import hashlib
import hmac
import re
import secrets
from urllib.parse import urlencode

from fastapi import HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import (
    REFRESH_COOKIE_KEY,
    AdminPrincipal,
    decode_admin_refresh_token,
    get_admin_token_issued_at,
)
from app.core.cache import cache
from app.core.config import settings
from app.core.runtime_paths import API_ADMIN_V1_PREFIX
from app.models.admin import AdminUser
from app.services import wechat_oauth_service

COOKIE = "admin_wechat_binding_state"
PATH = f"{API_ADMIN_V1_PREFIX}/auth/wechat-binding"
TTL = 300


def valid_nonce(value: str | None) -> bool:
    return bool(value and re.fullmatch(r"[a-f0-9]{32}", value))


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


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
        raise HTTPException(401, "请使用原管理员会话重新发起绑定")
    return _digest(raw)


async def start(principal: AdminPrincipal, request: Request) -> tuple[str, str]:
    return await wechat_oauth_service.start_wechat_oauth(
        {
            "mode": "admin_link",
            "admin_id": principal.id,
            "admin_jti": principal.token_payload["jti"],
            "browser": await browser_fingerprint(request, principal.id),
            "nbf": await get_admin_token_issued_at(principal.id),
            "credential": _digest(principal.user.password_hash),
            "role_id": principal.role_id,
        }
    )


async def callback_bridge(state: str | None, code: str | None) -> str | None:
    if not valid_nonce(state):
        return None
    context = await cache.get_strict(f"auth:wechat:state:{state}")
    if not isinstance(context, dict) or context.get("mode") != "admin_link":
        return None
    query = urlencode(
        {"state": state, **({"code": code} if code and len(code) <= 512 else {})}
    )
    return f"{settings.ADMIN_WEB_BASE_URL.rstrip('/')}{PATH}/callback?{query}"


async def validate_context(
    db: AsyncSession,
    context: dict,
    request: Request,
    principal: AdminPrincipal | None = None,
) -> AdminUser:
    admin_id = context["admin_id"]
    admin = await db.scalar(
        select(AdminUser)
        .where(AdminUser.id == admin_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if (
        admin is None
        or not admin.is_active
        or admin.must_change_password
        or admin.role_id != context["role_id"]
        or not hmac.compare_digest(_digest(admin.password_hash), context["credential"])
        or not hmac.compare_digest(
            await browser_fingerprint(request, admin_id), context["browser"]
        )
        or await get_admin_token_issued_at(admin_id) != context.get("nbf")
        or await cache.get_strict(f"admin:jwt:blacklist:{context['admin_jti']}")
        or (
            principal is not None
            and (
                principal.id != admin_id
                or principal.token_payload["jti"] != context["admin_jti"]
            )
        )
    ):
        raise HTTPException(401, "绑定会话已失效，请重新发起")
    return admin


async def authorize_callback(
    db: AsyncSession,
    request: Request,
    state: str | None,
    code: str | None,
) -> str:
    cookie = request.cookies.get(COOKIE, "")
    if not valid_nonce(state) or not hmac.compare_digest(
        state.encode(), cookie.encode()
    ):
        raise HTTPException(400, "wechat_failed")
    context = await wechat_oauth_service.consume_wechat_state(state)
    if context.get("mode") != "admin_link":
        raise HTTPException(400, "wechat_failed")
    await validate_context(db, context, request)
    if not code:
        raise HTTPException(400, "wechat_cancelled")
    if len(code) > 512:
        raise HTTPException(400, "wechat_failed")
    profile = await wechat_oauth_service.exchange_wechat_code(code)
    proof = secrets.token_hex(16)
    await cache.set_strict(
        f"admin:wechat:pending:{proof}",
        {**context, "unionid": profile["unionid"]},
        ttl=TTL,
    )
    return proof


async def pending_context(
    db: AsyncSession,
    principal: AdminPrincipal,
    request: Request,
    proof: str,
    *,
    consume: bool = False,
) -> dict:
    context = await cache.get_strict(f"admin:wechat:pending:{proof}")
    if not isinstance(context, dict):
        raise HTTPException(409, "微信验证已过期或已使用，请重新发起")
    if (
        not wechat_oauth_service.web_wechat_available()
        or context.get("app_id") != settings.WECHAT_WEB_APP_ID
        or context.get("union_namespace")
        != settings.WECHAT_OPEN_PLATFORM_NAMESPACE.strip()
    ):
        raise HTTPException(409, "微信授权配置已变化，请重新发起")
    await validate_context(db, context, request, principal)
    if consume and await cache.delete_strict(f"admin:wechat:pending:{proof}") != 1:
        raise HTTPException(409, "微信验证已使用，请重新发起")
    return context
