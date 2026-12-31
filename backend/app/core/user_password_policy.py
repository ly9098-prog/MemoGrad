"""Shared password policy for ordinary user accounts."""

MIN_USER_PASSWORD_LENGTH = 8
BCRYPT_MAX_PASSWORD_BYTES = 72


def validate_user_password_policy(password: str) -> None:
    if len(password) < MIN_USER_PASSWORD_LENGTH:
        raise ValueError(f"密码至少需要 {MIN_USER_PASSWORD_LENGTH} 个字符")
    if len(password.encode("utf-8")) > BCRYPT_MAX_PASSWORD_BYTES:
        raise ValueError(f"密码不能超过 {BCRYPT_MAX_PASSWORD_BYTES} 字节")
