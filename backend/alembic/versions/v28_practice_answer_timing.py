"""Link practice answers to their session and preserve optional client observations."""

import sqlalchemy as sa

from alembic import op

revision = "v28_practice_answer_timing"
down_revision = "v27_user_ai_policy"
branch_labels = None
depends_on = None


def _prepare_connection() -> None:
    connection = op.get_bind()
    if connection.dialect.name == "postgresql":
        connection.execute(sa.text("SET LOCAL lock_timeout='5s'"))
        connection.execute(sa.text("SET LOCAL statement_timeout='120s'"))
    elif connection.dialect.name == "sqlite":
        # Rebuilding a referenced table with FK enforcement could detach/delete children.
        if connection.exec_driver_sql("PRAGMA foreign_keys").scalar():
            raise RuntimeError(
                "SQLite table rebuild requires foreign_keys=OFF before migration"
            )
        if not connection.connection.driver_connection.in_transaction:
            connection.exec_driver_sql("BEGIN")


def _check_references() -> None:
    connection = op.get_bind()
    if connection.dialect.name == "sqlite":
        if connection.exec_driver_sql("PRAGMA foreign_key_check").first():
            raise RuntimeError("SQLite foreign_key_check failed; roll back migration")


def upgrade() -> None:
    _prepare_connection()
    with op.batch_alter_table("practice_records") as batch:
        batch.add_column(sa.Column("practice_session_id", sa.Integer(), nullable=True))
        batch.add_column(
            sa.Column("answer_timing", sa.JSON(none_as_null=True), nullable=True)
        )
        batch.create_foreign_key(
            "fk_practice_records_session",
            "practice_sessions",
            ["practice_session_id"],
            ["id"],
            ondelete="SET NULL",
        )

    _check_references()


def downgrade() -> None:
    _prepare_connection()
    with op.batch_alter_table("practice_records") as batch:
        batch.drop_constraint("fk_practice_records_session", type_="foreignkey")
        batch.drop_column("answer_timing")
        batch.drop_column("practice_session_id")
    _check_references()
