"""Verified Web/mini account unification and protection against late writes."""

import sqlalchemy as sa

from alembic import op

revision = "v32_user_mini_binding"
down_revision = "v31_audit_learning_analytics"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "user_mini_binding_requests",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("code_digest", sa.String(64), nullable=False, unique=True),
        sa.Column(
            "web_user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("web_context", sa.JSON(), nullable=False),
        sa.Column("state", sa.String(20), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")
        ),
        sa.Column("mini_context", sa.JSON()),
        sa.Column("bound_at", sa.DateTime()),
    )
    op.create_index(
        "ix_user_mini_binding_owner_state",
        "user_mini_binding_requests",
        ["web_user_id", "state"],
    )
    if op.get_bind().dialect.name != "postgresql":
        return
    # FOR SHARE makes a pre-existing write finish before merging. A writer
    # admitted earlier but executing after the merge must re-read and reject.
    op.execute("""
        CREATE FUNCTION reject_merged_user_write() RETURNS trigger AS $$
        DECLARE owner_id integer; lifecycle text;
        BEGIN
            owner_id := (to_jsonb(NEW)->>TG_ARGV[0])::integer;
            IF owner_id IS NOT NULL THEN
                SELECT lifecycle_status INTO lifecycle FROM users WHERE id = owner_id FOR SHARE;
                IF lifecycle = 'merged' THEN
                    RAISE EXCEPTION 'account has been unified; authenticate again' USING ERRCODE = '23514';
                END IF;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
    """)
    inspector = sa.inspect(op.get_bind())
    for table in inspector.get_table_names():
        if table in {
            "users",
            "user_mini_binding_requests",
            "refresh_tokens",
            "user_consent_acceptances",
        }:
            continue
        columns = {column["name"] for column in inspector.get_columns(table)}
        for name in ("user_id", "owner_user_id"):
            if name in columns:
                quoted = op.get_bind().dialect.identifier_preparer.quote(table)
                op.execute(
                    f"CREATE TRIGGER unified_user_{name} BEFORE INSERT OR UPDATE ON {quoted} FOR EACH ROW EXECUTE FUNCTION reject_merged_user_write('{name}')"
                )


def downgrade():
    if op.get_bind().dialect.name == "postgresql":
        op.execute("DROP FUNCTION reject_merged_user_write() CASCADE")
    op.drop_index(
        "ix_user_mini_binding_owner_state", table_name="user_mini_binding_requests"
    )
    op.drop_table("user_mini_binding_requests")
