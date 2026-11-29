"""Record detached WeChat subjects without retaining raw OpenID/UnionID."""

import sqlalchemy as sa

from alembic import op

revision = "v33_detached_wechat"
down_revision = "v32_user_mini_binding"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "user_detached_wechat_identities",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("provider", sa.String(32), nullable=False),
        sa.Column("namespace", sa.String(96), nullable=False),
        sa.Column("subject_digest", sa.String(64), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False
        ),
        sa.UniqueConstraint(
            "provider",
            "namespace",
            "subject_digest",
            "user_id",
            name="uq_detached_wechat_subject",
        ),
    )
    op.create_index(
        "ix_user_detached_wechat_identities_user_id",
        "user_detached_wechat_identities",
        ["user_id"],
    )


def downgrade():
    # This ledger protects released identities. An automatic downgrade must not
    # silently erase it and re-enable accidental registration on older clients.
    if op.get_bind().scalar(
        sa.text("SELECT count(*) FROM user_detached_wechat_identities")
    ):
        raise RuntimeError("保留微信解绑摘要保护；回退应用时请保持 v33 数据结构")
    op.drop_index(
        "ix_user_detached_wechat_identities_user_id", "user_detached_wechat_identities"
    )
    op.drop_table("user_detached_wechat_identities")
