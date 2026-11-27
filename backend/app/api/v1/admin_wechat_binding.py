"""Admin self-service association; never issues Admin credentials via WeChat."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import AdminPrincipal, get_current_admin
from app.core.browser_origin import enforce_trusted_browser_origin
from app.core.cache import CacheUnavailableError
from app.core.config import settings
from app.core.database import get_db
from app.core.user_web_auth import _secure
from app.schemas.admin_wechat_binding import (
    AdminBindingPassword,
    AdminBindingProof,
    AdminWechatBindingStatus,
    BoundLearningAccount,
)
from app.services import admin_wechat_authorization as authorization
from app.services import admin_wechat_binding_service as binding
from app.services import wechat_oauth_service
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


@router.get(
    "", response_model=AdminWechatBindingStatus, dependencies=[Depends(binding_context)]
)
async def status(
    principal: AdminPrincipal = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    user = await binding.bound_account(db, principal.id)
    return {
        "enabled": wechat_oauth_service.web_wechat_available(),
        "account": binding.account_summary(user) if user else None,
    }


@router.post("/start", dependencies=[Depends(binding_context)])
async def start(
    data: AdminBindingPassword,
    request: Request,
    response: Response,
    principal: AdminPrincipal = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    await binding.verify_password(principal, data.current_password)
    if await binding.bound_account(db, principal.id):
        raise HTTPException(409, "请先解除当前关联")
    try:
        url, state = await authorization.start(principal, request)
    except wechat_oauth_service.WechatOAuthError as error:
        raise HTTPException(503, "微信网站授权尚未开放，请联系平台管理员") from error
    response.set_cookie(
        authorization.COOKIE,
        state,
        httponly=True,
        secure=_secure(request),
        samesite="lax",
        path=authorization.PATH,
        max_age=settings.WECHAT_WEB_STATE_TTL_SEC,
    )
    return {"authorization_url": url}


@router.get("/callback")
async def callback(
    request: Request,
    state: str | None = None,
    code: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    try:
        proof = await authorization.authorize_callback(db, request, state, code)
        fragment = f"wechat-binding={proof}"
    except (
        HTTPException,
        wechat_oauth_service.WechatOAuthError,
        CacheUnavailableError,
    ):
        fragment = "wechat-binding-error"
    response = RedirectResponse(
        f"{settings.ADMIN_WEB_BASE_URL.rstrip('/')}/profile#{fragment}",
        status_code=303,
        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
    )
    response.delete_cookie(authorization.COOKIE, path=authorization.PATH)
    return response


@router.post(
    "/preview",
    response_model=BoundLearningAccount,
    dependencies=[Depends(binding_context)],
)
async def preview(
    data: AdminBindingProof,
    request: Request,
    principal: AdminPrincipal = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    context = await authorization.pending_context(db, principal, request, data.proof)
    user = await binding.verified_learning_account(db, context["unionid"])
    return binding.account_summary(user)


@router.post(
    "/complete",
    response_model=BoundLearningAccount,
    dependencies=[Depends(binding_context)],
)
async def complete(
    data: AdminBindingProof,
    request: Request,
    principal: AdminPrincipal = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    context = await authorization.pending_context(
        db, principal, request, data.proof, consume=True
    )
    user = await binding.bind_verified_account(
        db, principal, context["unionid"], request
    )
    return binding.account_summary(user)


@router.delete("", status_code=204, dependencies=[Depends(binding_context)])
async def unlink(
    data: AdminBindingPassword,
    request: Request,
    principal: AdminPrincipal = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    await binding.verify_password(principal, data.current_password)
    await binding.unbind_account(db, principal, request)
