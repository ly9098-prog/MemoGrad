"""Mini identity checks shared by consent and finalization, with no flow dependency."""

from time import time

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import read_user_nbf
from app.models.admin_mini_binding_request import AdminMiniBindingRequest
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.services import admin_wechat_authorization as authorization
from app.services import identity_service


async def mini_identity(
    db: AsyncSession, user: User, *, subject: str | None = None
) -> UserAuthIdentity:
    query = select(UserAuthIdentity).where(
        UserAuthIdentity.user_id == user.id,
        UserAuthIdentity.provider == "wechat",
        UserAuthIdentity.namespace == identity_service.wechat_namespace(),
        UserAuthIdentity.verified_at.isnot(None),
    )
    if subject is not None:
        query = query.where(UserAuthIdentity.subject == subject)
    identity = await db.scalar(query.execution_options(populate_existing=True))
    if identity is None:
        raise HTTPException(403, "请使用此学习账号对应的微信登录小程序后确认")
    return identity


async def validate_consent(
    db: AsyncSession, row: AdminMiniBindingRequest, user: User
) -> None:
    context = row.mini_context or {}
    identity = await mini_identity(db, user)
    if (
        identity.id != row.identity_id
        or identity.namespace != context.get("namespace")
        or authorization.digest(identity.subject) != context.get("subject")
        or await read_user_nbf(user.id) != context.get("nbf")
        or context.get("access_exp", 0) <= time()
    ):
        raise HTTPException(409, "小程序确认已失效，请重新登录并确认，或重新发起")
