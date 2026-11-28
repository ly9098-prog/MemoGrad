"""Admin self-service association. Website OAuth is not an ownership proof."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import AdminPrincipal, get_current_admin
from app.core.browser_origin import enforce_trusted_browser_origin
from app.core.cache import CacheUnavailableError
from app.core.config import settings
from app.core.database import get_db
from app.models.admin_mini_binding_request import AdminMiniBindingRequest
from app.schemas.admin_wechat_binding import (
    AdminBindingPassword,
    AdminBindingRequest,
    AdminWechatBindingStatus,
    BindingRequestView,
    BindingStartView,
)
from app.services import admin_mini_binding_service as flow
from app.services import admin_wechat_authorization as authorization
from app.services import admin_wechat_binding_service as binding
from app.services.identity_service import IdentityUnavailableError

router = APIRouter(prefix=authorization.PATH, tags=["Admin WeChat binding"])


async def binding_context(request: Request, response: Response):
    enforce_trusted_browser_origin(request, settings.ADMIN_WEB_BASE_URL)
    response.headers["Cache-Control"] = "no-store"
    try:
        yield
    except CacheUnavailableError as error:
        raise HTTPException(503, "账号关联服务暂不可用，请稍后重试") from error
    except IdentityUnavailableError as error:
        raise HTTPException(409, str(error)) from error


router.dependencies.append(Depends(binding_context))


@router.get("", response_model=AdminWechatBindingStatus)
async def status(
    request: Request,
    principal: AdminPrincipal = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    await flow.rate_limit(request, "poll", f"admin:{principal.id}")
    user = await binding.bound_account(db, principal.id)
    row = await db.scalar(
        select(AdminMiniBindingRequest)
        .where(
            AdminMiniBindingRequest.admin_user_id == principal.id,
            AdminMiniBindingRequest.state.in_(flow.ACTIVE),
        )
        .order_by(AdminMiniBindingRequest.created_at.desc())
        .limit(1)
    )
    pending = None
    if row and row.admin_context["admin_jti"] == principal.token_payload["jti"]:
        try:
            row = await flow.owner_request(db, principal, request, row.id)
            pending = flow.summary(row)
        except HTTPException as error:
            if error.status_code != 401:
                raise
    return {
        "enabled": flow.available(),
        "account": binding.account_summary(user) if user else None,
        "request": pending,
    }


@router.post("/start", response_model=BindingStartView)
async def start(
    data: AdminBindingPassword,
    request: Request,
    principal: AdminPrincipal = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    flow.require_available()
    await flow.rate_limit(request, "start", f"admin:{principal.id}")
    await binding.verify_password(principal, data.current_password)
    return await flow.create(db, principal, request)


@router.get("/requests/{request_id}", response_model=BindingRequestView)
async def poll(
    request_id: str,
    request: Request,
    principal: AdminPrincipal = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    await flow.rate_limit(request, "poll", f"admin:{principal.id}", request_id)
    row = await flow.owner_request(db, principal, request, request_id)
    return flow.summary(row)


@router.post("/complete", response_model=BindingRequestView)
async def complete(
    data: AdminBindingRequest,
    request: Request,
    principal: AdminPrincipal = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    flow.require_available()
    await flow.rate_limit(request, "complete", f"admin:{principal.id}", data.request_id)
    row = await flow.owner_request(db, principal, request, data.request_id)
    return await flow.complete(db, principal, request, row)


@router.post("/cancel", response_model=BindingRequestView)
async def cancel(
    data: AdminBindingRequest,
    request: Request,
    principal: AdminPrincipal = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    await flow.rate_limit(request, "cancel", f"admin:{principal.id}", data.request_id)
    row = await flow.owner_request(db, principal, request, data.request_id)
    return await flow.cancel(db, row)


@router.delete("", status_code=204)
async def unlink(
    data: AdminBindingPassword,
    request: Request,
    principal: AdminPrincipal = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    await flow.rate_limit(request, "unlink", f"admin:{principal.id}")
    await binding.verify_password(principal, data.current_password)
    await binding.unbind_account(db, principal, request)
