"""Web owner endpoints. Mini consent uses the existing shared mini router."""

from dataclasses import asdict

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import ConfigDict, Field
from sqlalchemy import select

from app.api.v1.auth_otp_support import _ip, _raise_slider_captcha
from app.core.browser_origin import enforce_trusted_browser_origin
from app.core.cache import CacheUnavailableError
from app.core.config import settings
from app.core.database import get_db
from app.core.runtime_paths import API_V1_PREFIX
from app.core.security import authenticate_user_token, security
from app.schemas.admin_wechat_binding import (
    AdminBindingRequest,
    AdminBindingStart,
    MiniBindingStatusRequest,
)
from app.schemas.captcha import SliderCaptchaVerifyRequest
from app.services import admin_mini_binding_service as shared
from app.services import slider_captcha_service as captcha
from app.services import user_account_merge_service as merge
from app.services import user_mini_binding_service as flow
from app.services.identity_service import IdentityUnavailableError


class Start(AdminBindingStart):
    model_config = ConfigDict(extra="forbid")
    step_up_token: str | None = Field(default=None, max_length=4096)
    accept_unification: bool = Field(strict=True)


async def context(request: Request, response: Response):
    enforce_trusted_browser_origin(request, settings.USER_WEB_BASE_URL)
    response.headers["Cache-Control"] = "no-store"
    try:
        yield
    except CacheUnavailableError as error:
        raise HTTPException(503, "账号关联服务暂不可用，请稍后重试") from error
    except IdentityUnavailableError as error:
        raise HTTPException(409, str(error)) from error


router = APIRouter(
    prefix=f"{API_V1_PREFIX}/auth/mini-binding", dependencies=[Depends(context)]
)


async def owner(
    credentials: HTTPAuthorizationCredentials = Depends(security), db=Depends(get_db)
):
    return await authenticate_user_token(credentials.credentials, db)


def captcha_subject(user, payload):
    return f"{flow.digest(str(user.id) + ':' + payload['jti'])}@user-binding.invalid"


@router.get("")
async def status(auth=Depends(owner), db=Depends(get_db)):
    user, _ = auth
    try:
        await merge.require_movable_source(db, user.id)
    except HTTPException as error:
        if error.status_code != 409:
            raise
        return {
            "enabled": flow.available(),
            "account": None,
            "request": None,
            "can_start": False,
            "blocked_reason": error.detail["message"],
        }
    return {"enabled": flow.available(), "account": None, "request": None}


@router.post("/start")
async def start(data: Start, request: Request, auth=Depends(owner), db=Depends(get_db)):
    flow.require_available()
    user, payload = auth
    await shared.rate_limit(request, "start", f"web-user:{user.id}")
    if not data.accept_unification:
        raise HTTPException(422, "请先阅读并同意账号统一说明")
    try:
        await captcha.consume_ticket(
            ticket=data.captcha_ticket,
            domain="user",
            purpose="bindmini",
            email=captcha_subject(user, payload),
            client_ip=_ip(request),
        )
    except captcha.SliderCaptchaError as error:
        _raise_slider_captcha(error)
    return await flow.create(db, user, payload, request, data.step_up_token)


@router.post("/captcha/slider/start")
async def start_captcha(request: Request, auth=Depends(owner)):
    flow.require_available()
    user, payload = auth
    try:
        return asdict(
            await captcha.issue_challenge(
                domain="user",
                purpose="bindmini",
                email=captcha_subject(user, payload),
                client_ip=_ip(request),
            )
        )
    except captcha.SliderCaptchaError as error:
        _raise_slider_captcha(error)


@router.post("/captcha/slider/verify")
async def verify_captcha(
    data: SliderCaptchaVerifyRequest, request: Request, auth=Depends(owner)
):
    flow.require_available()
    try:
        return asdict(
            await captcha.verify_challenge(
                captcha_id=data.captcha_id,
                x=data.x,
                y=data.y,
                trajectory=[point.model_dump() for point in data.trajectory],
                domain="user",
                client_ip=_ip(request),
            )
        )
    except captcha.SliderCaptchaError as error:
        _raise_slider_captcha(error)


@router.post("/status")
async def result(data: MiniBindingStatusRequest, request: Request, db=Depends(get_db)):
    await shared.rate_limit(
        request, "poll", f"web-result:{flow.digest(data.status_token)}"
    )
    return await flow.read(db, data.request_id, data.status_token, "web")


@router.post("/cancel")
async def cancel(
    data: AdminBindingRequest, request: Request, auth=Depends(owner), db=Depends(get_db)
):
    user, _ = auth
    await shared.rate_limit(request, "cancel", f"web-user:{user.id}")
    # User before Request, same order as mini finalization.
    from app.models.user_mini_binding_request import UserMiniBindingRequest
    from app.services.identity_service import _lock_user

    await _lock_user(db, user.id)
    row = await db.scalar(
        select(UserMiniBindingRequest)
        .where(
            UserMiniBindingRequest.id == data.request_id,
            UserMiniBindingRequest.web_user_id == user.id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if row is None:
        raise HTTPException(404, "关联请求不存在")
    return await shared.cancel(db, row)
