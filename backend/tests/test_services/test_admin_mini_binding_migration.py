import os
import sqlite3
import subprocess
import sys
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory

BACKEND = Path(__file__).resolve().parents[2]


def test_request_migration_preserves_accounts_identities_and_associations(tmp_path):
    config = Config(str(BACKEND / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    expected_heads = set(ScriptDirectory.from_config(config).get_heads())
    path = tmp_path / "binding-migration.db"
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

    migrate("upgrade", "v29_wechat_union_binding")
    with sqlite3.connect(path) as db:
        db.execute(
            "INSERT INTO users (id, openid, nickname) VALUES (901, 'original', 'keep')"
        )
        db.execute(
            "INSERT INTO roles (id, name, display_name) VALUES (901, 'editor', 'Editor')"
        )
        db.execute(
            "INSERT INTO admin_users (id, username, password_hash, role_id) VALUES (901, 'editor', 'fixture', 901)"
        )
        db.execute(
            "INSERT INTO user_auth_identities (user_id, provider, namespace, subject) VALUES (901, 'wechat', 'mini', 'original')"
        )
        db.execute(
            "INSERT INTO app_user_admin_bindings (user_id, admin_user_id) VALUES (901, 901)"
        )
        db.execute(
            "INSERT INTO user_wechat_union_bindings (user_id, namespace, unionid) VALUES (901, 'platform', 'union')"
        )
    migrate("upgrade", "head")
    with sqlite3.connect(path) as db:
        assert {
            row[0] for row in db.execute("SELECT version_num FROM alembic_version")
        } == expected_heads
        assert db.execute(
            "SELECT name FROM sqlite_master WHERE name='admin_mini_binding_requests'"
        ).fetchone()
        assert db.execute(
            "SELECT name FROM sqlite_master WHERE name='user_security_events'"
        ).fetchone()
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
    migrate("downgrade", "v29_wechat_union_binding")
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT version_num FROM alembic_version").fetchall() == [
            ("v29_wechat_union_binding",)
        ]
        assert (
            db.execute(
                "SELECT name FROM sqlite_master WHERE name='admin_mini_binding_requests'"
            ).fetchone()
            is None
        )
        assert (
            db.execute(
                "SELECT name FROM sqlite_master WHERE name='user_security_events'"
            ).fetchone()
            is None
        )
        assert db.execute("SELECT id, openid, nickname FROM users").fetchall() == [
            (901, "original", "keep")
        ]
        assert db.execute("SELECT subject FROM user_auth_identities").fetchall() == [
            ("original",)
        ]
        assert db.execute(
            "SELECT user_id, admin_user_id FROM app_user_admin_bindings"
        ).fetchall() == [(901, 901)]
        assert db.execute(
            "SELECT unionid FROM user_wechat_union_bindings"
        ).fetchall() == [("union",)]
    migrate("upgrade", "head")
    with sqlite3.connect(path) as db:
        assert {
            row[0] for row in db.execute("SELECT version_num FROM alembic_version")
        } == expected_heads
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
