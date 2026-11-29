"""The v33 ledger matches ORM metadata and cannot silently lose live safeguards."""

import importlib.util
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations


def test_v33_empty_roundtrip_and_nonempty_downgrade_guard(tmp_path):
    path = Path(__file__).parents[2] / "alembic/versions/v33_detached_wechat.py"
    spec = importlib.util.spec_from_file_location("migration_v33", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = sa.create_engine(f"sqlite:///{tmp_path / 'migration.db'}")
    with engine.begin() as db:
        db.execute(sa.text("CREATE TABLE users (id INTEGER PRIMARY KEY)"))
        with Operations.context(MigrationContext.configure(db)):
            migration.upgrade()
            inspector = sa.inspect(db)
            assert "user_detached_wechat_identities" in inspector.get_table_names()
            columns = {
                column["name"]
                for column in inspector.get_columns("user_detached_wechat_identities")
            }
            assert columns == {
                "id",
                "user_id",
                "provider",
                "namespace",
                "subject_digest",
                "created_at",
            }
            migration.downgrade()
            migration.upgrade()
            db.execute(sa.text("INSERT INTO users (id) VALUES (1)"))
            db.execute(
                sa.text(
                    "INSERT INTO user_detached_wechat_identities (user_id,provider,namespace,subject_digest) VALUES (1,'wechat','fixture',:digest)"
                ),
                {"digest": "a" * 64},
            )
            with pytest.raises(RuntimeError, match="保留微信解绑摘要"):
                migration.downgrade()
            assert (
                db.scalar(
                    sa.text("SELECT count(*) FROM user_detached_wechat_identities")
                )
                == 1
            )
    engine.dispose()
