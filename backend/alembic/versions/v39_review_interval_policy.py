"""Persist the review algorithm version per schedule and review record."""

import sqlalchemy as sa

from alembic import op

revision = "v39_review_interval_policy"
down_revision = "v38_notification_channels"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("review_schedules", "review_records"):
        with op.batch_alter_table(table) as batch:
            batch.add_column(
                sa.Column(
                    "algorithm_version",
                    sa.String(length=32),
                    nullable=False,
                    server_default="sm2_v1",
                )
            )


def downgrade() -> None:
    bind = op.get_bind()
    for table in ("review_schedules", "review_records"):
        count = bind.execute(
            sa.text(f"SELECT COUNT(*) FROM {table} WHERE algorithm_version != 'sm2_v1'")
        ).scalar_one()
        if count:
            raise RuntimeError(
                f"无法回滚 v39_review_interval_policy：{table} 中存在 "
                f"{count} 条非 SM-2 策略记录；需先切回 sm2_v1 并确认策略信息可丢弃。"
            )

    for table in ("review_records", "review_schedules"):
        with op.batch_alter_table(table) as batch:
            batch.drop_column("algorithm_version")
