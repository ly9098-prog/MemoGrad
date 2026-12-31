import asyncio
import re
import secrets
import unicodedata

from pwdlib import PasswordHash
from pwdlib.exceptions import UnknownHashError
from pwdlib.hashers.bcrypt import BcryptHasher
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.email_address import normalize_email
from app.core.time_utils import utcnow
from app.core.user_password_policy import (
    BCRYPT_MAX_PASSWORD_BYTES,
    validate_user_password_policy,
)
from app.models.user import User
from app.models.user_auth import UserAuthIdentity, UserConsentAcceptance
from app.models.user_password import UserPasswordCredential
from app.services import identity_service

password_context = PasswordHash((BcryptHasher(),))
_USERNAME_PATTERN = re.compile(r"^[\w.-]+$", re.UNICODE)
GENERATED_USERNAME_PREFIX = "mg-"
GENERATED_USERNAME_SUFFIX_LENGTH = 12
_GENERATED_USERNAME_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"


class PasswordAuthError(ValueError):
    pass


class PasswordRegistrationConflictError(PasswordAuthError):
    pass


def normalize_username(value: str) -> tuple[str, str]:
    """Return display and case-insensitive account forms for a username."""
    display = unicodedata.normalize("NFKC", str(value or "")).strip()
    if not 3 <= len(display) <= 32:
        raise ValueError("账号长度需为 3 至 32 个字符")
    if (
        not _USERNAME_PATTERN.fullmatch(display)
        or display[0] in "._-"
        or display[-1] in "._-"
    ):
        raise ValueError(
            "账号仅支持中英文、数字、点、下划线和短横线，且不能以符号开头或结尾"
        )
    return display, display.casefold()


def normalize_optional_username(value: str | None) -> tuple[str, str] | None:
    """Treat an omitted or blank username as a request for server generation."""
    if value is None:
        return None
    display = unicodedata.normalize("NFKC", str(value)).strip()
    if not display:
        return None
    return normalize_username(display)


def generate_username_candidate() -> str:
    suffix = "".join(
        secrets.choice(_GENERATED_USERNAME_ALPHABET)
        for _ in range(GENERATED_USERNAME_SUFFIX_LENGTH)
    )
    return f"{GENERATED_USERNAME_PREFIX}{suffix}"


def normalize_login_account(account: str) -> tuple[str, str]:
    candidate = str(account or "").strip()
    if "@" in candidate:
        return "email", normalize_email(candidate)
    return "password", normalize_username(candidate)[1]


def validate_user_password(password: str) -> None:
    validate_user_password_policy(password)


def hash_user_password(password: str) -> str:
    validate_user_password(password)
    return password_context.hash(password)


async def hash_user_password_async(password: str) -> str:
    return await asyncio.to_thread(hash_user_password, password)


def verify_user_password(password: str, password_hash: str) -> bool:
    if len(password.encode("utf-8")) > BCRYPT_MAX_PASSWORD_BYTES:
        return False
    try:
        return password_context.verify(password, password_hash)
    except (UnknownHashError, ValueError):
        return False


async def verify_user_password_async(password: str, password_hash: str) -> bool:
    return await asyncio.to_thread(verify_user_password, password, password_hash)


async def simulate_password_verify(password: str) -> None:
    """Spend comparable work for unknown accounts to reduce enumeration timing."""
    del password
    await asyncio.to_thread(password_context.hash, "MemoGrad Dummy Password 9x")


async def assert_registration_available(
    db: AsyncSession,
    *,
    username: str,
    email: str,
) -> None:
    try:
        password_identity, _ = await identity_service.find_identity_user(
            db,
            provider="password",
            namespace="user",
            subject=username,
        )
        email_identity, _ = await identity_service.find_identity_user(
            db,
            provider="email",
            namespace="user",
            subject=email,
        )
    except identity_service.IdentityUnavailableError as exc:
        raise PasswordRegistrationConflictError(str(exc)) from exc
    if password_identity is not None or email_identity is not None:
        raise PasswordRegistrationConflictError("注册信息不可用，请检查后重试")


async def find_password_credential(
    db: AsyncSession,
    *,
    provider: str,
    subject: str,
) -> tuple[UserAuthIdentity, User, UserPasswordCredential] | None:
    try:
        account_identity, user = await identity_service.find_identity_user(
            db,
            provider=provider,
            namespace="user",
            subject=subject,
        )
    except identity_service.IdentityUnavailableError as exc:
        raise PasswordAuthError(str(exc)) from exc
    if account_identity is None or user is None:
        return None
    if provider == "email" and account_identity.verified_at is None:
        return None
    row = (
        await db.execute(
            select(UserAuthIdentity, UserPasswordCredential)
            .join(
                UserPasswordCredential,
                UserPasswordCredential.identity_id == UserAuthIdentity.id,
            )
            .where(
                UserAuthIdentity.user_id == user.id,
                UserAuthIdentity.provider == "password",
                UserAuthIdentity.namespace == "user",
            )
        )
    ).one_or_none()
    if row is None:
        return None
    return row[0], user, row[1]


async def authenticate_password_account(
    db: AsyncSession,
    *,
    account: str,
    password: str,
) -> User:
    provider, subject = normalize_login_account(account)

    record = await find_password_credential(
        db,
        provider=provider,
        subject=subject,
    )
    return await authenticate_password_record(
        db,
        record=record,
        password=password,
    )


async def authenticate_password_record(
    db: AsyncSession,
    *,
    record: tuple[UserAuthIdentity, User, UserPasswordCredential] | None,
    password: str,
) -> User:
    if record is None:
        await simulate_password_verify(password)
        raise PasswordAuthError("账号或密码错误")

    identity, user, credential = record
    password_ok = await verify_user_password_async(password, credential.password_hash)
    if not password_ok:
        raise PasswordAuthError("账号或密码错误")
    try:
        await identity_service.validate_identity_user(user)
    except identity_service.IdentityUnavailableError as exc:
        raise PasswordAuthError(str(exc)) from exc
    identity.last_authenticated_at = utcnow()
    await db.commit()
    return user


async def _get_user_credential(
    db: AsyncSession, user_id: int
) -> UserPasswordCredential | None:
    row = (
        await db.execute(
            select(UserPasswordCredential)
            .join(
                UserAuthIdentity,
                UserAuthIdentity.id == UserPasswordCredential.identity_id,
            )
            .where(
                UserAuthIdentity.user_id == user_id,
                UserAuthIdentity.provider == "password",
                UserAuthIdentity.namespace == "user",
            )
        )
    ).scalar_one_or_none()
    return row


async def change_user_password(
    db: AsyncSession,
    *,
    user_id: int,
    current_password: str,
    new_password: str,
    commit: bool = True,
) -> None:
    """Rotate the credential after re-checking the current password."""
    await identity_service._lock_user(db, user_id)
    credential = await _get_user_credential(db, user_id)
    if credential is None:
        raise PasswordAuthError("当前账号未设置登录密码")
    if not await verify_user_password_async(current_password, credential.password_hash):
        raise PasswordAuthError("当前密码错误")
    credential.password_hash = await hash_user_password_async(new_password)
    credential.password_changed_at = utcnow()
    if commit:
        await db.commit()
    else:
        await db.flush()


async def reset_user_password(
    db: AsyncSession,
    *,
    user_id: int,
    new_password: str,
    commit: bool = True,
) -> None:
    """Replace the credential after an out-of-band step-up proof.

    Callers must consume a step-up token first; this function only enforces
    that a credential exists and stores the new hash.
    """
    await identity_service._lock_user(db, user_id)
    credential = await _get_user_credential(db, user_id)
    if credential is None:
        raise PasswordAuthError("当前账号未设置登录密码")
    credential.password_hash = await hash_user_password_async(new_password)
    credential.password_changed_at = utcnow()
    if commit:
        await db.commit()
    else:
        await db.flush()


async def list_password_login_aliases(
    db: AsyncSession,
    *,
    user_id: int,
) -> list[tuple[str, str]]:
    rows = await db.execute(
        select(UserAuthIdentity.provider, UserAuthIdentity.subject).where(
            UserAuthIdentity.user_id == user_id,
            UserAuthIdentity.namespace == "user",
            UserAuthIdentity.provider.in_(("password", "email")),
        )
    )
    return [(str(provider), str(subject)) for provider, subject in rows]


async def create_password_account(
    db: AsyncSession,
    *,
    username: str,
    email: str,
    password_hash: str,
    consent_versions: dict[str, str],
    registration_source: str | None = None,
) -> tuple[User, UserAuthIdentity]:
    user = User(
        lifecycle_status="active",
        registration_source=registration_source,
    )
    db.add(user)
    try:
        await db.flush()
        password_identity = UserAuthIdentity(
            user_id=user.id,
            provider="password",
            namespace="user",
            subject=username,
            verified_at=utcnow(),
            last_authenticated_at=utcnow(),
        )
        email_identity = UserAuthIdentity(
            user_id=user.id,
            provider="email",
            namespace="user",
            subject=email,
            verified_at=utcnow(),
            last_authenticated_at=utcnow(),
        )
        db.add_all([password_identity, email_identity])
        await db.flush()
        db.add(
            UserPasswordCredential(
                identity_id=password_identity.id,
                password_hash=password_hash,
                password_changed_at=utcnow(),
            )
        )
        for document_type, document_version in consent_versions.items():
            db.add(
                UserConsentAcceptance(
                    user_id=user.id,
                    document_type=document_type,
                    document_version=document_version,
                    accepted_at=utcnow(),
                )
            )
        await db.commit()
        await db.refresh(user)
        return user, password_identity
    except IntegrityError as exc:
        await db.rollback()
        raise PasswordRegistrationConflictError(
            "账号或邮箱已被使用，请更换后重试"
        ) from exc
