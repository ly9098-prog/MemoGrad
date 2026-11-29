"""Validate the existing browser session without another identity challenge."""

from time import time

from fastapi import HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import read_user_nbf
from app.core.user_web_auth import USER_REFRESH_COOKIE_KEY
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.services import identity_service, token_service


async def validate_web_session(
    db: AsyncSession, user: User, payload: dict, request: Request
) -> tuple[RefreshToken, int | None]:
    user = await identity_service._lock_user(db, user.id)
    raw = request.cookies.get(USER_REFRESH_COOKIE_KEY, "")
    refresh = await token_service.verify_refresh_token(db, raw) if raw else None
    marker = await read_user_nbf(user.id)
    if (
        not refresh
        or refresh.user_id != user.id
        or (marker and payload["iat"] < marker)
        or payload["exp"] <= time()
    ):
        raise HTTPException(401, "Web 登录已失效，请重新登录")
    return refresh, marker
