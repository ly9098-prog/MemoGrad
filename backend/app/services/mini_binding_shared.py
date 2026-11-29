"""Durable mini-binding primitives shared by the Admin and user flows.

Both flows write into separate tables but must agree on the request states,
six-character code alphabet and public summary shape. Keeping them here avoids
the Admin flow importing the user flow (and vice versa) just to reuse constants.
"""

import hashlib
import hmac
import secrets

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import cache
from app.core.config import settings
from app.core.time_utils import serialize_utc_datetime
from app.models.admin_mini_binding_request import AdminMiniBindingRequest
from app.models.user_mini_binding_request import UserMiniBindingRequest

ACTIVE = ("pending", "mini_confirmed")
ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"


def digest(prefix: str, value: str) -> str:
    return hmac.new(
        settings.APP_SECRET.encode(), f"{prefix}:{value}".encode(), hashlib.sha256
    ).hexdigest()


def normalize_code(locator: str) -> str:
    return locator.replace("-", "").replace(" ", "").upper()


def code_digest(locator: str) -> str:
    return digest("admin-mini", normalize_code(locator))


def user_code_digest(locator: str) -> str:
    return digest("user-mini", normalize_code(locator))


def summary(row) -> dict:
    return {
        "request_id": row.id,
        "state": row.state,
        "expires_at": serialize_utc_datetime(row.expires_at),
        "account": (row.mini_context or {}).get("account"),
    }


async def unique_code(db: AsyncSession) -> str:
    """Reserve a six-character code unused by either binding table."""
    for _ in range(8):
        code = "".join(secrets.choice(ALPHABET) for _ in range(6))
        admin_taken = await db.scalar(
            select(AdminMiniBindingRequest.id).where(
                AdminMiniBindingRequest.code_digest == code_digest(code)
            )
        )
        user_taken = await db.scalar(
            select(UserMiniBindingRequest.id).where(
                UserMiniBindingRequest.code_digest == user_code_digest(code)
            )
        )
        if admin_taken or user_taken:
            continue
        if await cache.acquire_lock_strict(
            f"mini-code:reserved:{code_digest(code)}", "1", ttl=360
        ):
            return code
    raise HTTPException(503, "关联码暂不可用，请稍后重试")
