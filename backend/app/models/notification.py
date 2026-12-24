from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.orm_base import Base


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint(
            "audience IN ('all', 'selected')", name="ck_notifications_audience"
        ),
        CheckConstraint(
            "length(title) BETWEEN 1 AND 80", name="ck_notifications_title_length"
        ),
        CheckConstraint(
            "length(body) BETWEEN 1 AND 5000", name="ck_notifications_body_length"
        ),
        CheckConstraint(
            "recipient_count >= 0", name="ck_notifications_recipient_count"
        ),
        UniqueConstraint(
            "created_by", "request_id", name="uq_notifications_admin_request"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String(80), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    audience: Mapped[str] = mapped_column(String(16), nullable=False)
    sent_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True)
    recipient_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    created_by: Mapped[int] = mapped_column(
        ForeignKey("admin_users.id"), nullable=False
    )
    request_id: Mapped[str] = mapped_column(String(36), nullable=False)
    send_email: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    email_recipient_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )


class NotificationRecipient(Base):
    __tablename__ = "notification_recipients"
    __table_args__ = (Index("ix_notification_recipients_user_id", "user_id"),)

    notification_id: Mapped[int] = mapped_column(
        ForeignKey("notifications.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )


class NotificationReadReceipt(Base):
    __tablename__ = "notification_read_receipts"
    __table_args__ = (Index("ix_notification_read_receipts_user_id", "user_id"),)

    notification_id: Mapped[int] = mapped_column(
        ForeignKey("notifications.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    read_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class NotificationEmailDelivery(Base):
    __tablename__ = "notification_email_deliveries"
    __table_args__ = (
        UniqueConstraint(
            "notification_id", "user_id", name="uq_notification_email_recipient"
        ),
        CheckConstraint(
            "status IN ('pending', 'sending', 'sent', 'failed', 'skipped', 'uncertain')",
            name="ck_notification_email_status",
        ),
        Index("ix_notification_email_due", "status", "next_attempt_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    notification_id: Mapped[int] = mapped_column(
        ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    email: Mapped[str] = mapped_column(String(256), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_error: Mapped[str | None] = mapped_column(String(160), nullable=True)
