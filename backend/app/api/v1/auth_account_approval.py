"""Session-backed slider approval, separate from proof of a new identity."""

import hashlib
import hmac
from dataclasses import asdict

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import Field

from app.api.v1.auth_otp_support import _ip, _raise_slider_captcha
from app.core.browser_origin import enforce_trusted_browser_origin
from app.core.cache import CacheUnavailableError
from app.core.config import settings
from app.core.database import get_db
from app.core.security import authenticate_user_token, security
from app.schemas.base import BaseModel
from app.schemas.captcha import SliderCaptchaVerifyRequest
from app.services import identity_service, user_auth_service
from app.services import slider_captcha_service as captcha
from app.services.user_web_session_service import validate_web_session


class Approval(BaseModel):
    captcha_ticket: str = Field(min_length=32, max_length=128)
    exclude_identity_id: int | None = Field(default=None, gt=0)


async def context(request: Request, response: Response):
    enforce_trusted_browser_origin(request, settings.USER_WEB_BASE_URL)
    response.headers["Cache-Control"] = "no-store"
    try:
        yield
    except CacheUnavailableError as error:
        raise HTTPException(503, "账号操作暂不可用，请稍后重试") from error
    except identity_service.IdentityUnavailableError as error:
        raise HTTPException(409, str(error)) from error


router = APIRouter(prefix="/auth/account-approval", dependencies=[Depends(context)])


async def owner(
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db=Depends(get_db),
):
    user, payload = await authenticate_user_token(credentials.credentials, db)
    await validate_web_session(db, user, payload, request)
    return user, payload


def subject(user, payload: dict) -> str:
    digest = hmac.new(
        settings.APP_SECRET.encode(),
        f"account-approval:{user.id}:{payload['jti']}".encode(),
        hashlib.sha256,
    ).hexdigest()
    return f"{digest}@account-approval.invalid"


@router.post("/captcha/slider/start")
async def start_captcha(request: Request, auth=Depends(owner)):
    user, payload = auth
    try:
        return asdict(
            await captcha.issue_challenge(
                domain="user",
                purpose="account",
                email=subject(user, payload),
                client_ip=_ip(request),
            )
        )
    except captcha.SliderCaptchaError as error:
        _raise_slider_captcha(error)


@router.post("/captcha/slider/verify")
async def verify_captcha(
    data: SliderCaptchaVerifyRequest, request: Request, auth=Depends(owner)
):
    try:
        return asdict(
            await captcha.verify_challenge(
                captcha_id=data.captcha_id,
                x=data.x,
                y=data.y,
                trajectory=[p.model_dump() for p in data.trajectory],
                domain="user",
                client_ip=_ip(request),
            )
        )
    except captcha.SliderCaptchaError as error:
        _raise_slider_captcha(error)


@router.post("")
async def approve(
    data: Approval, request: Request, auth=Depends(owner), db=Depends(get_db)
):
    user, payload = auth
    try:
        await captcha.consume_ticket(
            ticket=data.captcha_ticket,
            domain="user",
            purpose="account",
            email=subject(user, payload),
            client_ip=_ip(request),
        )
    except captcha.SliderCaptchaError as error:
        _raise_slider_captcha(error)
    identities = await identity_service.list_user_identities(db, user.id)
    excluded = next((i for i in identities if i.id == data.exclude_identity_id), None)
    if data.exclude_identity_id is not None and excluded is None:
        raise HTTPException(409, "登录方式已变化，请刷新后重试")
    excluded_wechat = excluded is not None and excluded.provider in {
        "wechat",
        "wechat_web",
    }
    retained = next(
        (
            i
            for i in identities
            if i.verified_at is not None
            and i.id != data.exclude_identity_id
            and not (excluded_wechat and i.provider in {"wechat", "wechat_web"})
        ),
        None,
    )
    if retained is None:
        raise HTTPException(409, "至少需要保留一种登录方式")
    # Legacy parameter name is retained for existing mutation APIs. This grants
    # a single session-approved operation; it does not prove mailbox ownership.
    return {
        "step_up_token": await user_auth_service.issue_step_up_token(
            user.id, retained.id
        )
    }
