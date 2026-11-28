from datetime import datetime
from typing import Any, Literal

from pydantic import ConfigDict

from app.schemas.base import BaseModel


class UserSecurityEventListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    actor_type: Literal["user", "anonymous", "system"]
    actor_user_id: int | None = None
    actor_label: str | None = None
    target_user_id: int | None = None
    target_label: str | None = None
    action: str
    severity: Literal["critical", "important", "normal", "low"]
    status: Literal["success", "failed", "blocked"]
    client_source: str | None = None
    auth_provider: str | None = None
    reason_code: str | None = None
    request_id: str | None = None
    ip: str | None = None
    occurred_at: datetime
    created_at: datetime
    error_message: str | None = None
    detail_summary: str | None = None


class UserSecurityEventDetail(UserSecurityEventListItem):
    user_agent: str | None = None
    detail: dict[str, Any] | None = None
