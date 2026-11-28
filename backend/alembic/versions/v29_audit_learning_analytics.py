"""Add ordinary-user security events and learning-analysis permissions."""

import sqlalchemy as sa

from alembic import op

revision = "v29_audit_learning_analytics"
down_revision = "v28_practice_answer_timing"
branch_labels = None
depends_on = None

_PERMISSIONS = (
    (
        "user-security:read",
        "user-security",
        "read",
        "audit",
        "查看普通用户安全事件",
    ),
    (
        "learning:read",
        "learning",
        "read",
        "app_user",
        "查看普通用户学情概览",
    ),
    (
        "learning:detail",
        "learning",
        "detail",
        "app_user",
        "查看普通用户答题、错题与复习明细",
    ),
)


def _insert_permission(
    name: str,
    resource: str,
    action: str,
    category: str,
    description: str,
) -> None:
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
            "WHERE roles.name = 'super_admin' AND permissions.name = :name "
            "AND NOT EXISTS ("
            "SELECT 1 FROM role_permissions rp "
            "WHERE rp.role_id = roles.id "
            "AND rp.permission_id = permissions.id)"
        ).bindparams(name=name)
    )


def upgrade() -> None:
    op.create_table(
        "user_security_events",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            primary_key=True,
            autoincrement=True,
        ),
        sa.Column("actor_type", sa.String(16), nullable=False),
        sa.Column(
            "actor_user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("actor_label", sa.String(64), nullable=True),
        sa.Column(
            "target_user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("target_label", sa.String(64), nullable=True),
        sa.Column("action", sa.String(128), nullable=False),
        sa.Column(
            "severity", sa.String(16), nullable=False, server_default="normal"
        ),
        sa.Column(
            "status", sa.String(16), nullable=False, server_default="success"
        ),
        sa.Column("client_source", sa.String(16), nullable=True),
        sa.Column("auth_provider", sa.String(32), nullable=True),
        sa.Column("reason_code", sa.String(64), nullable=True),
        sa.Column("request_id", sa.String(64), nullable=True),
        sa.Column("ip", sa.String(45), nullable=True),
        sa.Column("user_agent", sa.String(256), nullable=True),
        sa.Column("detail", sa.JSON(), nullable=True),
        sa.Column(
            "occurred_at", sa.DateTime(), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "actor_type IN ('user','anonymous','system')",
            name="ck_user_security_events_actor_type",
        ),
        sa.CheckConstraint(
            "status IN ('success','failed','blocked')",
            name="ck_user_security_events_status",
        ),
        sa.CheckConstraint(
            "severity IN ('critical','important','normal','low')",
            name="ck_user_security_events_severity",
        ),
        sa.CheckConstraint(
            "client_source IS NULL OR "
            "client_source IN ('web','miniprogram','admin','system','unknown')",
            name="ck_user_security_events_client_source",
        ),
    )
    op.create_index(
        "ix_user_security_events_created_at",
        "user_security_events",
        ["created_at"],
    )
    op.create_index(
        "ix_user_security_events_created_action",
        "user_security_events",
        ["created_at", "action"],
    )
    op.create_index(
        "ix_user_security_events_target_created",
        "user_security_events",
        ["target_user_id", "created_at"],
    )
    op.create_index(
        "ix_user_security_events_actor_created",
        "user_security_events",
        ["actor_user_id", "created_at"],
    )
    for permission in _PERMISSIONS:
        _insert_permission(*permission)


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
    op.drop_table("user_security_events")
