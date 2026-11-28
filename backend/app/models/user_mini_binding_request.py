"""Explicit ordinary-user account unification; never conveys Admin permissions."""

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.orm_base import Base


class UserMiniBindingRequest(Base):
    __tablename__ = "user_mini_binding_requests"
    __table_args__ = (
        Index("ix_user_mini_binding_owner_state", "web_user_id", "state"),
    )

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    code_digest: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    web_user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    web_context: Mapped[dict] = mapped_column(JSON, nullable=False)
    state: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    mini_context: Mapped[dict | None] = mapped_column(JSON)
    bound_at: Mapped[datetime | None] = mapped_column(DateTime)
