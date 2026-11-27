"""Website OAuth operations share the ordinary-user ownership rules."""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import read_user_nbf
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.services import identity_service, user_auth_service, wechat_union_service


class WechatIdentityError(ValueError):
    """Public, fixed redirect code; no provider payloads."""


async def _verify_existing_wechat(
    db: AsyncSession, user: User, profile: dict[str, str]
) -> tuple[User, UserAuthIdentity]:
    binding = await wechat_union_service._union_owner(db, profile["unionid"])
    if binding is None or binding.user_id != user.id:
        raise WechatIdentityError("wechat_verification_failed")
    identities = await identity_service.list_user_identities(db, user.id)
    identity = next(
        (
            item
            for item in identities
            if (
                item.provider in wechat_union_service.WECHAT_PROVIDERS
                and item.verified_at is not None
            )
        ),
        None,
    )
    if identity is None:
        raise WechatIdentityError("wechat_verification_failed")
    return user, identity


async def resolve_web_wechat(
    db: AsyncSession, context: dict[str, Any], profile: dict[str, str]
) -> tuple[User, UserAuthIdentity]:
    mode = context.get("mode")
    if mode not in {"login", "link", "step_up"}:
        raise WechatIdentityError("wechat_failed")
    try:
        target = None
        if mode in {"link", "step_up"}:
            target = await identity_service._lock_user(db, int(context["user_id"]))
            if await read_user_nbf(target.id) != context.get("nbf"):
                raise WechatIdentityError("account_unavailable")
            if mode == "link" and context.get("step_up_verified") is not True:
                raise WechatIdentityError("wechat_verification_failed")
            if mode == "step_up":
                return await _verify_existing_wechat(db, target, profile)
        user, identity = await wechat_union_service.resolve_verified_wechat(
            db,
            provider="wechat_web",
            app_id=settings.WECHAT_WEB_APP_ID,
            openid=profile["openid"],
            unionid=profile["unionid"],
            target=target,
            expected_nbf=context.get("nbf"),
        )
        if mode in {"link", "step_up"}:
            if await read_user_nbf(user.id) != context.get("nbf"):
                raise WechatIdentityError("account_unavailable")
        if mode == "link":
            await user_auth_service.invalidate_user_sessions(db, user.id)
        consent = context.get("consent")
        if mode == "login" and isinstance(consent, dict) and consent:
            await user_auth_service.record_consents(db, user.id, consent)
        return user, identity
    except identity_service.IdentityConflictError as exc:
        raise WechatIdentityError("wechat_identity_conflict") from exc
    except identity_service.IdentityUnavailableError as exc:
        code = (
            "wechat_not_linked" if "请先在小程序" in str(exc) else "account_unavailable"
        )
        raise WechatIdentityError(code) from exc
