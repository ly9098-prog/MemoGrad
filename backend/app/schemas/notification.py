from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import Field, field_validator, model_validator

from app.schemas.base import BaseModel


class Notification(BaseModel):
    id: int
    title: str
    body: str
    audience: Literal["all", "selected"]
    sent_at: datetime
    is_read: bool
    read_at: datetime | None


class AdminNotification(BaseModel):
    id: int
    title: str
    body: str
    audience: Literal["all", "selected"]
    sent_at: datetime
    recipient_count: int
    created_by: int
    send_email: bool = False
    email_recipient_count: int = 0
    email_delivery: dict[str, int] = Field(default_factory=dict)


class NotificationRecipientOption(BaseModel):
    id: int
    nickname: str | None
    identifier: str


class NotificationPreviewRequest(BaseModel):
    title: str
    body: str
    audience: Literal["all", "selected"]
    recipient_ids: list[int] = Field(default_factory=list)
    send_email: bool = False

    @field_validator("title", mode="before")
    @classmethod
    def clean_title(cls, value):
        return _clean_text(value, 80, "标题")

    @field_validator("body", mode="before")
    @classmethod
    def clean_body(cls, value):
        return _clean_text(value, 5000, "正文")

    @model_validator(mode="after")
    def validate_recipients(self):
        if any(recipient_id <= 0 for recipient_id in self.recipient_ids):
            raise ValueError("收件人 ID 必须为正整数")
        if self.audience == "selected" and not self.recipient_ids:
            raise ValueError("定向通知至少选择一个收件人")
        if self.audience == "all" and self.recipient_ids:
            raise ValueError("广播通知不能指定收件人")
        return self


class NotificationCreateRequest(NotificationPreviewRequest):
    request_id: UUID


class NotificationPreviewResponse(BaseModel):
    recipient_count: int
    email_recipient_count: int = 0


class NotificationEmailCapability(BaseModel):
    enabled: bool
    reason: str


class NotificationReadAllResponse(BaseModel):
    updated_count: int


class NotificationUnreadCountResponse(BaseModel):
    unread_count: int


def _clean_text(value, limit: int, label: str) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{label}必须是文本")
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{label}不能为空")
    if len(cleaned) > limit:
        raise ValueError(f"{label}不能超过{limit}个字符")
    return cleaned
