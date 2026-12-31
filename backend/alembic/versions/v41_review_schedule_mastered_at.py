"""Track the mastery event on the review schedule itself.

Today's completion accounting historically read ``wrong_questions.mastered_at``.
A review schedule can legitimately outlive its wrong-book row (historical manual
data, older cleanup paths), so manual mastery would otherwise either shrink the
denominator without a completion or become a silent no-op. The schedule-level
timestamp keeps every mastery event countable without fabricating wrong-book
rows. Existing mastered rows are backfilled from their wrong-book twin when one
is still present.
"""

import sqlalchemy as sa

from alembic import op

revision = "v41_review_schedule_mastered_at"
down_revision = "v40_review_session_occurrences"
branch_labels = None
depends_on = None


def _table_names() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def upgrade() -> None:
    with op.batch_alter_table("review_schedules") as batch:
        batch.add_column(sa.Column("mastered_at", sa.DateTime(), nullable=True))
    if "wrong_questions" in _table_names():
        # Only fills rows that still have a wrong-book twin; orphans keep NULL,
        # which is the historical state the new accounting treats as inactive.
        op.execute(
            "UPDATE review_schedules SET mastered_at = ("
            "SELECT w.mastered_at FROM wrong_questions AS w "
            "WHERE w.user_id = review_schedules.user_id "
            "AND w.question_id = review_schedules.question_id) "
            "WHERE mastered AND mastered_at IS NULL"
        )


def downgrade() -> None:
    with op.batch_alter_table("review_schedules") as batch:
        batch.drop_column("mastered_at")
