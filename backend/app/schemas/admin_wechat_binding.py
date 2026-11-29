from typing import Literal

from pydantic import ConfigDict, Field, field_validator

from app.schemas.admin_auth import _bcrypt_bytes
from app.schemas.base import BaseModel


class AdminBindingPassword(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current_password: str = Field(min_length=1, max_length=128)

    @field_validator("current_password")
    @classmethod
    def limit_bytes(cls, value: str) -> str:
        return _bcrypt_bytes(value)


class AdminBindingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: str = Field(pattern=r"^[a-f0-9]{32}$")


class AdminBindingStart(BaseModel):
    model_config = ConfigDict(extra="forbid")
    captcha_ticket: str = Field(min_length=32, max_length=64)


class MiniBindingStatusRequest(AdminBindingRequest):
    status_token: str = Field(pattern=r"^[a-f0-9]{64}$")


class MiniBindingStatusView(BaseModel):
    request_id: str
    state: Literal["pending", "mini_confirmed", "bound", "cancelled", "expired"]
    expires_at: str


class MiniBindingLookup(BaseModel):
    supports_user_unification: bool = Field(default=False, strict=True)
    model_config = ConfigDict(extra="forbid")
    locator: str = Field(min_length=6, max_length=32, pattern=r"^[A-Za-z0-9 -]+$")


class MiniBindingDecision(MiniBindingLookup):
    consent_version: str | None = Field(default=None, max_length=32)
    code: str = Field(min_length=1, max_length=512)
    agree: bool = Field(strict=True)
    nickname_source: Literal["web", "miniprogram"] | None = None
    nickname_value: str | None = Field(default=None, min_length=1, max_length=64)


class BoundLearningAccount(BaseModel):
    id: int
    nickname: str


class AdminWechatBindingStatus(BaseModel):
    enabled: bool
    account: BoundLearningAccount | None
    request: "BindingRequestView | None" = None


class BindingRequestView(BaseModel):
    kind: Literal["admin", "user"] = "admin"
    request_id: str
    state: Literal["pending", "mini_confirmed", "bound", "cancelled", "expired"]
    expires_at: str
    account: BoundLearningAccount | None


class BindingStartView(BindingRequestView):
    code: str
    qr_code: str | None = None


class MiniAdminPreview(BaseModel):
    name: str
    username: str
    role: str


class MiniWebPreview(BaseModel):
    name: str


class MiniBindingPreview(BindingRequestView):
    consent: str | None = None
    web_user: MiniWebPreview | None = None
    migration_records: int | None = None
    admin: MiniAdminPreview | None = None
    status_token: str | None = None


class MiniBindingCurrent(BaseModel):
    user_binding_enabled: bool = False
    user_bound: bool = False
    enabled: bool
    bound: bool
    active: bool
    admin: MiniAdminPreview | None
    user_link_key: str | None = None
    admin_link_key: str | None = None


class MiniBindingUnlink(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["user", "admin"]
    code: str = Field(min_length=1, max_length=512)
    link_key: str = Field(pattern=r"^[a-f0-9]{64}$")


class MiniBindingDecisionView(BindingRequestView):
    status_token: str | None = None
