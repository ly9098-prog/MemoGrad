"""Ensure the question_embeddings HNSW index exists.

The original vector-schema migration intentionally degrades when HNSW index
creation fails.  That keeps startup available, but can leave production without
the index while the status endpoint reports healthy data.  This follow-up
migration repairs the schema gap and is idempotent for databases that already
have the index.

Revision ID: v34_question_embeddings_hnsw
Revises: v33_detached_wechat
Create Date: 2026-12-02
"""

from sqlalchemy import text

from alembic import op

revision = "v34_question_embeddings_hnsw"
down_revision = "v33_detached_wechat"
branch_labels = None
depends_on = None

INDEX_NAME = "ix_question_embeddings_embedding_hnsw"


def _can_manage_hnsw() -> bool:
    bind = op.get_context().bind
    if bind is None or bind.dialect.name != "postgresql":
        return False
    extension = bind.execute(
        text("SELECT 1 FROM pg_extension WHERE extname = 'vector'")
    ).scalar()
    table = bind.execute(
        text(
            "SELECT 1 FROM information_schema.tables "
            "WHERE table_schema = current_schema() "
            "AND table_name = 'question_embeddings'"
        )
    ).scalar()
    return bool(extension and table)


def upgrade() -> None:
    if not _can_manage_hnsw():
        return

    # CREATE INDEX CONCURRENTLY must execute outside the migration transaction.
    with op.get_context().autocommit_block():
        op.execute(
            f"CREATE INDEX CONCURRENTLY IF NOT EXISTS {INDEX_NAME} "
            "ON question_embeddings USING hnsw (embedding vector_cosine_ops)"
        )


def downgrade() -> None:
    if not _can_manage_hnsw():
        return

    with op.get_context().autocommit_block():
        op.execute(f"DROP INDEX CONCURRENTLY IF EXISTS {INDEX_NAME}")
