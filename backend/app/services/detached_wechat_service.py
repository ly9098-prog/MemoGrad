"""Unlink registration guard, separate from permanent cancellation tombstones."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user_auth import (
    UserAuthIdentity,
    UserDetachedWechatIdentity,
    UserWechatUnionBinding,
)
from app.services.identity_tombstone_service import identity_subject_digest


class DetachedWechatRegistrationRequiredError(ValueError):
    pass


async def remember(
    db: AsyncSession, user_id: int, provider: str, namespace: str, subject: str
) -> None:
    digest = identity_subject_digest("detached:" + provider, namespace, subject)
    row = await db.scalar(
        select(UserDetachedWechatIdentity).where(
            UserDetachedWechatIdentity.provider == provider,
            UserDetachedWechatIdentity.namespace == namespace,
            UserDetachedWechatIdentity.subject_digest == digest,
            UserDetachedWechatIdentity.user_id == user_id,
        )
    )
    if row is None:
        db.add(
            UserDetachedWechatIdentity(
                user_id=user_id,
                provider=provider,
                namespace=namespace,
                subject_digest=digest,
            )
        )


async def require_registration_confirmation(
    db: AsyncSession, provider: str, namespace: str, subject: str
) -> None:
    # A later, explicitly registered account remains normally usable. Never
    # redirect a detached identity to its previous owner or expose that owner.
    if await db.scalar(
        select(UserAuthIdentity.id).where(
            UserAuthIdentity.provider == provider,
            UserAuthIdentity.namespace == namespace,
            UserAuthIdentity.subject == subject,
        )
    ):
        return
    if provider == "wechat_union" and await db.scalar(
        select(UserWechatUnionBinding.id).where(
            UserWechatUnionBinding.namespace == namespace,
            UserWechatUnionBinding.unionid == subject,
        )
    ):
        return
    digest = identity_subject_digest("detached:" + provider, namespace, subject)
    if await db.scalar(
        select(UserDetachedWechatIdentity.id).where(
            UserDetachedWechatIdentity.provider == provider,
            UserDetachedWechatIdentity.namespace == namespace,
            UserDetachedWechatIdentity.subject_digest == digest,
        )
    ):
        raise DetachedWechatRegistrationRequiredError(
            "此微信登录方式已解除，原学习记录保留在原账号。请使用 Web 登录方式访问原记录，或明确确认创建新的空账号"
        )
