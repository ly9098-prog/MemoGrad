"""Read-only request receipts survive the intentional learning-session rotation."""

import hashlib
import hmac
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.time_utils import serialize_utc_datetime, utcnow
from app.models.admin_mini_binding_request import AdminMiniBindingRequest


def receipt(row: AdminMiniBindingRequest) -> str | None:
    if row.user_id is None or row.mini_context is None:
        return None
    # A dedicated MAC scope cannot be used as an access/refresh token or consent.
    value = (
        f"mini-binding-status:v1:{row.id}:{row.user_id}:{row.expires_at.isoformat()}"
    )
    return hmac.new(
        settings.APP_SECRET.encode(), value.encode(), hashlib.sha256
    ).hexdigest()


async def read(db: AsyncSession, request_id: str, token: str) -> dict:
    row = await db.get(AdminMiniBindingRequest, request_id)
    expected = receipt(row) if row else None
    if (
        not expected
        or not hmac.compare_digest(expected, token)
        or utcnow() > row.expires_at + timedelta(seconds=60)
    ):
        raise HTTPException(404, "关联结果已失效，请返回首页查看账号状态")
    state = row.state
    if state in {"pending", "mini_confirmed"} and row.expires_at <= utcnow():
        state = "expired"
    return {
        "request_id": row.id,
        "state": state,
        "expires_at": serialize_utc_datetime(row.expires_at),
    }
