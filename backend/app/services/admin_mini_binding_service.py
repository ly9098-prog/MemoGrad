"""Durable request state machine; association and terminal state share a commit."""

import hashlib
import hmac
import secrets
from datetime import timedelta

from fastapi import HTTPException, Request
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import AdminPrincipal
from app.core.cache import cache
from app.core.config import settings
from app.core.time_utils import serialize_utc_datetime, utcnow
from app.models.admin_mini_binding_request import (
    AdminMiniBindingRequest as BindingRequest,
)
from app.models.user import User
from app.services import admin_wechat_authorization as authorization
from app.services import admin_wechat_binding_service as binding
from app.services import identity_service
from app.services.mini_binding_identity_service import validate_consent

ACTIVE = ("pending", "mini_confirmed")
ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"


def available() -> bool:
    return bool(
        settings.ADMIN_MINI_BINDING_ENABLED
        and settings.ADMIN_MINI_BINDING_CLIENT_READY
        and settings.WECHAT_APP_ID.strip()
        and settings.WECHAT_APP_SECRET.strip()
    )


def require_available() -> None:
    if not available():
        raise HTTPException(
            503, "小程序关联确认暂未开放，请等待支持此功能的小程序版本发布"
        )


def code_digest(locator: str) -> str:
    normalized = locator.replace("-", "").replace(" ", "").upper()
    return hmac.new(
        settings.APP_SECRET.encode(),
        f"admin-mini:{normalized}".encode(),
        hashlib.sha256,
    ).hexdigest()


async def rate_limit(
    request: Request, action: str, actor: str, locator: str = ""
) -> None:
    ip = authorization.digest(request.client.host if request.client else "unknown")
    quota = 5 if action in {"start", "lookup", "decision"} else 40
    limits = [
        (f"admin-mini:{action}:ip:{ip}", quota * 4, 60),
        (f"admin-mini:{action}:actor:{actor}", quota, 60),
    ]
    if locator:
        # Per actor/request: another holder cannot exhaust the owner's budget.
        limits.append(
            (
                f"admin-mini:{action}:request:{actor}:{authorization.digest(locator)}",
                quota,
                60,
            )
        )
    if not await cache.reserve_rate_limits_strict(limits):
        raise HTTPException(429, "操作过于频繁，请稍后重试")


def summary(row: BindingRequest) -> dict:
    return {
        "request_id": row.id,
        "state": row.state,
        "expires_at": serialize_utc_datetime(row.expires_at),
        "account": (row.mini_context or {}).get("account"),
    }


async def expire(db: AsyncSession, row: BindingRequest) -> None:
    if row.state in ACTIVE and row.expires_at <= utcnow():
        row.state = "expired"
        await db.commit()


async def create(db: AsyncSession, principal: AdminPrincipal, request: Request) -> dict:
    require_available()
    context = await authorization.snapshot(db, principal, request)
    await authorization.validate_context(db, context, request, principal)
    if await binding.bound_account(db, principal.id):
        raise HTTPException(409, "请先解除当前关联")
    await db.execute(
        update(BindingRequest)
        .where(
            BindingRequest.admin_user_id == principal.id,
            BindingRequest.state.in_(ACTIVE),
        )
        .values(state="cancelled")
    )
    code = await unique_code(db)
    context["completion_mode"] = "mini"
    now = utcnow()
    row = BindingRequest(
        id=secrets.token_hex(16),
        code_digest=code_digest(code),
        admin_user_id=principal.id,
        admin_context=context,
        state="pending",
        created_at=now,
        expires_at=now + timedelta(seconds=authorization.TTL),
    )
    db.add(row)
    try:
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(409, "关联码生成冲突，请重新滑块验证") from error
    return {**summary(row), "code": code, "qr_code": None}


async def unique_code(db: AsyncSession) -> str:
    from app.services import user_mini_binding_service as user_flow

    for _ in range(8):
        code = "".join(secrets.choice(ALPHABET) for _ in range(6))
        if not await db.scalar(
            select(BindingRequest.id).where(
                BindingRequest.code_digest == code_digest(code)
            )
        ) and not await user_flow.find(db, code):
            if await cache.acquire_lock_strict(
                f"mini-code:reserved:{code_digest(code)}", "1", ttl=360
            ):
                return code
    raise HTTPException(503, "关联码暂不可用，请稍后重试")


async def owner_request(
    db: AsyncSession, principal: AdminPrincipal, request: Request, request_id: str
) -> BindingRequest:
    await authorization.lock_admin(db, principal.id)
    user_id = await db.scalar(
        select(BindingRequest.user_id).where(
            BindingRequest.id == request_id,
            BindingRequest.admin_user_id == principal.id,
        )
    )
    await lock_learning_owner(db, user_id)
    row = await db.scalar(
        select(BindingRequest)
        .where(
            BindingRequest.id == request_id,
            BindingRequest.admin_user_id == principal.id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if row is None:
        raise HTTPException(404, "关联请求不存在")
    await authorization.validate_context(db, row.admin_context, request, principal)
    await expire(db, row)
    return row


async def locate(
    db: AsyncSession, locator: str, *, allow_terminal: bool = False
) -> BindingRequest:
    # First read is only for lock ordering. Re-read state after acquiring locks.
    condition = (
        BindingRequest.id == locator
        if len(locator) == 32
        else BindingRequest.code_digest == code_digest(locator)
    )
    candidate = await db.scalar(select(BindingRequest).where(condition))
    if candidate is None:
        raise HTTPException(409, "关联码无效或已过期，请在 Web 重新生成")
    if allow_terminal and candidate.state not in ACTIVE:
        return candidate  # Caller must check the fixed learning owner.
    await authorization.lock_admin(db, candidate.admin_user_id)
    user_id = await db.scalar(select(BindingRequest.user_id).where(condition))
    await lock_learning_owner(db, user_id)
    row = await db.scalar(
        select(BindingRequest)
        .where(condition)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if row is None:
        raise HTTPException(409, "关联码无效或已过期，请在 Web 重新生成")
    await expire(db, row)
    if row.state not in ACTIVE:
        if allow_terminal:
            return row
        raise HTTPException(409, "关联码无效或已过期，请在 Web 重新生成")
    await authorization.validate_admin(db, row.admin_context)
    return row


async def lock_learning_owner(db: AsyncSession, user_id: int | None) -> None:
    # Erasure holds User before deleting user-scoped request rows. Match that
    # order so finalization cannot hold Request while waiting for an erasing User.
    # SQLite is already serialized by the Admin write; PostgreSQL uses this lock.
    if user_id is not None:
        await db.execute(select(User.id).where(User.id == user_id).with_for_update())


async def cancel(db: AsyncSession, row: BindingRequest) -> dict:
    if row.state in ACTIVE:
        row.state = "cancelled"
    await db.commit()
    return summary(row)


async def complete(
    db: AsyncSession, principal: AdminPrincipal, request: Request, row: BindingRequest
) -> dict:
    await authorization.validate_context(db, row.admin_context, request, principal)
    return await finalize(db, principal, request, row)


async def finalize(
    db: AsyncSession, principal: AdminPrincipal, request: Request, row: BindingRequest
) -> dict:
    """Shared atomic completion after the caller has verified its consent path."""
    if row.state == "bound":
        return summary(row)
    if row.state != "mini_confirmed" or row.user_id is None:
        raise HTTPException(409, "小程序尚未确认，或请求已取消/过期")
    user: User = await identity_service._lock_user(db, row.user_id)
    await validate_consent(db, row, user)
    if row.expires_at <= utcnow():
        raise HTTPException(409, "关联请求已过期，请重新发起")
    await binding.bind_verified_account(db, principal, user, request, row.id)
    # User lock/cache I/O can wait. Recheck admission immediately before commit.
    await authorization.validate_admin(db, row.admin_context)
    if row.expires_at <= utcnow():
        raise HTTPException(409, "关联请求已过期，请重新发起")
    row.state = "bound"
    row.bound_at = utcnow()
    await db.commit()
    return summary(row)
