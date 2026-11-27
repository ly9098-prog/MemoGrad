"""Website WeChat OAuth; no miniprogram binding or confirmation endpoints."""

import hashlib
import hmac

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.auth_oauth import _safe_return_to
from app.core.browser_origin import enforce_trusted_browser_origin
from app.core.cache import CacheUnavailableError, cache
from app.core.config import settings
from app.core.database import get_db
from app.core.runtime_paths import API_V1_PREFIX
from app.core.security import (
    create_user_step_up_token,
    decode_user_step_up_token,
    get_current_user,
    read_user_nbf,
)
from app.core.user_web_auth import USER_REFRESH_COOKIE_KEY, _secure
from app.models.user import User
from app.schemas.user import (
    GithubLinkStartRequest,
    GithubStartRequest,
    GithubStartResponse,
)
from app.services import (
    admin_wechat_authorization,
    user_auth_service,
    wechat_oauth_service,
    wechat_web_identity_service,
)

router = APIRouter(prefix=API_V1_PREFIX)
_STATE_COOKIE = "wechat_oauth_state"
_STATE_PATH = "/api/v1/auth/wechat"
_STEP_UP_COOKIE = "wechat_web_step_up"
_RESULT_PATH = "/api/v1/users/me/identities/wechat/web/step-up/result"


def _browser_fingerprint(request: Request) -> str:
    raw = request.cookies.get(USER_REFRESH_COOKIE_KEY, "")
    if not raw:
        raise HTTPException(status_code=401, detail="请重新登录后再操作")
    return hashlib.sha256(raw.encode()).hexdigest()


async def _start(
    context: dict, request: Request, response: Response
) -> GithubStartResponse:
    enforce_trusted_browser_origin(request, settings.USER_WEB_BASE_URL)
    ip = hashlib.sha256(
        (request.client.host if request.client else "unknown").encode()
    ).hexdigest()
    limits = [(f"auth:wechat:start:ip:{ip}", 20, 60)]
    if context.get("user_id"):
        limits.append((f"auth:wechat:start:user:{context['user_id']}", 10, 60))
    try:
        if not await cache.reserve_rate_limits_strict(limits):
            raise HTTPException(
                status_code=429, detail="微信授权操作过于频繁，请稍后重试"
            )
        url, state = await wechat_oauth_service.start_wechat_oauth(context)
    except (CacheUnavailableError, wechat_oauth_service.WechatOAuthError) as exc:
        raise HTTPException(
            status_code=503, detail="微信网页登录暂不可用，请使用其他登录方式"
        ) from exc
    response.set_cookie(
        _STATE_COOKIE,
        state,
        httponly=True,
        secure=_secure(request),
        samesite="lax",
        path=_STATE_PATH,
        max_age=settings.WECHAT_WEB_STATE_TTL_SEC,
    )
    return GithubStartResponse(authorization_url=url, state=state)


def _error(code: str, mode: str | None = None) -> RedirectResponse:
    if mode in {"link", "step_up"}:
        key = "binding_error" if mode == "link" else "verification_error"
        path = f"/account/settings?{key}={code}"
    else:
        path = f"/account/login?auth_error={code}"
    response = RedirectResponse(f"{settings.USER_WEB_BASE_URL}{path}", status_code=303)
    response.delete_cookie(_STATE_COOKIE, path=_STATE_PATH)
    return response


@router.get("/auth/wechat/capabilities")
async def wechat_capabilities(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return {"enabled": wechat_oauth_service.web_wechat_available()}


@router.post("/auth/wechat/start", response_model=GithubStartResponse)
async def start_wechat_login(
    data: GithubStartRequest, request: Request, response: Response
):
    enforce_trusted_browser_origin(request, settings.USER_WEB_BASE_URL)
    try:
        consent = user_auth_service.validate_registration_consent(
            accepted_terms=data.accepted_terms,
            agreement_version=data.agreement_version,
            privacy_version=data.privacy_version,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return await _start(
        {
            "mode": "login",
            "return_to": _safe_return_to(data.return_to),
            "consent": consent,
        },
        request,
        response,
    )


@router.post("/users/me/identities/wechat/start", response_model=GithubStartResponse)
async def start_wechat_link(
    data: GithubLinkStartRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
):
    enforce_trusted_browser_origin(request, settings.USER_WEB_BASE_URL)
    fingerprint = _browser_fingerprint(request)
    if not wechat_oauth_service.web_wechat_available():
        raise HTTPException(status_code=503, detail="微信网页绑定暂未开放")
    await user_auth_service.consume_step_up_token(data.step_up_token, current_user.id)
    return await _start(
        {
            "mode": "link",
            "user_id": current_user.id,
            "nbf": await read_user_nbf(current_user.id),
            "browser": fingerprint,
            "step_up_verified": True,
            "return_to": "/account/settings?linked=wechat",
        },
        request,
        response,
    )


@router.post(
    "/users/me/identities/wechat/web/step-up/start", response_model=GithubStartResponse
)
async def start_wechat_step_up(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
):
    enforce_trusted_browser_origin(request, settings.USER_WEB_BASE_URL)
    return await _start(
        {
            "mode": "step_up",
            "user_id": current_user.id,
            "nbf": await read_user_nbf(current_user.id),
            "browser": _browser_fingerprint(request),
            "return_to": "/account/settings?verified=wechat",
        },
        request,
        response,
    )


@router.post("/users/me/identities/wechat/web/step-up/result")
async def wechat_step_up_result(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
):
    enforce_trusted_browser_origin(request, settings.USER_WEB_BASE_URL)
    token = request.cookies.get(_STEP_UP_COOKIE, "")
    payload = decode_user_step_up_token(token, user_id=current_user.id)
    if payload.get("iat", 0) < (await read_user_nbf(current_user.id) or 0):
        raise HTTPException(status_code=401, detail="安全验证已失效")
    response.delete_cookie(_STEP_UP_COOKIE, path=_RESULT_PATH)
    return {"step_up_token": token}


async def _callback_response(
    db: AsyncSession,
    request: Request,
    context: dict,
    user: User,
    identity_id: int,
) -> RedirectResponse:
    target = _safe_return_to(str(context.get("return_to") or "/dashboard"))
    response = RedirectResponse(
        f"{settings.USER_WEB_BASE_URL}{target}", status_code=303
    )
    response.delete_cookie(_STATE_COOKIE, path=_STATE_PATH)
    if context["mode"] == "step_up":
        marker = await read_user_nbf(user.id)
        if marker != context.get("nbf"):
            return _error("account_unavailable", "step_up")
        proof = create_user_step_up_token(
            user.id, identity_id=identity_id, issued_at=marker
        )
        response.set_cookie(
            _STEP_UP_COOKIE,
            proof,
            httponly=True,
            secure=_secure(request),
            samesite="lax",
            path=_RESULT_PATH,
            max_age=300,
        )
    else:
        await user_auth_service.issue_web_session(db, user, response, request)
    return response


@router.get("/auth/wechat/callback")
async def wechat_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    try:
        bridge = await admin_wechat_authorization.callback_bridge(state, code)
    except CacheUnavailableError:
        return _error("wechat_failed")
    if bridge:
        return RedirectResponse(bridge, status_code=303, headers={
            "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
        })
    if (
        not state
        or len(state) != 32
        or not hmac.compare_digest(
            state.encode(), request.cookies.get(_STATE_COOKIE, "").encode()
        )
    ):
        return _error("wechat_failed")
    mode = None
    try:
        context = await wechat_oauth_service.consume_wechat_state(state)
        mode = context.get("mode")
        if mode in {"link", "step_up"} and not hmac.compare_digest(
            str(context.get("browser") or ""), _browser_fingerprint(request)
        ):
            return _error("account_unavailable", mode)
        if not code:
            return _error("wechat_cancelled", mode)
        profile = await wechat_oauth_service.exchange_wechat_code(code)
        user, identity = await wechat_web_identity_service.resolve_web_wechat(
            db, context, profile
        )
    except wechat_web_identity_service.WechatIdentityError as exc:
        return _error(str(exc), mode)
    except (wechat_oauth_service.WechatOAuthError, HTTPException):
        return _error("wechat_failed", mode)
    return await _callback_response(db, request, context, user, identity.id)
