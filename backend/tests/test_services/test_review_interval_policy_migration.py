import importlib.util
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations


def migration(connection, filename="v39_review_interval_policy.py"):
    path = Path(__file__).resolve().parents[2] / "alembic/versions" / filename
    spec = importlib.util.spec_from_file_location("review_policy_migration", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.op = Operations(MigrationContext.configure(connection))
    return module


def test_upgrade_preserves_existing_rows_and_downgrade_guard_blocks_new_policy():
    engine = sa.create_engine("sqlite:///:memory:")
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "CREATE TABLE review_schedules (id INTEGER PRIMARY KEY)"
        )
        connection.exec_driver_sql(
            "CREATE TABLE review_records (id INTEGER PRIMARY KEY)"
        )
        connection.exec_driver_sql("INSERT INTO review_schedules VALUES (1)")
        connection.exec_driver_sql("INSERT INTO review_records VALUES (2)")
        migration_module = migration(connection)
        migration_module.upgrade()
        assert (
            connection.execute(
                sa.text("SELECT algorithm_version FROM review_schedules WHERE id = 1")
            ).scalar_one()
            == "sm2_v1"
        )
        assert (
            connection.execute(
                sa.text("SELECT algorithm_version FROM review_records WHERE id = 2")
            ).scalar_one()
            == "sm2_v1"
        )
        connection.execute(
            sa.text("UPDATE review_schedules SET algorithm_version = 'retention_v2'")
        )
        with pytest.raises(RuntimeError, match="存在 1 条非 SM-2 策略记录"):
            migration_module.downgrade()
    engine.dispose()


def _table_names(connection) -> set[str]:
    return {
        row[0]
        for row in connection.exec_driver_sql(
            "SELECT name FROM sqlite_master WHERE type='table'"
        )
    }


def _index_names(connection, table="review_session_occurrences") -> set[str]:
    return {
        row[0]
        for row in connection.exec_driver_sql(
            "SELECT name FROM sqlite_master "
            f"WHERE type='index' AND tbl_name='{table}'"
        )
    }


def _claims(connection, table="review_session_occurrences"):
    return connection.exec_driver_sql(
        f"SELECT review_record_id, user_id, session_request_id "
        f"FROM {table} ORDER BY review_record_id"
    ).fetchall()


def _v40_database():
    engine = sa.create_engine("sqlite:///:memory:")
    return engine


def _seed_v40_connection(connection) -> None:
    connection.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
    connection.exec_driver_sql(
        "CREATE TABLE review_records "
        "(id INTEGER PRIMARY KEY, user_id INTEGER)"
    )
    connection.exec_driver_sql(
        "CREATE TABLE review_sessions "
        "(id INTEGER PRIMARY KEY, user_id INTEGER, request_id VARCHAR(128))"
    )
    connection.exec_driver_sql("INSERT INTO users (id) VALUES (1)")
    connection.exec_driver_sql(
        "INSERT INTO review_records (id, user_id) VALUES (7, 1)"
    )
    connection.exec_driver_sql(
        "INSERT INTO review_records (id, user_id) VALUES (8, 1)"
    )
    connection.exec_driver_sql(
        "INSERT INTO review_sessions (id, user_id, request_id) "
        "VALUES (1, 1, 'legacy-seg:1')"
    )


def test_v40_backfills_legacy_claims_and_preserves_segment_keys_on_downgrade():
    from app.services.review_session_persistence import LEGACY_SESSION_REQUEST_ID

    engine = _v40_database()
    with engine.begin() as connection:
        _seed_v40_connection(connection)
        module = migration(connection, "v40_review_session_occurrences.py")
        module.upgrade()
        assert "review_session_occurrences" in _table_names(connection)
        assert _claims(connection) == [
            (7, 1, LEGACY_SESSION_REQUEST_ID),
            (8, 1, LEGACY_SESSION_REQUEST_ID),
        ]
        assert (
            connection.exec_driver_sql(
                "SELECT COUNT(*) FROM review_sessions"
            ).scalar_one()
            == 1
        )
        # A v40-era occurrence keeps its real segment key.
        connection.exec_driver_sql(
            "INSERT INTO review_records (id, user_id) VALUES (9, 1)"
        )
        connection.exec_driver_sql(
            "INSERT INTO review_session_occurrences "
            "(review_record_id, user_id, session_request_id) "
            "VALUES (9, 1, 'seg-real')"
        )
        module.downgrade()
        names = _table_names(connection)
        assert "review_session_occurrences" not in names
        assert "review_session_occurrences_v40_backup" in names
        assert _claims(connection, "review_session_occurrences_v40_backup") == [
            (7, 1, LEGACY_SESSION_REQUEST_ID),
            (8, 1, LEGACY_SESSION_REQUEST_ID),
            (9, 1, "seg-real"),
        ]
        module.upgrade()
        assert _claims(connection) == [
            (7, 1, LEGACY_SESSION_REQUEST_ID),
            (8, 1, LEGACY_SESSION_REQUEST_ID),
            (9, 1, "seg-real"),
        ]
        assert "review_session_occurrences_v40_backup" not in _table_names(connection)
    engine.dispose()


def test_v40_repeated_downgrade_upgrade_is_idempotent_and_filters_deleted_rows():
    from app.services.review_session_persistence import LEGACY_SESSION_REQUEST_ID

    engine = _v40_database()
    with engine.begin() as connection:
        _seed_v40_connection(connection)
        module = migration(connection, "v40_review_session_occurrences.py")
        module.upgrade()
        first = _claims(connection)
        module.upgrade()
        assert _claims(connection) == first

        connection.exec_driver_sql(
            "INSERT INTO review_records (id, user_id) VALUES (9, 1)"
        )
        connection.exec_driver_sql(
            "INSERT INTO review_session_occurrences "
            "(review_record_id, user_id, session_request_id) "
            "VALUES (9, 1, 'seg-nine')"
        )
        module.downgrade()
        # A second downgrade must not destroy the retained attribution.
        module.downgrade()
        assert _claims(connection, "review_session_occurrences_v40_backup") == [
            (7, 1, LEGACY_SESSION_REQUEST_ID),
            (8, 1, LEGACY_SESSION_REQUEST_ID),
            (9, 1, "seg-nine"),
        ]
        connection.exec_driver_sql("DELETE FROM review_records WHERE id = 8")
        connection.exec_driver_sql(
            "INSERT INTO review_records (id, user_id) VALUES (10, 1)"
        )
        module.upgrade()
        assert _claims(connection) == [
            (7, 1, LEGACY_SESSION_REQUEST_ID),
            (9, 1, "seg-nine"),
            (10, 1, LEGACY_SESSION_REQUEST_ID),
        ]
    engine.dispose()


def test_v40_downgrade_without_table_is_a_noop():
    engine = _v40_database()
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
        connection.exec_driver_sql(
            "CREATE TABLE review_records "
            "(id INTEGER PRIMARY KEY, user_id INTEGER)"
        )
        module = migration(connection, "v40_review_session_occurrences.py")
        module.downgrade()
        assert "review_session_occurrences_v40_backup" not in _table_names(connection)
        module.downgrade()
    engine.dispose()


def test_v40_downgrade_tolerates_a_manually_dropped_index():
    """A missing index must not turn a downgrade into UndefinedObject."""
    from app.services.review_session_persistence import LEGACY_SESSION_REQUEST_ID

    engine = _v40_database()
    with engine.begin() as connection:
        _seed_v40_connection(connection)
        module = migration(connection, "v40_review_session_occurrences.py")
        module.upgrade()
        index = module.INDEX
        assert index in _index_names(connection)
        connection.exec_driver_sql(f"DROP INDEX {index}")
        assert index not in _index_names(connection)

        module.downgrade()

        names = _table_names(connection)
        assert "review_session_occurrences" not in names
        assert "review_session_occurrences_v40_backup" in names
        assert _claims(connection, "review_session_occurrences_v40_backup") == [
            (7, 1, LEGACY_SESSION_REQUEST_ID),
            (8, 1, LEGACY_SESSION_REQUEST_ID),
        ]
    engine.dispose()


def test_v40_upgrade_restores_a_missing_index_without_duplicating_claims():
    """Upgrade is idempotent for both the claim ledger and its lookup index."""
    from app.services.review_session_persistence import LEGACY_SESSION_REQUEST_ID

    engine = _v40_database()
    with engine.begin() as connection:
        _seed_v40_connection(connection)
        module = migration(connection, "v40_review_session_occurrences.py")
        module.upgrade()
        first = _claims(connection)
        connection.exec_driver_sql(f"DROP INDEX {module.INDEX}")
        assert module.INDEX not in _index_names(connection)

        module.upgrade()

        assert module.INDEX in _index_names(connection)
        assert _claims(connection) == first == [
            (7, 1, LEGACY_SESSION_REQUEST_ID),
            (8, 1, LEGACY_SESSION_REQUEST_ID),
        ]
    engine.dispose()


def test_downgrade_succeeds_with_only_legacy_sm2_rows():
    engine = sa.create_engine("sqlite:///:memory:")
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "CREATE TABLE review_schedules (id INTEGER PRIMARY KEY)"
        )
        connection.exec_driver_sql(
            "CREATE TABLE review_records (id INTEGER PRIMARY KEY)"
        )
        connection.exec_driver_sql("INSERT INTO review_schedules VALUES (1)")
        migration_module = migration(connection)
        migration_module.upgrade()
        migration_module.downgrade()
        schedule_columns = {
            row[1]
            for row in connection.exec_driver_sql(
                "PRAGMA table_info(review_schedules)"
            ).fetchall()
        }
        record_columns = {
            row[1]
            for row in connection.exec_driver_sql(
                "PRAGMA table_info(review_records)"
            ).fetchall()
        }
        assert "algorithm_version" not in schedule_columns
        assert "algorithm_version" not in record_columns
        assert (
            connection.exec_driver_sql(
                "SELECT COUNT(*) FROM review_schedules"
            ).scalar_one()
            == 1
        )
    engine.dispose()


def _seed_v41_tables(connection, *, wrong_questions: bool = True) -> None:
    connection.exec_driver_sql(
        "CREATE TABLE review_schedules ("
        "id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, "
        "question_id INTEGER NOT NULL, mastered BOOLEAN NOT NULL DEFAULT 0, "
        "occurrence_seq INTEGER NOT NULL DEFAULT 0)"
    )
    connection.exec_driver_sql(
        "INSERT INTO review_schedules "
        "(id, user_id, question_id, mastered, occurrence_seq) VALUES "
        "(1, 1, 101, 1, 0), "
        "(2, 1, 102, 1, 0), "
        "(3, 1, 103, 0, 0), "
        "(4, 1, 104, 1, 0), "
        "(5, 2, 101, 1, 0)"
    )
    if not wrong_questions:
        return
    connection.exec_driver_sql(
        "CREATE TABLE wrong_questions ("
        "id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, "
        "question_id INTEGER NOT NULL, mastered BOOLEAN NOT NULL DEFAULT 0, "
        "mastered_at DATETIME)"
    )
    connection.exec_driver_sql(
        "INSERT INTO wrong_questions "
        "(id, user_id, question_id, mastered, mastered_at) VALUES "
        "(11, 1, 101, 1, '2026-01-02 03:04:05'), "
        "(13, 1, 103, 1, '2026-01-03 04:05:06'), "
        "(14, 1, 104, 1, NULL)"
    )


def _v41_schedules(connection):
    return connection.exec_driver_sql(
        "SELECT id, mastered, mastered_at FROM review_schedules ORDER BY id"
    ).fetchall()


def _v41_schedule_identity(connection):
    return connection.exec_driver_sql(
        "SELECT id, mastered FROM review_schedules ORDER BY id"
    ).fetchall()


def _v41_wrong_questions(connection):
    return connection.exec_driver_sql(
        "SELECT id, user_id, question_id, mastered, mastered_at "
        "FROM wrong_questions ORDER BY id"
    ).fetchall()


def _review_schedule_columns(connection) -> set[str]:
    return {
        row[1]
        for row in connection.exec_driver_sql(
            "PRAGMA table_info(review_schedules)"
        ).fetchall()
    }


def test_v41_backfills_linked_mastery_and_loses_orphan_timestamp_on_downgrade():
    engine = sa.create_engine("sqlite:///:memory:")
    with engine.begin() as connection:
        _seed_v41_tables(connection)
        module = migration(connection, "v41_review_schedule_mastered_at.py")
        before_wrong_questions = _v41_wrong_questions(connection)

        module.upgrade()

        assert _v41_schedules(connection) == [
            (1, 1, "2026-01-02 03:04:05"),  # linked mastered wrong question
            (2, 1, None),  # orphan mastered schedule has no wrong question row
            (3, 0, None),  # unmastered schedule is not backfilled
            (4, 1, None),  # linked wrong question has no mastered_at
            (5, 1, None),  # same question id belongs to a different user
        ]
        assert _v41_wrong_questions(connection) == before_wrong_questions

        module.downgrade()

        assert "mastered_at" not in _review_schedule_columns(connection)
        assert _v41_schedule_identity(connection) == [
            (1, 1),
            (2, 1),
            (3, 0),
            (4, 1),
            (5, 1),
        ]
        assert _v41_wrong_questions(connection) == before_wrong_questions

        module.upgrade()

        # The linked row is rebuilt from wrong_questions.mastered_at; the
        # orphan's timestamp was only stored in the dropped column and stays
        # NULL, matching the documented irreversible downgrade behavior.
        assert _v41_schedules(connection) == [
            (1, 1, "2026-01-02 03:04:05"),
            (2, 1, None),
            (3, 0, None),
            (4, 1, None),
            (5, 1, None),
        ]
        assert _v41_wrong_questions(connection) == before_wrong_questions
    engine.dispose()


def test_v41_upgrade_without_wrong_questions_table_keeps_mastered_at_null():
    engine = sa.create_engine("sqlite:///:memory:")
    with engine.begin() as connection:
        _seed_v41_tables(connection, wrong_questions=False)
        module = migration(connection, "v41_review_schedule_mastered_at.py")

        module.upgrade()

        assert _v41_schedules(connection) == [
            (1, 1, None),
            (2, 1, None),
            (3, 0, None),
            (4, 1, None),
            (5, 1, None),
        ]

        module.downgrade()
        assert "mastered_at" not in _review_schedule_columns(connection)

        module.upgrade()
        assert all(row[2] is None for row in _v41_schedules(connection))
    engine.dispose()
