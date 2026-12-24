"""Add station notifications, targeted recipients, read receipts and permissions."""

import sqlalchemy as sa

from alembic import op

revision = "v35_station_notifications"
down_revision = "v34_question_embeddings_hnsw"
branch_labels = None
depends_on = None

_PERMISSIONS = (
    (
        "notification:read",
        "notification",
        "read",
        "notification",
        "查看站内通知与发送记录",
    ),
    (
        "notification:send",
        "notification",
        "send",
        "notification",
        "搜索收件人并发送站内通知",
    ),
)


def _seed_permission(name, resource, action, category, description) -> None:
    op.execute(
        sa.text(
            "INSERT INTO permissions "
            "(name, resource, action, category, description) "
            "SELECT :name, :resource, :action, :category, :description "
            "WHERE NOT EXISTS "
            "(SELECT 1 FROM permissions WHERE name = :name)"
        ).bindparams(
            name=name,
            resource=resource,
            action=action,
            category=category,
            description=description,
        )
    )
    op.execute(
        sa.text(
            "INSERT INTO role_permissions (role_id, permission_id, granted_by) "
            "SELECT roles.id, permissions.id, NULL "
            "FROM roles, permissions "
            "WHERE roles.name IN ('super_admin', 'admin') "
            "AND permissions.name = :name "
            "AND NOT EXISTS ("
            "SELECT 1 FROM role_permissions rp "
            "WHERE rp.role_id = roles.id "
            "AND rp.permission_id = permissions.id)"
        ).bindparams(name=name)
    )


def _create_notifications_table() -> None:
    op.create_table(
        "notifications",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("title", sa.String(80), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("audience", sa.String(16), nullable=False),
        sa.Column("sent_at", sa.DateTime(), nullable=False),
        sa.Column(
            "recipient_count",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "created_by",
            sa.Integer(),
            sa.ForeignKey("admin_users.id"),
            nullable=False,
        ),
        sa.Column("request_id", sa.String(36), nullable=False),
        sa.CheckConstraint(
            "audience IN ('all', 'selected')", name="ck_notifications_audience"
        ),
        sa.CheckConstraint(
            "length(title) BETWEEN 1 AND 80", name="ck_notifications_title_length"
        ),
        sa.CheckConstraint(
            "length(body) BETWEEN 1 AND 5000", name="ck_notifications_body_length"
        ),
        sa.CheckConstraint(
            "recipient_count >= 0", name="ck_notifications_recipient_count"
        ),
        sa.UniqueConstraint(
            "created_by", "request_id", name="uq_notifications_admin_request"
        ),
    )
    op.create_index("ix_notifications_sent_at", "notifications", ["sent_at"])


def _create_recipient_table() -> None:
    op.create_table(
        "notification_recipients",
        sa.Column(
            "notification_id",
            sa.Integer(),
            sa.ForeignKey("notifications.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
    )
    op.create_index(
        "ix_notification_recipients_user_id",
        "notification_recipients",
        ["user_id"],
    )


def _create_receipt_table() -> None:
    op.create_table(
        "notification_read_receipts",
        sa.Column(
            "notification_id",
            sa.Integer(),
            sa.ForeignKey("notifications.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("read_at", sa.DateTime(), nullable=False),
    )
    op.create_index(
        "ix_notification_read_receipts_user_id",
        "notification_read_receipts",
        ["user_id"],
    )


def upgrade() -> None:
    _create_notifications_table()
    _create_recipient_table()
    _create_receipt_table()
    for permission in _PERMISSIONS:
        _seed_permission(*permission)


def downgrade() -> None:
    names = tuple(item[0] for item in _PERMISSIONS)
    op.execute(
        sa.text(
            "DELETE FROM role_permissions WHERE permission_id IN "
            "(SELECT id FROM permissions WHERE name IN :names)"
        ).bindparams(sa.bindparam("names", expanding=True, value=names))
    )
    op.execute(
        sa.text("DELETE FROM permissions WHERE name IN :names").bindparams(
            sa.bindparam("names", expanding=True, value=names)
        )
    )
    op.drop_index(
        "ix_notification_read_receipts_user_id",
        "notification_read_receipts",
    )
    op.drop_table("notification_read_receipts")
    op.drop_index(
        "ix_notification_recipients_user_id",
        "notification_recipients",
    )
    op.drop_table("notification_recipients")
    op.drop_index("ix_notifications_sent_at", "notifications")
    op.drop_table("notifications")
