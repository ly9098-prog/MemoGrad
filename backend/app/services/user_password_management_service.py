"""Password lifecycle for an existing owner; no new learning account is created."""

from dataclasses import dataclass
from typing import Literal

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.email_address import normalize_email
from app.core.security import set_user_nbf
from app.core.time_utils import utcnow
from app.models.refresh_token import RefreshToken
from app.models.user_auth import UserAuthIdentity
from app.models.user_password import UserPasswordCredential
from app.services import identity_service
from app.services import user_password_service as credentials
from app.services.identity_tombstone_service import is_tombstoned

_GENERATED_USERNAME_ATTEMPTS = 8


@dataclass(frozen=True)
class PasswordSetResult:
    login_account: str
    login_account_type: Literal["email", "username"]
    email_verified: bool


class _PasswordSubjectCollisionError(Exception):
    pass


async def set_password(
    db: AsyncSession, user_id: int, username: str | None, new_password: str
) -> PasswordSetResult:
    requested_username = credentials.normalize_optional_username(username)
    hashed = await credentials.hash_user_password_async(new_password)
    await identity_service._lock_user(db, user_id)
    identities = await identity_service.list_user_identities(db, user_id)
    if any(i.provider == "password" for i in identities):
        raise HTTPException(409, "当前账号已设置密码，请使用修改密码")
    if not any(i.verified_at is not None for i in identities):
        raise HTTPException(409, "请先绑定一种可用登录方式")
    if requested_username is not None:
        identity = await _create_manual_password_identity(
            db, user_id, requested_username[1], hashed
        )
    else:
        identity = await _create_generated_password_identity(db, user_id, hashed)
    await _commit_credential_change(db, user_id)
    return _login_identifier(identities, identity.subject)


async def _create_manual_password_identity(
    db: AsyncSession, user_id: int, subject: str, hashed: str
) -> UserAuthIdentity:
    existing, _ = await identity_service.find_identity_user(
        db, provider="password", namespace="user", subject=subject
    )
    if existing is not None:
        raise HTTPException(409, "该登录账号不可用，请更换后重试")
    try:
        return await _insert_password_identity(db, user_id, subject, hashed)
    except _PasswordSubjectCollisionError as error:
        await db.rollback()
        raise HTTPException(409, "该登录账号不可用，请更换后重试") from error


async def _create_generated_password_identity(
    db: AsyncSession, user_id: int, hashed: str
) -> UserAuthIdentity:
    for _ in range(_GENERATED_USERNAME_ATTEMPTS):
        candidate = credentials.generate_username_candidate()
        _, subject = credentials.normalize_username(candidate)
        if not await _generated_subject_available(db, user_id, subject):
            continue
        try:
            return await _insert_password_identity(db, user_id, subject, hashed)
        except _PasswordSubjectCollisionError:
            if await _user_has_password_identity(db, user_id):
                raise HTTPException(409, "当前账号已设置密码，请使用修改密码")
    raise HTTPException(409, "登录账号生成失败，请重试")


async def _generated_subject_available(
    db: AsyncSession, user_id: int, subject: str
) -> bool:
    existing = await identity_service.find_identity(
        db, provider="password", namespace="user", subject=subject
    )
    if existing is not None:
        if existing.user_id == user_id:
            raise HTTPException(409, "当前账号已设置密码，请使用修改密码")
        return False
    return not await is_tombstoned(db, "password", "user", subject)


async def _user_has_password_identity(db: AsyncSession, user_id: int) -> bool:
    return (
        await db.scalar(
            select(UserAuthIdentity.id).where(
                UserAuthIdentity.user_id == user_id,
                UserAuthIdentity.provider == "password",
                UserAuthIdentity.namespace == "user",
            )
        )
        is not None
    )


async def _insert_password_identity(
    db: AsyncSession, user_id: int, subject: str, hashed: str
) -> UserAuthIdentity:
    identity = UserAuthIdentity(
        user_id=user_id,
        provider="password",
        namespace="user",
        subject=subject,
        verified_at=utcnow(),
    )
    try:
        async with db.begin_nested():
            db.add(identity)
            await db.flush()
            db.add(
                UserPasswordCredential(
                    identity_id=identity.id,
                    password_hash=hashed,
                    password_changed_at=utcnow(),
                )
            )
            await db.flush()
    except IntegrityError as error:
        raise _PasswordSubjectCollisionError from error
    return identity


def _login_identifier(
    identities: list[UserAuthIdentity], username_subject: str
) -> PasswordSetResult:
    verified_email = next(
        (
            identity
            for identity in identities
            if identity.provider == "email"
            and identity.namespace == "user"
            and identity.verified_at is not None
        ),
        None,
    )
    if verified_email is not None:
        try:
            account = normalize_email(verified_email.subject)
        except ValueError:
            account = ""
        if account:
            return PasswordSetResult(
                login_account=account,
                login_account_type="email",
                email_verified=True,
            )
    return PasswordSetResult(
        login_account=username_subject,
        login_account_type="username",
        email_verified=False,
    )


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
