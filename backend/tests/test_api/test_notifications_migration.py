import os
import sqlite3
import subprocess
import sys
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory

BACKEND = Path(__file__).resolve().parents[2]


def _migration_env(tmp_path):
    path = tmp_path / "notifications-migration.db"
    env = {
        **os.environ,
        "APP_ENV": "test",
        "DEPLOYMENT_PROFILE": "local_import",
        "DATABASE_URL": f"sqlite+aiosqlite:///{path}",
        "STAGING_STORAGE_DIR": str(tmp_path / "staging"),
    }
    return path, env


def _run_migrate(env, command, revision):
    return subprocess.run(
        [sys.executable, "-m", "alembic", command, revision],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
    )


def _migrate(env, command, revision):
    result = _run_migrate(env, command, revision)
    assert result.returncode == 0, result.stderr


def test_notification_migration_seeds_schema_and_permissions(tmp_path):
    config = Config(str(BACKEND / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    heads = set(ScriptDirectory.from_config(config).get_heads())
    path, env = _migration_env(tmp_path)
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
        assert columns["channel"][3] == 1
        assert columns["channel"][4].strip("'") == "station"
        assert "send_email" not in columns
        assert columns["email_recipient_count"][4].strip("'") == "0"
        assert columns["status"][3] == 1
        assert columns["status"][4].strip("'") == "sent"
        assert columns["scheduled_at"][3] == 0
        assert columns["updated_at"][3] == 0
        assert columns["revoked_at"][3] == 0
        assert columns["content_json"][3] == 0
        indexes = {
            row[1] for row in db.execute("PRAGMA index_list(notifications)")
        }
        assert "ix_notifications_status_scheduled_at" in indexes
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


def test_notification_channel_downgrade_blocks_email_only_rows(tmp_path):
    path, env = _migration_env(tmp_path)
    _migrate(env, "upgrade", "v34_question_embeddings_hnsw")
    with sqlite3.connect(path) as db:
        db.execute(
            "INSERT INTO roles (id, name, display_name) VALUES "
            "(901, 'super_admin', 'Super'), (902, 'admin', 'Admin'), "
            "(903, 'custom', 'Custom')"
        )
    _migrate(env, "upgrade", "head")
    with sqlite3.connect(path) as db:
        db.execute(
            "INSERT INTO notifications "
            "(title, body, audience, sent_at, recipient_count, created_by, "
            "request_id, channel, email_recipient_count) "
            "VALUES ('仅邮件', '正文', 'all', '2026-01-01 00:00:00', 1, 1, "
            "'legacy-email-only', 'email', 1)"
        )

    blocked = _run_migrate(env, "downgrade", "v37_notification_management")
    assert blocked.returncode != 0
    assert "存在 1 条仅邮件通知" in blocked.stderr
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT version_num FROM alembic_version").fetchall() == [
            ("v38_notification_channels",)
        ]
        columns = {row[1] for row in db.execute("PRAGMA table_info(notifications)")}
        assert "channel" in columns
        assert "send_email" not in columns
        assert db.execute(
            "SELECT channel FROM notifications WHERE request_id='legacy-email-only'"
        ).fetchone() == ("email",)

    with sqlite3.connect(path) as db:
        db.execute("UPDATE notifications SET channel='both'")
    _migrate(env, "downgrade", "v37_notification_management")
    with sqlite3.connect(path) as db:
        columns = {row[1] for row in db.execute("PRAGMA table_info(notifications)")}
        assert "send_email" in columns
        assert "channel" not in columns
        assert db.execute("SELECT send_email FROM notifications").fetchone() == (1,)
