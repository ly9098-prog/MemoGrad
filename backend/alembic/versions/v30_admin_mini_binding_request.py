"""Persist administrator/miniprogram two-party association requests."""

import sqlalchemy as sa

from alembic import op

revision = "v30_admin_mini_binding"
down_revision = "v29_wechat_union_binding"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "admin_mini_binding_requests",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("code_digest", sa.String(64), nullable=False, unique=True),
        sa.Column(
            "admin_user_id",
            sa.Integer(),
            sa.ForeignKey("admin_users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("admin_context", sa.JSON(), nullable=False),
        sa.Column("state", sa.String(20), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")
        ),
        sa.Column(
            "identity_id",
            sa.Integer(),
            sa.ForeignKey("user_auth_identities.id", ondelete="SET NULL"),
        ),
        sa.Column("mini_context", sa.JSON()),
        sa.Column("confirmed_at", sa.DateTime()),
        sa.Column("bound_at", sa.DateTime()),
    )
    op.create_index(
        "ix_admin_mini_binding_owner_state",
        "admin_mini_binding_requests",
        ["admin_user_id", "state"],
    )


def downgrade() -> None:
    # Learning users, identities, OAuth UnionIDs and existing bindings survive.
    op.drop_index("ix_admin_mini_binding_owner_state", "admin_mini_binding_requests")
    op.drop_table("admin_mini_binding_requests")
