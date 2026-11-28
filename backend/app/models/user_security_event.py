from datetime import datetime

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.orm_base import Base


class UserSecurityEvent(Base):
    """Important ordinary-user authentication and account-security events."""

    __tablename__ = "user_security_events"
    __table_args__ = (
        CheckConstraint(
            "actor_type IN ('user','anonymous','system')",
            name="ck_user_security_events_actor_type",
        ),
        CheckConstraint(
            "status IN ('success','failed','blocked')",
            name="ck_user_security_events_status",
        ),
        CheckConstraint(
            "severity IN ('critical','important','normal','low')",
            name="ck_user_security_events_severity",
        ),
        CheckConstraint(
            "client_source IS NULL OR "
            "client_source IN ('web','miniprogram','admin','system','unknown')",
            name="ck_user_security_events_client_source",
        ),
        Index(
            "ix_user_security_events_created_action",
            "created_at",
            "action",
        ),
        Index(
            "ix_user_security_events_target_created",
            "target_user_id",
            "created_at",
        ),
        Index(
            "ix_user_security_events_actor_created",
            "actor_user_id",
            "created_at",
        ),
    )

    id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"),
        primary_key=True,
        autoincrement=True,
    )
    actor_type: Mapped[str] = mapped_column(String(16), nullable=False)
    actor_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    actor_label: Mapped[str | None] = mapped_column(String(64), nullable=True)
    target_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    target_label: Mapped[str | None] = mapped_column(String(64), nullable=True)
    action: Mapped[str] = mapped_column(String(128), nullable=False)
    severity: Mapped[str] = mapped_column(
        String(16), nullable=False, default="normal"
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="success")
    client_source: Mapped[str | None] = mapped_column(String(16), nullable=True)
    auth_provider: Mapped[str | None] = mapped_column(String(32), nullable=True)
    reason_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    request_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    ip: Mapped[str | None] = mapped_column(String(45), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(256), nullable=True)
    detail: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), index=True
    )
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
