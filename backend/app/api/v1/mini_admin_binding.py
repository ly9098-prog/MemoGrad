"""User-domain mini confirmation. This router has no Admin-token issuer."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import CacheUnavailableError
from app.core.database import get_db
from app.core.runtime_paths import API_V1_PREFIX
from app.core.security import authenticate_user_token, security
from app.models.admin import AdminUser, Role
from app.models.app_user_admin_binding import AppUserAdminBinding
from app.models.user_auth import UserAuthIdentity
from app.schemas.admin_wechat_binding import (
    MiniBindingCurrent,
    MiniBindingDecision,
    MiniBindingDecisionView,
    MiniBindingLookup,
    MiniBindingPreview,
    MiniBindingStatusRequest,
    MiniBindingStatusView,
)
from app.services import admin_mini_binding_service as flow
from app.services import mini_binding_consent_service as consent
from app.services import mini_binding_status_service as result_status
from app.services import user_mini_binding_service as user_flow
from app.services.admin_wechat_authorization import AdminBindingSessionInvalid, digest
from app.services.identity_service import IdentityUnavailableError


async def context(response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        yield
    except AdminBindingSessionInvalid as error:
        raise HTTPException(409, "管理端关联授权已失效，请在 Web 重新发起") from error
    except CacheUnavailableError as error:
        raise HTTPException(503, "账号关联服务暂不可用，请稍后重试") from error
    except IdentityUnavailableError as error:
        raise HTTPException(409, str(error)) from error


router = APIRouter(
    prefix=f"{API_V1_PREFIX}/auth/admin-binding",
    tags=["Mini Admin binding"],
    dependencies=[Depends(context)],
)


@router.get("/current", response_model=MiniBindingCurrent)
async def current(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db),
):
    user, _ = await authenticate_user_token(credentials.credentials, db)
    relation = (
        await db.execute(
            select(AdminUser, Role)
            .join(
                AppUserAdminBinding, AppUserAdminBinding.admin_user_id == AdminUser.id
            )
            .join(Role, Role.id == AdminUser.role_id)
            .where(AppUserAdminBinding.user_id == user.id)
        )
    ).first()
    admin = None
    if relation:
        owner, role = relation
        admin = {
            "name": owner.display_name or owner.username,
            "username": owner.username,
            "role": role.display_name,
        }
    return {
        "user_binding_enabled": user_flow.available(),
        "user_bound": bool(await db.scalar(select(UserAuthIdentity.id).where(UserAuthIdentity.user_id == user.id, UserAuthIdentity.provider.in_(("email", "github", "password")), UserAuthIdentity.verified_at.isnot(None)).limit(1))),
        "enabled": flow.available(),
        "bound": bool(relation),
        "active": bool(relation and relation[0].is_active),
        "admin": admin,
    }


@router.post("/lookup", response_model=MiniBindingPreview)
async def lookup(
    data: MiniBindingLookup,
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db),
):
    user, _ = await authenticate_user_token(credentials.credentials, db)
    await flow.rate_limit(request, "lookup", f"user:{user.id}", data.locator)
    if await user_flow.find(db, data.locator):
        if not data.supports_user_unification:
            raise HTTPException(409, {"error_code": "ACCOUNT_CLIENT_UPDATE_REQUIRED"})
        return await user_flow.preview(db, user, data.locator)
    return await consent.preview(db, user, data.locator)


@router.post("/status", response_model=MiniBindingStatusView)
async def status(
    data: MiniBindingStatusRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    # Deliberately no user bearer: completing binding revokes that session.
    await flow.rate_limit(request, "status", f"receipt:{digest(data.status_token)}")
    if await user_flow.find(db, data.request_id):
        return await user_flow.read(db, data.request_id, data.status_token, "mini")
    return await result_status.read(db, data.request_id, data.status_token)


@router.post("/decision", response_model=MiniBindingDecisionView)
async def decision(
    data: MiniBindingDecision,
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db),
):
    user, payload = await authenticate_user_token(credentials.credentials, db)
    await flow.rate_limit(request, "decision", f"user:{user.id}", data.locator)
    if await user_flow.find(db, data.locator):
        if not data.supports_user_unification or (data.agree and data.consent_version != user_flow.CONSENT_VERSION):
            raise HTTPException(409, {"error_code": "ACCOUNT_CLIENT_UPDATE_REQUIRED"})
        return await user_flow.decide(db, user.id, data.locator, data.code, data.agree, payload, data.nickname_source, data.nickname_value)
    return await consent.decide(
        db, user.id, data.locator, data.code, data.agree, payload, request
    )
