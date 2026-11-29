"""Mini-owner actions. Web logins and administrator authority are separate scopes."""

from fastapi import HTTPException, Request
from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import authenticate_user_token
from app.models.admin import AdminUser, Role
from app.models.admin_mini_binding_request import AdminMiniBindingRequest
from app.models.app_user_admin_binding import AppUserAdminBinding
from app.models.user_auth import UserAuthIdentity
from app.models.user_mini_binding_request import UserMiniBindingRequest
from app.schemas.admin_wechat_binding import MiniBindingUnlink
from app.services import identity_service, user_auth_service, user_service
from app.services.admin_audit_service import write_admin_audit
from app.services.admin_wechat_authorization import digest
from app.services.mini_binding_identity_service import mini_identity

WEB_PROVIDERS = ("email", "github", "password")


def user_link_key(identities) -> str | None:
    rows = sorted(
        (item.id, item.provider, item.namespace, item.subject) for item in identities
    )
    return digest(repr(rows)) if rows else None


def admin_link_key(binding) -> str | None:
    return (
        digest(f"{binding.id}:{binding.admin_user_id}:{binding.created_at}")
        if binding
        else None
    )


async def current(db: AsyncSession, user_id: int) -> dict:
    relation = (
        await db.execute(
            select(AppUserAdminBinding, AdminUser, Role)
            .join(AdminUser, AdminUser.id == AppUserAdminBinding.admin_user_id)
            .join(Role, Role.id == AdminUser.role_id)
            .where(AppUserAdminBinding.user_id == user_id)
        )
    ).first()
    identities = list(
        await db.scalars(
            select(UserAuthIdentity).where(
                UserAuthIdentity.user_id == user_id,
                UserAuthIdentity.provider.in_(WEB_PROVIDERS),
            )
        )
    )
    return {
        "user_bound": any(item.verified_at is not None for item in identities),
        "user_link_key": user_link_key(identities),
        "bound": bool(relation),
        "admin_link_key": admin_link_key(relation[0]) if relation else None,
        "active": bool(relation and relation[1].is_active),
        "admin": {
            "name": relation[1].display_name or relation[1].username,
            "username": relation[1].username,
            "role": relation[2].display_name,
        }
        if relation
        else None,
    }


async def unlink(
    db: AsyncSession,
    user_id: int,
    data: MiniBindingUnlink,
    request: Request,
    access_token: str,
) -> None:
    # Fresh, one-use WeChat proof must belong to the authenticated mini owner.
    try:
        subject = await user_service.resolve_wechat_subject(data.code)
    except ValueError as error:
        raise HTTPException(400, "微信验证失败，请重试") from error
    try:
        relation = None
        if data.kind == "admin":
            relation = await db.scalar(
                select(AppUserAdminBinding).where(
                    AppUserAdminBinding.user_id == user_id
                )
            )
            if relation is None:
                raise HTTPException(409, "关联状态已变化，请刷新后重试")
            # Same lock order as binding: administrator -> learner -> mapping.
            # Inactive admins must still be removable by the mini owner.
            await db.scalar(
                select(AdminUser)
                .where(AdminUser.id == relation.admin_user_id)
                .with_for_update()
            )
        user = await identity_service._lock_user(db, user_id)
        # A logout/session revocation may have happened while waiting for locks.
        await authenticate_user_token(access_token, db)
        retained = await mini_identity(db, user, subject=subject)
        if data.kind == "admin":
            relation = await db.scalar(
                select(AppUserAdminBinding)
                .where(AppUserAdminBinding.user_id == user_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            if relation is None or admin_link_key(relation) != data.link_key:
                raise HTTPException(409, "关联状态已变化，请刷新后重试")
            admin_id = relation.admin_user_id
            await db.delete(relation)
            await db.execute(
                update(AdminMiniBindingRequest)
                .where(
                    AdminMiniBindingRequest.admin_user_id == admin_id,
                    AdminMiniBindingRequest.state.in_(("pending", "mini_confirmed")),
                )
                .values(state="cancelled")
            )
        else:
            identities = list(
                await db.scalars(
                    select(UserAuthIdentity).where(
                        UserAuthIdentity.user_id == user_id,
                        UserAuthIdentity.provider.in_(WEB_PROVIDERS),
                    )
                )
            )
            if not identities or user_link_key(identities) != data.link_key:
                raise HTTPException(409, "关联状态已变化，请刷新后重试")
            for identity in identities:
                await identity_service.unbind_identity(
                    db,
                    user_id=user_id,
                    identity_id=identity.id,
                    retained_identity_id=retained.id,
                    commit=False,
                )
            await db.execute(
                update(UserMiniBindingRequest)
                .where(
                    or_(
                        UserMiniBindingRequest.web_user_id == user_id,
                        UserMiniBindingRequest.user_id == user_id,
                    ),
                    UserMiniBindingRequest.state.in_(("pending", "mini_confirmed")),
                )
                .values(state="cancelled")
            )
        await write_admin_audit(
            db,
            None,
            f"mini_profile.{data.kind}_unlink",
            "app_user",
            user_id,
            severity="critical",
            detail={"actor_user_id": user_id, "retained_identity_id": retained.id},
            request=request,
        )
        if data.kind == "user":
            # No client metadata on historical sessions: revoke all, then the
            # mini renews silently using the retained verified WeChat identity.
            await user_auth_service.invalidate_user_sessions(db, user_id)
        else:
            # Admin authority is checked against the live mapping on every call.
            await db.commit()
    except Exception:
        await db.rollback()
        raise
