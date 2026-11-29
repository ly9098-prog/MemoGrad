"""Password lifecycle for an existing owner; no new learning account is created."""

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import set_user_nbf
from app.core.time_utils import utcnow
from app.models.refresh_token import RefreshToken
from app.models.user_auth import UserAuthIdentity
from app.models.user_password import UserPasswordCredential
from app.services import identity_service
from app.services import user_password_service as credentials


async def set_password(
    db: AsyncSession, user_id: int, username: str, new_password: str
) -> None:
    _, subject = credentials.normalize_username(username)
    hashed = await credentials.hash_user_password_async(new_password)
    await identity_service._lock_user(db, user_id)
    identities = await identity_service.list_user_identities(db, user_id)
    if any(i.provider == "password" for i in identities):
        raise HTTPException(409, "当前账号已设置密码，请使用修改密码")
    if not any(i.verified_at is not None for i in identities):
        raise HTTPException(409, "请先绑定一种可用登录方式")
    existing, _ = await identity_service.find_identity_user(
        db, provider="password", namespace="user", subject=subject
    )
    if existing is not None:
        raise HTTPException(409, "该登录账号不可用，请更换后重试")
    identity = UserAuthIdentity(
        user_id=user_id,
        provider="password",
        namespace="user",
        subject=subject,
        verified_at=utcnow(),
    )
    db.add(identity)
    try:
        await db.flush()
        db.add(
            UserPasswordCredential(
                identity_id=identity.id,
                password_hash=hashed,
                password_changed_at=utcnow(),
            )
        )
        await db.flush()
        await _commit_credential_change(db, user_id)
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(409, "该登录账号不可用，请更换后重试") from error


async def delete_password(db: AsyncSession, user_id: int) -> None:
    await identity_service._lock_user(db, user_id)
    identities = await identity_service.list_user_identities(db, user_id)
    identity = next((i for i in identities if i.provider == "password"), None)
    if identity is None:
        raise HTTPException(409, "当前账号未设置登录密码")
    if not any(i.id != identity.id and i.verified_at is not None for i in identities):
        raise HTTPException(409, "至少需要保留一种登录方式")
    credential = await db.scalar(
        select(UserPasswordCredential).where(
            UserPasswordCredential.identity_id == identity.id
        )
    )
    # Explicit deletion also works in SQLite environments without FK cascades.
    if credential is not None:
        await db.delete(credential)
        # Flush before the parent: PostgreSQL otherwise cascades the child
        # first and ORM deletion reports a misleading zero-row warning.
        await db.flush()
    await db.delete(identity)
    await db.flush()
    await _commit_credential_change(db, user_id)


async def _commit_credential_change(db: AsyncSession, user_id: int) -> None:
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )
    await set_user_nbf(user_id)
    await db.commit()
