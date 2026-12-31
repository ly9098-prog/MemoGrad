"""Persist one timing claim per review occurrence across client session segments.

``downgrade`` never discards claim ownership silently: every claim is copied to
``review_session_occurrences_v40_backup`` before the live table is dropped, and
``upgrade`` restores the recorded segment keys before backfilling the legacy
sentinel. A downgrade/upgrade drill therefore keeps the real attribution of
occurrences written after the first upgrade instead of relabelling them.
"""

import sqlalchemy as sa

from alembic import op

revision = "v40_review_session_occurrences"
down_revision = "v39_review_interval_policy"
branch_labels = None
depends_on = None

TABLE = "review_session_occurrences"
INDEX = "ix_review_session_occurrences_user_session"
BACKUP_TABLE = "review_session_occurrences_v40_backup"
LEGACY_SESSION_REQUEST_ID = "__legacy_pre_v40__"


def _table_names() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def _create_backup_table() -> None:
    # Deliberately no foreign key: the ledger must survive review-record cleanup
    # performed while the revision is downgraded, and the upgrade filters rows
    # whose record no longer exists.
    op.create_table(
        BACKUP_TABLE,
        sa.Column("review_record_id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("session_request_id", sa.String(length=128), nullable=False),
    )


def _index_names() -> set[str]:
    return {
        index["name"]
        for index in sa.inspect(op.get_bind()).get_indexes(TABLE)
    }


def upgrade() -> None:
    tables = _table_names()
    if TABLE not in tables:
        op.create_table(
            TABLE,
            sa.Column(
                "review_record_id",
                sa.Integer(),
                sa.ForeignKey("review_records.id", ondelete="CASCADE"),
                primary_key=True,
            ),
            sa.Column(
                "user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False
            ),
            sa.Column("session_request_id", sa.String(length=128), nullable=False),
        )
    if INDEX not in _index_names():
        op.create_index(INDEX, TABLE, ["user_id", "session_request_id"])
    if BACKUP_TABLE in tables:
        # Restore the ownership recorded before the downgrade, keeping the
        # original segment key for every record that still exists.
        op.execute(
            f"INSERT INTO {TABLE} (review_record_id, user_id, session_request_id) "
            f"SELECT b.review_record_id, b.user_id, b.session_request_id "
            f"FROM {BACKUP_TABLE} AS b "
            "JOIN review_records AS r ON r.id = b.review_record_id "
            "WHERE NOT EXISTS (SELECT 1 FROM review_session_occurrences AS o "
            "WHERE o.review_record_id = b.review_record_id)"
        )
        op.drop_table(BACKUP_TABLE)
    # Every pre-v40 ReviewRecord was owned by the legacy whole-segment no-op
    # semantics. A sentinel claim keyed by the immutable record id keeps that
    # ownership after upgrade even when a client reuses the old segment key for
    # new occurrences and writes new claims under the same session_request_id.
    op.execute(
        f"INSERT INTO {TABLE} (review_record_id, user_id, session_request_id) "
        "SELECT id, user_id, "
        f"'{LEGACY_SESSION_REQUEST_ID}' FROM review_records "
        "WHERE id NOT IN "
        f"(SELECT review_record_id FROM {TABLE})"
    )


def downgrade() -> None:
    if TABLE not in _table_names():
        return
    if BACKUP_TABLE not in _table_names():
        _create_backup_table()
    op.execute(
        f"INSERT INTO {BACKUP_TABLE} (review_record_id, user_id, session_request_id) "
        f"SELECT o.review_record_id, o.user_id, o.session_request_id "
        f"FROM {TABLE} AS o "
        "WHERE NOT EXISTS (SELECT 1 FROM review_session_occurrences_v40_backup AS b "
        "WHERE b.review_record_id = o.review_record_id)"
    )
    # Mirror ``upgrade``: a manually dropped index must not turn a downgrade
    # into ``UndefinedObject`` when the table itself still exists.
    if INDEX in _index_names():
        op.drop_index(INDEX, table_name=TABLE)
    op.drop_table(TABLE)
