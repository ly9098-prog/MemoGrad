"""Add notification scheduling, lifecycle and rich-text content columns."""

import sqlalchemy as sa

from alembic import op

revision = "v37_notification_management"
down_revision = "v36_notification_email"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("notifications") as batch:
        batch.add_column(sa.Column("content_json", sa.Text(), nullable=True))
        batch.add_column(
            sa.Column(
                "status",
                sa.String(16),
                nullable=False,
                server_default="sent",
            )
        )
        batch.add_column(sa.Column("scheduled_at", sa.DateTime(), nullable=True))
        batch.add_column(sa.Column("updated_at", sa.DateTime(), nullable=True))
        batch.add_column(sa.Column("revoked_at", sa.DateTime(), nullable=True))
        batch.create_check_constraint(
            "ck_notifications_status",
            "status IN ('scheduled', 'sent', 'revoked')",
        )
    op.create_index(
        "ix_notifications_status_scheduled_at",
        "notifications",
        ["status", "scheduled_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_notifications_status_scheduled_at",
        "notifications",
    )
    with op.batch_alter_table("notifications") as batch:
        batch.drop_constraint("ck_notifications_status", type_="check")
        batch.drop_column("revoked_at")
        batch.drop_column("updated_at")
        batch.drop_column("scheduled_at")
        batch.drop_column("status")
        batch.drop_column("content_json")
