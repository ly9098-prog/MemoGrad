"""Admin self-service association. Website OAuth is not an ownership proof."""

from dataclasses import asdict

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.auth_otp_support import _ip, _raise_slider_captcha
from app.core.admin_security import AdminPrincipal, get_current_admin
from app.core.browser_origin import enforce_trusted_browser_origin
from app.core.cache import CacheUnavailableError
from app.core.config import settings
from app.core.database import get_db
from app.models.admin_mini_binding_request import AdminMiniBindingRequest
from app.schemas.admin_wechat_binding import (
    AdminBindingPassword,
    AdminBindingRequest,
    AdminBindingStart,
    AdminWechatBindingStatus,
    BindingRequestView,
    BindingStartView,
)
from app.schemas.captcha import (
    SliderCaptchaStartResponse,
    SliderCaptchaVerifyRequest,
    SliderCaptchaVerifyResponse,
)
from app.services import admin_mini_binding_service as flow
from app.services import admin_wechat_authorization as authorization
from app.services import admin_wechat_binding_service as binding
from app.services import slider_captcha_service as captcha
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
    # Waiting for the request lock may allow a concurrent completion to commit.
    # Read the association afterwards so account and terminal state agree.
    user = await binding.bound_account(db, principal.id)
    return {
        "enabled": flow.available(),
        "account": binding.account_summary(user) if user else None,
        "request": pending,
    }


@router.post("/start", response_model=BindingStartView)
async def start(
    data: AdminBindingStart,
    request: Request,
    principal: AdminPrincipal = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    flow.require_available()
    await flow.rate_limit(request, "start", f"admin:{principal.id}")
    try:
        await captcha.consume_ticket(
            ticket=data.captcha_ticket,
            domain="admin",
            purpose="bindmini",
            email=captcha_subject(principal),
            client_ip=_ip(request),
        )
    except captcha.SliderCaptchaError as error:
        _raise_slider_captcha(error)
    return await flow.create(db, principal, request)


def captcha_subject(principal: AdminPrincipal) -> str:
    # Adapter to the existing captcha subject field; never a user's email.
    session = authorization.digest(f"{principal.id}:{principal.token_payload['jti']}")
    return f"{session}@admin-binding.invalid"


@router.post("/captcha/slider/start", response_model=SliderCaptchaStartResponse)
async def start_captcha(
    request: Request,
    principal: AdminPrincipal = Depends(get_current_admin),
):
    flow.require_available()
    try:
        challenge = await captcha.issue_challenge(
            domain="admin",
            purpose="bindmini",
            email=captcha_subject(principal),
            client_ip=_ip(request),
        )
    except captcha.SliderCaptchaError as error:
        _raise_slider_captcha(error)
    return asdict(challenge)


@router.post("/captcha/slider/verify", response_model=SliderCaptchaVerifyResponse)
async def verify_captcha(
    data: SliderCaptchaVerifyRequest,
    request: Request,
    principal: AdminPrincipal = Depends(get_current_admin),
):
    flow.require_available()
    try:
        ticket = await captcha.verify_challenge(
            captcha_id=data.captcha_id,
            x=data.x,
            y=data.y,
            trajectory=[point.model_dump() for point in data.trajectory],
            domain="admin",
            client_ip=_ip(request),
        )
    except captcha.SliderCaptchaError as error:
        _raise_slider_captcha(error)
    return asdict(ticket)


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
