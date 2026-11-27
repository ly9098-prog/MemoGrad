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


class AdminBindingProof(BaseModel):
    model_config = ConfigDict(extra="forbid")
    proof: str = Field(pattern=r"^[a-f0-9]{32}$")


class BoundLearningAccount(BaseModel):
    id: int
    nickname: str


class AdminWechatBindingStatus(BaseModel):
    enabled: bool
    account: BoundLearningAccount | None
