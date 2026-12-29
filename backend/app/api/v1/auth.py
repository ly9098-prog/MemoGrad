import hashlib

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import CacheUnavailableError, cache
from app.core.config import settings
from app.core.database import get_db
from app.core.error_codes import ApiError, ErrorCode
from app.core.runtime_paths import API_V1_PREFIX
from app.core.security import (
    get_current_user,
    issue_user_token,
    read_user_nbf,
    set_user_nbf,
)
from app.core.time_utils import normalize_to_naive_utc, utcnow_aware
from app.core.user_security_actions import UserSecurityAction
from app.models.user import User
from app.schemas.user import (
    DeletionResponse,
    RefreshRequest,
    TokenResponse,
    UserResponse,
    UserUpdate,
    WechatLogin,
)
from app.services import (
    account_erasure_service,
    token_service,
    user_auth_service,
    user_service,
)
from app.services.detached_wechat_service import DetachedWechatRegistrationRequiredError
from app.services.user_activity_service import record_user_activity
from app.services.user_security_event_service import (
    record_user_security_event,
    record_user_security_event_once,
    record_user_security_event_safely,
)

router = APIRouter(prefix=f"{API_V1_PREFIX}")
MAX_AVATAR_UPLOAD_BYTES = 5 * 1024 * 1024


def _user_login_rate_key(request: Request) -> str:
    client_ip = request.client.host if request.client else "unknown"
    digest = hashlib.sha256(client_ip.encode("utf-8")).hexdigest()
    return f"user:login:fail:{digest}"


async def _record_invalid_wechat_code(request: Request, rate_key: str) -> None:
    await record_user_security_event_safely(
        action=UserSecurityAction.AUTH_FAILED,
        actor_type="anonymous",
        status="failed",
        severity="normal",
        client_source="miniprogram",
        auth_provider="wechat",
        reason_code="invalid_wechat_code",
        request=request,
    )
    try:
        await cache.increment_strict(rate_key, ttl=settings.USER_LOGIN_WINDOW_SEC)
    except CacheUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service temporarily unavailable",
        ) from exc


@router.post("/auth/login", response_model=TokenResponse)
async def login(
    data: WechatLogin, request: Request, db: AsyncSession = Depends(get_db)
):
    try:
        consent = user_auth_service.validate_registration_consent(
            accepted_terms=data.accepted_terms,
            agreement_version=data.agreement_version,
            privacy_version=data.privacy_version,
        )
    except user_auth_service.RegistrationConsentError as exc:
        raise HTTPException(status_code=422, detail={"code": exc.code}) from exc

    rate_key = _user_login_rate_key(request)
    try:
        failures = int(await cache.get_strict(rate_key) or 0)
    except CacheUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service temporarily unavailable",
        ) from exc
    if failures >= settings.USER_LOGIN_MAX_FAILURES:
        await record_user_security_event_once(
            throttle_key=rate_key,
            ttl_sec=settings.USER_LOGIN_WINDOW_SEC,
            action=UserSecurityAction.AUTH_BLOCKED,
            actor_type="anonymous",
            status="blocked",
            severity="important",
            client_source="miniprogram",
            auth_provider="wechat",
            reason_code="login_rate_limited",
            request=request,
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="登录尝试过于频繁，请稍后重试",
            headers={"Retry-After": str(settings.USER_LOGIN_WINDOW_SEC)},
        )

    try:
        token, expires_at, user = await user_service.wechat_login(
            db,
            data.code,
            **(
                {"allow_detached_registration": True}
                if data.allow_detached_registration
                else {}
            ),
        )
    except DetachedWechatRegistrationRequiredError as exc:
        raise HTTPException(
            409, {"error_code": "WECHAT_IDENTITY_DETACHED", "message": str(exc)}
        ) from exc
    except ApiError as exc:
        if exc.code != ErrorCode.WECHAT_LOGIN_CODE_INVALID:
            raise
        await _record_invalid_wechat_code(request, rate_key)
        raise
    except ValueError as e:
        await _record_invalid_wechat_code(request, rate_key)
        raise HTTPException(status_code=401, detail=str(e))

    try:
        await cache.delete_strict(rate_key)
    except CacheUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service temporarily unavailable",
        ) from exc

    refresh_token = await token_service.stage_refresh_token(db, user.id)
    await user_auth_service.record_consents(db, user.id, consent, commit=False)
    user_response = await user_service.get_user_response(db, user)
    user_id = user.id
    user_label = user.nickname
    await record_user_security_event(
        db,
        action=UserSecurityAction.SESSION_ISSUED,
        actor_type="user",
        actor_user_id=user_id,
        actor_label=user_label,
        target_user_id=user_id,
        target_label=user_label,
        client_source="miniprogram",
        auth_provider="wechat",
        severity="low",
        status="success",
        request=request,
        commit=False,
    )
    await db.commit()
    await record_user_activity(db, user, "miniprogram")

    return TokenResponse(
        access_token=token,
        expires_at=expires_at,
        refresh_token=refresh_token,
        user=user_response,
    )


@router.post("/auth/refresh", response_model=TokenResponse)
async def refresh(
    data: RefreshRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    token_record = await token_service.verify_refresh_token(db, data.refresh_token)
    if not token_record:
        raise HTTPException(status_code=401, detail="刷新令牌无效或已过期")

    # Validate account state before consuming/rotating the token.
    result = await db.execute(select(User).where(User.id == token_record.user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=401, detail="用户不存在")
    lifecycle = getattr(user, "lifecycle_status", "active") or "active"
    if user.deleted_at is not None or lifecycle != "active":
        await token_service.revoke_all_user_tokens(db, user.id)
        raise HTTPException(status_code=401, detail="账号已注销")
    if user.is_banned:
        await token_service.revoke_all_user_tokens(db, user.id)
        raise HTTPException(status_code=403, detail="账号已封禁")

    # A logout that lands while this refresh is in flight advances the marker;
    # the session then predates the logout and must not mint a fresh credential.
    nbf_before = await read_user_nbf(user.id)

    # Stage the rotation so it commits with the success event below. A failure
    # before commit leaves the old token usable instead of stranding the client.
    try:
        new_refresh_token = await token_service.rotate_refresh_token(db, token_record)
    except ValueError:
        raise HTTPException(status_code=401, detail="刷新令牌无效或已使用")

    if await read_user_nbf(user.id) != nbf_before:
        await token_service.revoke_all_user_tokens(db, user.id)
        raise HTTPException(status_code=401, detail="会话已失效，请重新登录")

    # Do not let the issuer adopt a logout marker that appeared after the last
    # equality check. Bind issuance to the marker that authorized this refresh.
    if await read_user_nbf(user.id) != nbf_before:
        await token_service.revoke_all_user_tokens(db, user.id)
        raise HTTPException(status_code=401, detail="会话已失效，请重新登录")
    new_jwt, new_expires_at = await issue_user_token(user.id, expected_nbf=nbf_before)
    user_response = await user_service.get_user_response(db, user)
    user_id = user.id
    user_label = user.nickname
    await record_user_security_event(
        db,
        action=UserSecurityAction.SESSION_REFRESHED,
        actor_type="user",
        actor_user_id=user_id,
        actor_label=user_label,
        target_user_id=user_id,
        target_label=user_label,
        client_source="miniprogram",
        auth_provider="refresh",
        severity="low",
        status="success",
        request=request,
        commit=False,
    )
    await db.commit()
    await record_user_activity(db, user, "miniprogram")

    return TokenResponse(
        access_token=new_jwt,
        expires_at=new_expires_at,
        refresh_token=new_refresh_token,
        user=user_response,
    )


@router.get("/users/me", response_model=UserResponse)
async def get_me(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return await user_service.get_user_response(db, current_user)


@router.put("/users/me", response_model=UserResponse)
async def update_me(
    data: UserUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user = await user_service.update_user(db, current_user.id, data.nickname)
    if not user:
        raise HTTPException(status_code=404, detail="用户不存在")
    return await user_service.get_user_response(db, user)


@router.post("/users/me/avatar", response_model=UserResponse)
async def upload_my_avatar(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Upload and persist the current user's WeChat-selected avatar.

    The miniprogram ``chooseAvatar`` API returns a temporary local file.  This
    endpoint converts it to a bounded JPEG and stores it in server/object
    storage so clearing WeChat cache or reinstalling the miniprogram does not
    lose the profile image.
    """
    try:
        raw = await file.read(MAX_AVATAR_UPLOAD_BYTES + 1)
    finally:
        await file.close()

    if not raw:
        raise HTTPException(status_code=400, detail="头像文件为空")
    if len(raw) > MAX_AVATAR_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="头像文件不能超过 5MB")

    try:
        user = await user_service.replace_user_avatar(db, current_user, raw)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail="头像存储服务暂时不可用") from exc

    return await user_service.get_user_response(db, user)


@router.post("/auth/logout", status_code=200)
async def logout(
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Logout current device: revoke all active refresh tokens for the user.

    The frontend should also clear local auth state after this call.
    """
    await record_user_security_event(
        db,
        action=UserSecurityAction.SESSION_LOGOUT,
        actor_type="user",
        actor_user_id=current_user.id,
        actor_label=current_user.nickname,
        target_user_id=current_user.id,
        target_label=current_user.nickname,
        client_source="miniprogram",
        auth_provider="session",
        severity="low",
        status="success",
        request=request,
        commit=False,
    )
    await token_service.revoke_all_user_tokens(db, current_user.id)
    await set_user_nbf(current_user.id)
    return {"message": "已退出登录"}


@router.post("/users/me/deletion-request", response_model=DeletionResponse)
async def request_deletion(
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Request account deletion: soft-deletes the user account.

    Effects:
    - Marks the user as deleted (deleted_at set)
    - Revokes all active refresh tokens
    - The account can no longer be used to authenticate
    - User data (practice records, wrong questions, etc.) remains
      in the database for a grace period, then is cleaned up by
      a background job.

    Note: This action is irreversible. The user must re-register
    (get a new account) to use the service again.
    """
    current_user = await db.scalar(
        select(User)
        .where(User.id == current_user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if current_user is None:
        raise HTTPException(status_code=401, detail="账号不存在")
    if current_user.deleted_at:
        raise HTTPException(status_code=400, detail="账号已注销")

    now = utcnow_aware()
    user_id = current_user.id
    user_label = current_user.nickname
    previous_avatar_url = current_user.avatar_url
    account_erasure_service.tombstone_cancelled_user(current_user)
    if not current_user.is_banned:
        from app.services.identity_service import tombstone_user_identities

        await tombstone_user_identities(db, current_user.id)
    current_user.deleted_at = normalize_to_naive_utc(now)
    await record_user_security_event(
        db,
        action=UserSecurityAction.ACCOUNT_DELETION_REQUESTED,
        actor_type="user",
        actor_user_id=user_id,
        actor_label=user_label,
        target_user_id=user_id,
        target_label=user_label,
        client_source="miniprogram",
        auth_provider="session",
        severity="important",
        status="success",
        request=request,
        commit=False,
    )
    await db.commit()

    # Profile media is account-scoped.  Remove it after the database state is
    # committed; storage cleanup is best-effort and must not undo deletion.
    await user_service.delete_user_avatar_file(previous_avatar_url)

    # Revoke all tokens so ongoing sessions are immediately invalidated
    await token_service.revoke_all_user_tokens(db, current_user.id)
    await set_user_nbf(current_user.id)

    return DeletionResponse(
        message="账号注销申请已提交，相关数据将按隐私政策处理",
        deleted_at=int(now.timestamp()),
    )
