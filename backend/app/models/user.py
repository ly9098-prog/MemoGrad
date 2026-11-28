from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.orm_base import Base
from app.core.user_nickname import generate_default_nickname


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "registration_source IS NULL OR registration_source IN ('web', 'miniprogram')",
            name="ck_users_registration_source",
        ),
        CheckConstraint(
            "last_active_client IS NULL OR last_active_client IN ('web', 'miniprogram')",
            name="ck_users_last_active_client",
        ),
        CheckConstraint(
            "(last_active_client IS NULL AND last_active_at IS NULL) "
            "OR (last_active_client IS NOT NULL AND last_active_at IS NOT NULL)",
            name="ck_users_last_active_pair",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # Legacy column retained while consumers move to user_auth_identities. New
    # users created from GitHub or email do not receive a synthetic openid.
    openid: Mapped[str | None] = mapped_column(
        String(64), unique=True, nullable=True, index=True
    )
    nickname: Mapped[str | None] = mapped_column(
        String(64), nullable=True, default=generate_default_nickname
    )
    avatar_url: Mapped[str | None] = mapped_column(String(256), nullable=True)
    is_banned: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    banned_reason: Mapped[str | None] = mapped_column(String(256), nullable=True)
    banned_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    banned_by: Mapped[int | None] = mapped_column(
        ForeignKey("admin_users.id"), nullable=True
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    lifecycle_status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="active",
        server_default="active",
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    registration_source: Mapped[str | None] = mapped_column(String(16), nullable=True)
    last_active_client: Mapped[str | None] = mapped_column(String(16), nullable=True)
    last_active_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, server_default=func.now(), onupdate=func.now()
    )
