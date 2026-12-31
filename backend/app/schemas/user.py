from typing import Literal

from pydantic import Field, field_validator

from app.core.user_password_policy import (
    BCRYPT_MAX_PASSWORD_BYTES,
    MIN_USER_PASSWORD_LENGTH,
    validate_user_password_policy,
)
from app.schemas.base import BaseModel

RETURN_TO_MAX_LENGTH = 2048


class WechatLogin(BaseModel):
    code: str = Field(min_length=1, max_length=256)
    client: str = Field(default="miniprogram", pattern="^(web|miniprogram)$")
    accepted_terms: bool = False
    agreement_version: str | None = Field(default=None, max_length=32)
    privacy_version: str | None = Field(default=None, max_length=32)
    allow_detached_registration: bool = Field(default=False, strict=True)


class UserIdentityResponse(BaseModel):
    id: int
    provider: str
    namespace: str
    masked_subject: str
    verified: bool


class UserResponse(BaseModel):
    id: int
    nickname: str | None = None
    avatar_url: str | None = None
    profile_completed: bool = False
    email: str | None = None
    email_verified: bool = False
    identities: list[UserIdentityResponse] = Field(default_factory=list)
    is_admin: bool = False
    role: str = "user"
    role_name: str = "user"
    permissions: list[str] = Field(default_factory=list)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: int  # Unix timestamp
    refresh_token: str
    user: UserResponse


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=32, max_length=512)


class UserUpdate(BaseModel):
    nickname: str | None = Field(default=None, max_length=64)

    @field_validator("nickname")
    @classmethod
    def normalize_nickname(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = " ".join(value.strip().split())
        if not normalized:
            raise ValueError("昵称不能为空")
        return normalized


class DeletionResponse(BaseModel):
    message: str
    deleted_at: int  # Unix timestamp


class EmailOtpStartRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    captcha_ticket: str = Field(min_length=32, max_length=64)
    client: str = Field(default="web", pattern="^web$")
    accepted_terms: bool = False
    agreement_version: str | None = Field(default=None, max_length=32)
    privacy_version: str | None = Field(default=None, max_length=32)


class EmailOtpVerifyRequest(BaseModel):
    challenge_id: str = Field(min_length=32, max_length=64)
    code: str = Field(pattern=r"^\d{6}$")
    client: str = Field(default="web", pattern="^web$")


class PasswordLoginRequest(BaseModel):
    account: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)
    client: str = Field(default="web", pattern="^web$")

    @field_validator("password")
    @classmethod
    def limit_password_bytes(cls, value: str) -> str:
        if len(value.encode("utf-8")) > BCRYPT_MAX_PASSWORD_BYTES:
            raise ValueError(f"密码不能超过 {BCRYPT_MAX_PASSWORD_BYTES} 字节")
        return value


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=MIN_USER_PASSWORD_LENGTH, max_length=128)

    @field_validator("current_password")
    @classmethod
    def limit_current_password_bytes(cls, value: str) -> str:
        if len(value.encode("utf-8")) > BCRYPT_MAX_PASSWORD_BYTES:
            raise ValueError(f"密码不能超过 {BCRYPT_MAX_PASSWORD_BYTES} 字节")
        return value

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        validate_user_password_policy(value)
        return value


class PasswordResetRequest(BaseModel):
    step_up_token: str = Field(min_length=32, max_length=2048)
    new_password: str = Field(min_length=MIN_USER_PASSWORD_LENGTH, max_length=128)

    @field_validator("new_password")
    @classmethod
    def limit_new_password_bytes(cls, value: str) -> str:
        validate_user_password_policy(value)
        return value


class PasswordChangedResponse(BaseModel):
    status: str = "ok"
    reauthentication_required: bool = True


class PasswordSetResponse(PasswordChangedResponse):
    login_account: str
    login_account_type: Literal["email", "username"]
    email_verified: bool = False


class PasswordRegisterStartRequest(BaseModel):
    username: str = Field(min_length=1, max_length=128)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=MIN_USER_PASSWORD_LENGTH, max_length=128)
    captcha_ticket: str = Field(min_length=32, max_length=64)
    accepted_terms: bool = False
    agreement_version: str | None = Field(default=None, max_length=32)
    privacy_version: str | None = Field(default=None, max_length=32)

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        validate_user_password_policy(value)
        return value


class PasswordRegisterVerifyRequest(BaseModel):
    challenge_id: str = Field(min_length=32, max_length=64)
    code: str = Field(pattern=r"^\d{6}$")
    client: str = Field(default="web", pattern="^web$")


class OtpStartResponse(BaseModel):
    challenge_id: str
    expires_in: int
    resend_after: int


class WebTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: int
    user: UserResponse


class IdentityEmailStartRequest(BaseModel):
    email: str | None = Field(default=None, max_length=254)
    step_up_token: str | None = Field(default=None, min_length=32, max_length=2048)
    challenge_id: str | None = Field(default=None, min_length=32, max_length=64)


class IdentityEmailVerifyRequest(BaseModel):
    challenge_id: str = Field(min_length=32, max_length=64)
    code: str = Field(pattern=r"^\d{6}$")
    client: str = Field(default="web", pattern="^web$")


class ChangeEmailStartRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    step_up_token: str | None = Field(default=None, min_length=32, max_length=2048)
    challenge_id: str | None = Field(default=None, min_length=32, max_length=64)


class IdentityUnlinkRequest(BaseModel):
    step_up_token: str = Field(min_length=32, max_length=2048)
    accept_wechat_detach: bool = Field(default=False, strict=True)


class GithubStartResponse(BaseModel):
    authorization_url: str
    state: str


class GithubLinkStartRequest(BaseModel):
    return_to: str = Field(default="/settings", max_length=512)
    step_up_token: str = Field(min_length=32, max_length=2048)


class GithubStartRequest(BaseModel):
    accepted_terms: bool = False
    agreement_version: str | None = Field(default=None, max_length=32)
    privacy_version: str | None = Field(default=None, max_length=32)
    return_to: str = Field(default="/", max_length=RETURN_TO_MAX_LENGTH)
