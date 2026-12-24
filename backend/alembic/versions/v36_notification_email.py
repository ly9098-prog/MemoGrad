"""Persist optional notification mail and delivery outcomes."""

import sqlalchemy as sa

from alembic import op

revision = "v36_notification_email"
down_revision = "v35_station_notifications"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "notifications",
        sa.Column(
            "send_email", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )
    op.add_column(
        "notifications",
        sa.Column(
            "email_recipient_count", sa.Integer(), nullable=False, server_default="0"
        ),
    )
    op.create_table(
        "notification_email_deliveries",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "notification_id",
            sa.Integer(),
            sa.ForeignKey("notifications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("email", sa.String(256), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("next_attempt_at", sa.DateTime(), nullable=False),
        sa.Column("started_at", sa.DateTime(), nullable=True),
        sa.Column("sent_at", sa.DateTime(), nullable=True),
        sa.Column("last_error", sa.String(160), nullable=True),
        sa.UniqueConstraint(
            "notification_id", "user_id", name="uq_notification_email_recipient"
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'sending', 'sent', 'failed', 'skipped', 'uncertain')",
            name="ck_notification_email_status",
        ),
    )
    op.create_index(
        "ix_notification_email_due",
        "notification_email_deliveries",
        ["status", "next_attempt_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_notification_email_due", "notification_email_deliveries")
    op.drop_table("notification_email_deliveries")
    op.drop_column("notifications", "email_recipient_count")
    op.drop_column("notifications", "send_email")
