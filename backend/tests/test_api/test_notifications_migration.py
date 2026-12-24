import os
import sqlite3
import subprocess
import sys
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory

BACKEND = Path(__file__).resolve().parents[2]


def _migrate(env, command, revision):
    result = subprocess.run(
        [sys.executable, "-m", "alembic", command, revision],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr


def test_notification_migration_seeds_schema_and_permissions(tmp_path):
    config = Config(str(BACKEND / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    heads = set(ScriptDirectory.from_config(config).get_heads())
    path = tmp_path / "notifications-migration.db"
    env = {
        **os.environ,
        "APP_ENV": "test",
        "DEPLOYMENT_PROFILE": "local_import",
        "DATABASE_URL": f"sqlite+aiosqlite:///{path}",
        "STAGING_STORAGE_DIR": str(tmp_path / "staging"),
    }
    _migrate(env, "upgrade", "v34_question_embeddings_hnsw")
    with sqlite3.connect(path) as db:
        db.execute(
            "INSERT INTO roles (id, name, display_name) VALUES "
            "(901, 'super_admin', 'Super'), (902, 'admin', 'Admin'), "
            "(903, 'custom', 'Custom')"
        )
    _migrate(env, "upgrade", "head")
    with sqlite3.connect(path) as db:
        assert {
            row[0] for row in db.execute("SELECT version_num FROM alembic_version")
        } == heads
        tables = {
            row[0]
            for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")
        }
        assert {
            "notifications",
            "notification_recipients",
            "notification_read_receipts",
            "notification_email_deliveries",
        }.issubset(tables)
        columns = {row[1]: row for row in db.execute("PRAGMA table_info(notifications)")}
        assert columns["send_email"][3] == 1
        assert columns["send_email"][4] == "0"
        assert columns["email_recipient_count"][4].strip("'") == "0"
        assert db.execute("SELECT COUNT(*) FROM notification_email_deliveries").fetchone() == (0,)
        permissions = dict(
            db.execute(
                "SELECT name, id FROM permissions WHERE name LIKE 'notification:%'"
            )
        )
        assert set(permissions) == {"notification:read", "notification:send"}
        grants = set(
            db.execute(
                "SELECT r.name, p.name FROM role_permissions rp "
                "JOIN roles r ON r.id = rp.role_id "
                "JOIN permissions p ON p.id = rp.permission_id "
                "WHERE p.name LIKE 'notification:%'"
            )
        )
        assert grants == {
            ("super_admin", "notification:read"),
            ("super_admin", "notification:send"),
            ("admin", "notification:read"),
            ("admin", "notification:send"),
        }
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
    _migrate(env, "downgrade", "v34_question_embeddings_hnsw")
    with sqlite3.connect(path) as db:
        assert not db.execute(
            "SELECT name FROM sqlite_master WHERE name='notifications'"
        ).fetchone()
        assert not db.execute(
            "SELECT name FROM permissions WHERE name LIKE 'notification:%'"
        ).fetchall()
    _migrate(env, "upgrade", "head")
    with sqlite3.connect(path) as db:
        assert db.execute(
            "SELECT COUNT(*) FROM permissions WHERE name LIKE 'notification:%'"
        ).fetchone() == (2,)
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
