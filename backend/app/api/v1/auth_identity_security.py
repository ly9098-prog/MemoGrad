from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.auth_otp_support import _ip, _raise_otp
from app.core.cache import CacheUnavailableError
from app.core.database import get_db
from app.core.email_address import normalize_email
from app.core.security import get_current_user
from app.core.user_security_actions import UserSecurityAction
from app.core.user_web_auth import delete_user_refresh_cookie
from app.models.user import User
from app.schemas.user import (
    ChangeEmailStartRequest,
    IdentityEmailVerifyRequest,
    IdentityUnlinkRequest,
    OtpStartResponse,
    WechatLogin,
)
from app.services import (
    email_otp_service,
    identity_service,
    user_auth_service,
    user_service,
)
from app.services.user_security_event_service import (
    record_user_security_event,
    record_user_security_event_safely,
)

router = APIRouter()


async def _record_identity_failure(
    *,
    db: AsyncSession,
    action: str,
    reason_code: str,
    current_user: User,
    request: Request,
    client_source: str = "web",
    auth_provider: str | None = None,
) -> None:
    user_id = int(current_user.id)
    user_label = current_user.nickname
    # The failing business request may still hold a write lock. Failure events
    # use an isolated session, so release this transaction before attempting it.
    await db.rollback()
    await record_user_security_event_safely(
        action=action,
        actor_type="user",
        actor_user_id=user_id,
        actor_label=user_label,
        target_user_id=user_id,
        target_label=user_label,
        status="failed",
        severity="normal",
        client_source=client_source,
        auth_provider=auth_provider,
        reason_code=reason_code,
        request=request,
        session_source=db,
    )


@router.post(
    "/users/me/identities/email/step-up/start", response_model=OtpStartResponse
)
async def start_email_step_up(
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    identities = await identity_service.list_user_identities(db, current_user.id)
    email_identity = next(
        (
            item
            for item in identities
            if item.provider == "email" and item.namespace == "user"
        ),
        None,
    )
    if email_identity is None:
        raise HTTPException(status_code=409, detail="当前账号未绑定邮箱")
    try:
        issued = await email_otp_service.issue_otp(
            domain="user",
            email=email_identity.subject,
            purpose="step_up",
            client_ip=_ip(request),
            user_id=current_user.id,
        )
    except email_otp_service.OtpError as exc:
        _raise_otp(exc)
    return OtpStartResponse(
        challenge_id=issued.challenge_id,
        expires_in=issued.expires_in,
        resend_after=issued.resend_after,
    )


@router.post("/users/me/identities/email/step-up/verify")
async def verify_email_step_up(
    data: IdentityEmailVerifyRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        challenge = await email_otp_service.consume_otp(
            challenge_id=data.challenge_id,
            code=data.code,
            domain="user",
            purpose="step_up",
            client_ip=_ip(request),
        )
    except email_otp_service.OtpError as exc:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_STEP_UP_FAILED,
            reason_code="otp_rejected",
            current_user=current_user,
            request=request,
            auth_provider="email",
        )
        _raise_otp(exc)
    if int(challenge.get("user_id") or 0) != current_user.id:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_STEP_UP_FAILED,
            reason_code="identity_changed",
            current_user=current_user,
            request=request,
            auth_provider="email",
        )
        raise HTTPException(status_code=401, detail="验证码不属于当前账号")
    identity = await identity_service.find_identity(
        db, provider="email", namespace="user", subject=str(challenge["email"])
    )
    if identity is None or identity.user_id != current_user.id:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_STEP_UP_FAILED,
            reason_code="identity_changed",
            current_user=current_user,
            request=request,
            auth_provider="email",
        )
        raise HTTPException(status_code=401, detail="邮箱状态已变化，请重新验证")
    return {
        "step_up_token": await user_auth_service.issue_step_up_token(
            current_user.id, identity.id
        )
    }


@router.post("/users/me/identities/email/change/start", response_model=OtpStartResponse)
async def start_email_change(
    data: ChangeEmailStartRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        email = normalize_email(data.email)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    identities = await identity_service.list_user_identities(db, current_user.id)
    current_email = next(
        (item for item in identities if item.provider == "email"), None
    )
    if current_email is None:
        raise HTTPException(status_code=409, detail="当前账号未绑定邮箱")
    try:
        # Verify the step-up proof before touching the target address so an
        # unauthenticated-for-sensitive-actions caller cannot use the 409/400
        # difference to enumerate registered emails.
        await user_auth_service.authorize_email_change(
            user_id=current_user.id,
            email=email,
            old_email=current_email.subject,
            step_up_token=data.step_up_token,
            challenge_id=data.challenge_id,
        )
        existing, _owner = await identity_service.find_identity_user(
            db, provider="email", namespace="user", subject=email
        )
    except email_otp_service.OtpError as exc:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_EMAIL_CHANGE_FAILED,
            reason_code="otp_rejected",
            current_user=current_user,
            request=request,
            auth_provider="email",
        )
        _raise_otp(exc)
    except identity_service.IdentityUnavailableError as exc:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_EMAIL_CHANGE_FAILED,
            reason_code="identity_unavailable",
            current_user=current_user,
            request=request,
            auth_provider="email",
        )
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if existing is not None:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_EMAIL_CHANGE_FAILED,
            reason_code="identity_conflict",
            current_user=current_user,
            request=request,
            auth_provider="email",
        )
        raise HTTPException(status_code=409, detail="该邮箱已绑定到其他账号")
    try:
        issued = await email_otp_service.issue_otp(
            domain="user",
            email=email,
            purpose="bind",
            client_ip=_ip(request),
            user_id=current_user.id,
            metadata={"operation": "change_email", "old_email": current_email.subject},
        )
    except email_otp_service.OtpError as exc:
        _raise_otp(exc)
    return OtpStartResponse(
        challenge_id=issued.challenge_id,
        expires_in=issued.expires_in,
        resend_after=issued.resend_after,
    )


@router.post("/users/me/identities/email/change/verify")
async def verify_email_change(
    data: IdentityEmailVerifyRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        challenge = await email_otp_service.consume_otp(
            challenge_id=data.challenge_id,
            code=data.code,
            domain="user",
            purpose="bind",
            client_ip=_ip(request),
        )
        if challenge.get("metadata", {}).get("operation") != "change_email":
            raise email_otp_service.OtpError("验证码用途不匹配")
        if int(challenge.get("user_id") or 0) != current_user.id:
            raise email_otp_service.OtpError("验证码不属于当前账号")
        await identity_service.replace_email_identity(
            db,
            user_id=current_user.id,
            old_email=challenge.get("metadata", {}).get("old_email"),
            new_email=str(challenge["email"]),
            commit=False,
        )
    except email_otp_service.OtpError as exc:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_EMAIL_CHANGE_FAILED,
            reason_code="otp_rejected",
            current_user=current_user,
            request=request,
            auth_provider="email",
        )
        _raise_otp(exc)
    except identity_service.IdentityConflictError as exc:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_EMAIL_CHANGE_FAILED,
            reason_code="identity_conflict",
            current_user=current_user,
            request=request,
            auth_provider="email",
        )
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except identity_service.IdentityUnavailableError as exc:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_EMAIL_CHANGE_FAILED,
            reason_code="identity_unavailable",
            current_user=current_user,
            request=request,
            auth_provider="email",
        )
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    await record_user_security_event(
        db,
        action=UserSecurityAction.IDENTITY_EMAIL_CHANGED,
        actor_type="user",
        actor_user_id=current_user.id,
        actor_label=current_user.nickname,
        target_user_id=current_user.id,
        target_label=current_user.nickname,
        client_source="web",
        auth_provider="email",
        severity="important",
        status="success",
        detail={"provider": "email"},
        request=request,
    )
    await user_auth_service.invalidate_user_sessions(db, current_user.id)
    delete_user_refresh_cookie(response)
    return {"status": "ok", "reauthentication_required": True}


@router.post("/users/me/identities/wechat/step-up/verify")
async def verify_wechat_step_up(
    data: WechatLogin,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        subject = await user_service.resolve_wechat_subject(data.code)
    except ValueError as exc:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_WECHAT_VERIFICATION_FAILED,
            reason_code="wechat_verification_failed",
            current_user=current_user,
            request=request,
            auth_provider="wechat",
        )
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    identity, owner = await identity_service.find_identity_user(
        db,
        provider="wechat",
        namespace=identity_service.wechat_namespace(),
        subject=subject,
    )
    if owner is None or owner.id != current_user.id:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_WECHAT_VERIFICATION_FAILED,
            reason_code="identity_changed",
            current_user=current_user,
            request=request,
            auth_provider="wechat",
        )
        raise HTTPException(status_code=401, detail="微信验证未通过")
    return {
        "step_up_token": await user_auth_service.issue_step_up_token(
            current_user.id, identity.id
        )
    }


@router.delete("/users/me/identities/{identity_id}")
async def unlink_identity(
    identity_id: int,
    data: IdentityUnlinkRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    identities = await identity_service.list_user_identities(db, current_user.id)
    selected = next((item for item in identities if item.id == identity_id), None)
    if (
        selected
        and selected.provider in {"wechat", "wechat_web"}
        and not data.accept_wechat_detach
    ):
        raise HTTPException(
            422, "请先确认解除微信登录的影响：学习记录留在当前账号，不会拆回原账号"
        )
    try:
        retained_identity_id = await user_auth_service.consume_step_up_token(
            data.step_up_token, current_user.id
        )
    except HTTPException as exc:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_UNBIND_FAILED,
            reason_code=(
                "step_up_unavailable" if exc.status_code == 503 else "step_up_rejected"
            ),
            current_user=current_user,
            request=request,
        )
        raise
    try:
        await identity_service.unbind_identity(
            db,
            user_id=current_user.id,
            identity_id=identity_id,
            retained_identity_id=retained_identity_id,
            commit=False,
        )
    except identity_service.IdentityConflictError as exc:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_UNBIND_FAILED,
            reason_code="identity_conflict",
            current_user=current_user,
            request=request,
        )
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except identity_service.IdentityUnavailableError as exc:
        await _record_identity_failure(
            db=db,
            action=UserSecurityAction.IDENTITY_UNBIND_FAILED,
            reason_code="identity_unavailable",
            current_user=current_user,
            request=request,
        )
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    await record_user_security_event(
        db,
        action=UserSecurityAction.IDENTITY_UNBOUND,
        actor_type="user",
        actor_user_id=current_user.id,
        actor_label=current_user.nickname,
        target_user_id=current_user.id,
        target_label=current_user.nickname,
        client_source="web",
        severity="important",
        status="success",
        detail={"identity_id": identity_id},
        request=request,
        commit=False,
    )
    try:
        await user_auth_service.invalidate_user_sessions(db, current_user.id)
    except CacheUnavailableError as exc:
        await db.rollback()
        raise HTTPException(503, "账号服务暂不可用，解绑未完成，请稍后重试") from exc
    delete_user_refresh_cookie(response)
    return {"status": "ok", "reauthentication_required": True}
