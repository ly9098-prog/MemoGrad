"""Persist verified WeChat cross-app owners without rewriting existing users."""

import sqlalchemy as sa

from alembic import op

revision = "v29_wechat_union_binding"
down_revision = "v28_practice_answer_timing"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "user_wechat_union_bindings",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("namespace", sa.String(96), nullable=False),
        sa.Column("unionid", sa.String(256), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False
        ),
        sa.UniqueConstraint("namespace", "unionid", name="uq_wechat_union_subject"),
        sa.UniqueConstraint("user_id", "namespace", name="uq_wechat_union_owner"),
    )
    op.create_index(
        "ix_user_wechat_union_bindings_user_id",
        "user_wechat_union_bindings",
        ["user_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_user_wechat_union_bindings_user_id", "user_wechat_union_bindings")
    op.drop_table("user_wechat_union_bindings")
