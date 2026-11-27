"""Isolated migration roundtrip preserves records and incoming foreign references."""

import importlib.util
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations


def migration(connection):
    path = (
        Path(__file__).resolve().parents[2]
        / "alembic/versions/v28_practice_answer_timing.py"
    )
    spec = importlib.util.spec_from_file_location("timing_migration", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.op = Operations(MigrationContext.configure(connection))
    return module


def test_upgrade_downgrade_preserves_rows_and_incoming_references():
    engine = sa.create_engine("sqlite:///:memory:")
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "CREATE TABLE practice_sessions (id INTEGER PRIMARY KEY)"
        )
        connection.exec_driver_sql(
            "CREATE TABLE practice_records (id INTEGER PRIMARY KEY, user_answer TEXT NOT NULL)"
        )
        connection.exec_driver_sql(
            "CREATE TABLE diagnosis (record_id INTEGER REFERENCES practice_records(id) ON DELETE SET NULL)"
        )
        connection.exec_driver_sql("INSERT INTO practice_records VALUES (1, 'A')")
        connection.exec_driver_sql("INSERT INTO diagnosis VALUES (1)")
        upgrade = migration(connection)
        upgrade.upgrade()
        assert connection.execute(
            sa.text("SELECT practice_session_id, answer_timing FROM practice_records")
        ).one() == (None, None)
        upgrade.downgrade()
        assert connection.execute(sa.text("SELECT * FROM practice_records")).one() == (
            1,
            "A",
        )
        upgrade.upgrade()
        assert connection.execute(sa.text("SELECT * FROM diagnosis")).one() == (1,)
        assert not connection.exec_driver_sql("PRAGMA foreign_key_check").all()
    with engine.begin() as connection:
        connection.exec_driver_sql("PRAGMA foreign_keys=ON")
        with pytest.raises(sa.exc.IntegrityError):
            connection.exec_driver_sql(
                "UPDATE practice_records SET practice_session_id=123"
            )
        connection.exec_driver_sql("INSERT INTO practice_sessions VALUES (123)")
        connection.exec_driver_sql(
            "UPDATE practice_records SET practice_session_id=123, answer_timing='{}'"
        )
        connection.exec_driver_sql("DELETE FROM practice_sessions WHERE id=123")
        assert (
            connection.execute(
                sa.text("SELECT practice_session_id FROM practice_records")
            ).scalar()
            is None
        )
    engine.dispose()


def test_sqlite_enforcement_guard_fails_before_rebuild():
    engine = sa.create_engine("sqlite:///:memory:")
    with engine.begin() as connection:
        connection.exec_driver_sql("PRAGMA foreign_keys=ON")
        with pytest.raises(RuntimeError, match="foreign_keys=OFF"):
            migration(connection).upgrade()
    engine.dispose()
