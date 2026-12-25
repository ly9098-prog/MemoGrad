"""Switch notification delivery from a mail flag to station/email/both channels."""

import sqlalchemy as sa

from alembic import op

revision = "v38_notification_channels"
down_revision = "v37_notification_management"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("notifications") as batch:
        batch.add_column(
            sa.Column(
                "channel",
                sa.String(16),
                nullable=False,
                server_default="station",
            )
        )
        batch.create_check_constraint(
            "ck_notifications_channel",
            "channel IN ('station', 'email', 'both')",
        )
    op.execute(
        "UPDATE notifications SET channel = CASE WHEN send_email THEN 'both' ELSE 'station' END"
    )
    with op.batch_alter_table("notifications") as batch:
        batch.drop_column("send_email")


def downgrade() -> None:
    email_only_count = op.get_bind().execute(
        sa.text("SELECT COUNT(*) FROM notifications WHERE channel = 'email'")
    ).scalar_one()
    if email_only_count:
        raise RuntimeError(
            "无法回滚 v38_notification_channels：存在 "
            f"{email_only_count} 条仅邮件通知。"
            "旧版模型不支持仅邮件可见性，回滚后这些通知会出现在站内消息中；"
            "请先人工处理这些通知后再回滚。"
        )
    with op.batch_alter_table("notifications") as batch:
        batch.add_column(
            sa.Column(
                "send_email",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )
    op.execute(
        "UPDATE notifications SET send_email = "
        "CASE WHEN channel IN ('email', 'both') THEN TRUE ELSE FALSE END"
    )
    with op.batch_alter_table("notifications") as batch:
        batch.drop_constraint("ck_notifications_channel", type_="check")
        batch.drop_column("channel")
