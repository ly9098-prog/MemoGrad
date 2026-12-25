from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import ConfigDict, Field, field_validator, model_validator

from app.core.time_utils import normalize_to_naive_utc
from app.schemas.base import BaseModel
from app.schemas.notification_content import (
    MAX_BODY_LENGTH,
    NotificationBlock,
    content_to_plain_text,
    normalize_content_payload,
)

NotificationStatus = Literal["scheduled", "sent", "revoked"]
NotificationChannel = Literal["station", "email", "both"]


class Notification(BaseModel):
    id: int
    title: str
    body: str
    content: list[NotificationBlock] | None = None
    audience: Literal["all", "selected"]
    sent_at: datetime
    is_read: bool
    read_at: datetime | None


class NotificationRecipientOption(BaseModel):
    id: int
    nickname: str | None
    identifier: str


class NotificationEmailRecipient(BaseModel):
    user_id: int
    nickname: str | None = None
    email: str
    current_identifier: str | None = None
    status: str
    attempts: int = 0
    sent_at: datetime | None = None
    last_error: str | None = None


class AdminNotification(BaseModel):
    id: int
    title: str
    body: str
    content: list[NotificationBlock] | None = None
    audience: Literal["all", "selected"]
    status: NotificationStatus = "sent"
    sent_at: datetime
    scheduled_at: datetime | None = None
    updated_at: datetime | None = None
    revoked_at: datetime | None = None
    recipient_count: int
    created_by: int
    channel: NotificationChannel = "station"
    email_recipient_count: int = 0
    email_delivery: dict[str, int] = Field(default_factory=dict)
    recipients: list[NotificationRecipientOption] | None = None
    email_recipients: list[NotificationEmailRecipient] | None = None


class NotificationPreviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    body: str = ""
    content: list[NotificationBlock] | None = None
    audience: Literal["all", "selected"]
    recipient_ids: list[int] = Field(default_factory=list)
    channel: NotificationChannel = "station"
    scheduled_at: datetime | None = None

    @field_validator("title", mode="before")
    @classmethod
    def clean_title(cls, value):
        return _clean_text(value, 80, "标题")

    @model_validator(mode="after")
    def validate_recipients(self):
        if any(recipient_id <= 0 for recipient_id in self.recipient_ids):
            raise ValueError("收件人 ID 必须为正整数")
        if self.audience == "selected" and not self.recipient_ids:
            raise ValueError("定向通知至少选择一个收件人")
        if self.audience == "all" and self.recipient_ids:
            raise ValueError("广播通知不能指定收件人")
        if self.scheduled_at is not None:
            self.scheduled_at = normalize_to_naive_utc(self.scheduled_at)
        if self.content is not None:
            try:
                blocks = normalize_content_payload(self.content)
            except ValueError as error:
                raise ValueError(str(error)) from error
            if not blocks:
                raise ValueError("通知正文不能为空")
            self.content = blocks
            self.body = content_to_plain_text(blocks)
        else:
            self.body = _clean_text(self.body, MAX_BODY_LENGTH, "正文")
        return self


class NotificationCreateRequest(NotificationPreviewRequest):
    request_id: UUID


class NotificationUpdateRequest(NotificationPreviewRequest):
    scheduled_at: datetime


class NotificationPreviewResponse(BaseModel):
    recipient_count: int
    email_recipient_count: int = 0


class NotificationImageUploadResponse(BaseModel):
    url: str


class NotificationDeleteResponse(BaseModel):
    id: int
    deleted: bool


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
