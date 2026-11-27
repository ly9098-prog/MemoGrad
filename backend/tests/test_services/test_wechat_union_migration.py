import os
import sqlite3
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[2]


def test_union_migration_preserves_existing_rows_and_reverses_cleanly(tmp_path):
    path = tmp_path / "migration.db"
    env = {
        **os.environ,
        "APP_ENV": "test",
        "DEPLOYMENT_PROFILE": "local_import",
        "DATABASE_URL": f"sqlite+aiosqlite:///{path}",
        "STAGING_STORAGE_DIR": str(tmp_path / "staging"),
    }

    def migrate(command, revision):
        result = subprocess.run(
            [sys.executable, "-m", "alembic", command, revision],
            cwd=BACKEND,
            env=env,
            capture_output=True,
            text=True,
        )
        assert result.returncode == 0, result.stderr

    migrate("upgrade", "v28_practice_answer_timing")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO users (id, openid, nickname) VALUES (901, 'original', 'keep')"
        )
        connection.execute(
            "INSERT INTO user_auth_identities (user_id, provider, namespace, subject) "
            "VALUES (901, 'wechat', 'mini', 'original')"
        )
    migrate("upgrade", "v29_wechat_union_binding")
    with sqlite3.connect(path) as connection:
        assert connection.execute(
            "SELECT id, openid, nickname FROM users"
        ).fetchall() == [(901, "original", "keep")]
        connection.execute(
            "INSERT INTO user_wechat_union_bindings (user_id, namespace, unionid) "
            "VALUES (901, 'platform', 'union')"
        )
        assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
    migrate("downgrade", "v28_practice_answer_timing")
    with sqlite3.connect(path) as connection:
        assert connection.execute(
            "SELECT subject FROM user_auth_identities"
        ).fetchall() == [("original",)]
        assert connection.execute("SELECT id FROM users").fetchall() == [(901,)]
        assert (
            connection.execute(
                "SELECT name FROM sqlite_master WHERE name='user_wechat_union_bindings'"
            ).fetchone()
            is None
        )
    migrate("upgrade", "v29_wechat_union_binding")
