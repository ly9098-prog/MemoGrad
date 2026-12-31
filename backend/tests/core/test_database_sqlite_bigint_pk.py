"""SQLite startup repairs for legacy BIGINT primary keys."""

from __future__ import annotations

import pytest
from sqlalchemy import event, inspect
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

import app.models  # noqa: F401 - register the complete ORM metadata
from app.core.database import (
    _repair_sqlite_admin_bigint_pk,
    _repair_sqlite_schema_before_create,
)
from app.models.task_outbox import TaskOutbox


@pytest.mark.asyncio
async def test_task_outbox_legacy_bigint_pk_is_rebuilt_as_sqlite_rowid(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'legacy.db'}")
    try:
        async with engine.begin() as connection:
            await connection.exec_driver_sql(
                """
                CREATE TABLE task_outbox (
                    id BIGINT NOT NULL,
                    task_id VARCHAR(64) NOT NULL,
                    task_type VARCHAR(32) NOT NULL,
                    owner_user_id INTEGER,
                    payload JSON NOT NULL,
                    schema_version INTEGER NOT NULL DEFAULT 1,
                    status VARCHAR(16) NOT NULL DEFAULT 'pending',
                    lease_token VARCHAR(64),
                    lease_expires_at DATETIME,
                    published_at DATETIME,
                    retry_count INTEGER NOT NULL DEFAULT 0,
                    error_message TEXT,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    CONSTRAINT uq_task_outbox_task_id UNIQUE (task_id)
                )
                """
            )
            await connection.exec_driver_sql(
                "INSERT INTO task_outbox (id, task_id, task_type, payload) "
                "VALUES (7, 'legacy-task', 'answer_projection', '{}')"
            )
            await _repair_sqlite_admin_bigint_pk(connection)
            column_type = await connection.run_sync(
                lambda sync_connection: next(
                    column["type"]
                    for column in inspect(sync_connection).get_columns("task_outbox")
                    if column["name"] == "id"
                )
            )
            assert column_type.__class__.__name__.upper() == "INTEGER"
            assert (
                await connection.exec_driver_sql(
                    "SELECT name FROM sqlite_master WHERE name LIKE '%__old_pk'"
                )
            ).fetchall() == []

        await _repair_sqlite_schema_before_create(engine)
        await _repair_sqlite_schema_before_create(engine)
        async with engine.connect() as connection:
            assert (
                await connection.exec_driver_sql(
                    "SELECT id, task_id FROM task_outbox ORDER BY id"
                )
            ).fetchall() == [(7, "legacy-task")]
            constraints = await connection.run_sync(
                lambda sync_connection: inspect(sync_connection).get_unique_constraints(
                    "task_outbox"
                )
            )
            assert any(
                constraint["column_names"] == ["task_id"] for constraint in constraints
            )

        factory = async_sessionmaker(engine, expire_on_commit=False)
        async with factory() as session:
            outbox = TaskOutbox(
                task_id="new-task",
                task_type="answer_projection",
                payload={},
                status="pending",
            )
            session.add(outbox)
            await session.commit()
            assert outbox.id == 8
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_question_version_bigint_pk_rebuild_preserves_dependent_fks(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'legacy.db'}")
    try:
        async with engine.begin() as connection:
            await connection.exec_driver_sql(
                "CREATE TABLE admin_users (id INTEGER PRIMARY KEY)"
            )
            await connection.exec_driver_sql(
                """
                CREATE TABLE question_versions (
                    id BIGINT NOT NULL,
                    question_id INTEGER NOT NULL,
                    version INTEGER NOT NULL,
                    content JSON NOT NULL,
                    answer TEXT NOT NULL,
                    difficulty SMALLINT NOT NULL,
                    change_source VARCHAR(32) NOT NULL,
                    PRIMARY KEY (id)
                )
                """
            )
            await connection.exec_driver_sql(
                """
                CREATE TABLE review_records (
                    id INTEGER PRIMARY KEY,
                    question_version_id BIGINT NOT NULL,
                    FOREIGN KEY(question_version_id)
                        REFERENCES question_versions (id)
                )
                """
            )
            await connection.exec_driver_sql(
                "INSERT INTO question_versions "
                "(id, question_id, version, content, answer, difficulty, change_source) "
                "VALUES (7, 3, 1, '{}', 'A', 3, 'legacy')"
            )
            await connection.exec_driver_sql(
                "INSERT INTO review_records (id, question_version_id) VALUES (1, 7)"
            )
            await connection.exec_driver_sql(
                "CREATE UNIQUE INDEX uq_review_revision ON review_records(question_version_id)"
            )

        await _repair_sqlite_schema_before_create(engine)
        await _repair_sqlite_schema_before_create(engine)

        async with engine.begin() as connection:
            id_type = await connection.run_sync(
                lambda sync_connection: next(
                    column["type"]
                    for column in inspect(sync_connection).get_columns(
                        "question_versions"
                    )
                    if column["name"] == "id"
                )
            )
            assert id_type.__class__.__name__.upper() == "INTEGER"
            assert (
                await connection.exec_driver_sql(
                    "SELECT name FROM sqlite_master WHERE name LIKE '%__old_pk'"
                )
            ).fetchall() == []
            await connection.exec_driver_sql(
                "INSERT INTO question_versions "
                "(id, question_id, version, content, answer, difficulty, change_source) "
                "VALUES (8, 3, 2, '{}', 'A', 3, 'legacy')"
            )
            await connection.exec_driver_sql(
                "INSERT INTO review_records (id, question_version_id) VALUES (2, 8)"
            )
            assert (
                await connection.exec_driver_sql("PRAGMA foreign_key_check")
            ).fetchall() == []
            assert (
                await connection.exec_driver_sql(
                    "SELECT name FROM sqlite_master WHERE type='index' AND name='uq_review_revision'"
                )
            ).scalar_one() == "uq_review_revision"
            assert (
                await connection.exec_driver_sql(
                    "SELECT id, question_version_id FROM review_records ORDER BY id"
                )
            ).fetchall() == [(1, 7), (2, 8)]
    finally:
        await engine.dispose()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "foreign_target", ["question_versions__old_pk", "question_versions"]
)
async def test_legacy_question_version_fk_rename_is_repaired(tmp_path, foreign_target):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'legacy.db'}")
    try:
        async with engine.begin() as connection:
            await connection.exec_driver_sql(
                "CREATE TABLE question_versions ("
                "id INTEGER PRIMARY KEY, question_id INTEGER NOT NULL)"
            )
            await connection.exec_driver_sql(
                "CREATE TABLE question_versions__old_pk ("
                "id BIGINT PRIMARY KEY, question_id INTEGER NOT NULL)"
            )
            await connection.exec_driver_sql(
                f"""
                CREATE TABLE review_records (
                    id INTEGER PRIMARY KEY CHECK (id > 0),
                    question_version_id BIGINT NOT NULL,
                    UNIQUE(question_version_id),
                    FOREIGN KEY(question_version_id)
                        REFERENCES "{foreign_target}" (id)
                )
                """
            )
            await connection.exec_driver_sql(
                "CREATE INDEX ix_backup_question ON question_versions__old_pk(question_id)"
            )
            await connection.exec_driver_sql(
                "INSERT INTO question_versions (id, question_id) VALUES (7, 3)"
            )
            await connection.exec_driver_sql(
                "INSERT INTO question_versions__old_pk (id, question_id) VALUES (7, 3)"
            )
            await connection.exec_driver_sql(
                "INSERT INTO review_records (id, question_version_id) VALUES (1, 7)"
            )

        await _repair_sqlite_schema_before_create(engine)
        await _repair_sqlite_schema_before_create(engine)

        async with engine.begin() as connection:
            record_ddl = (
                await connection.exec_driver_sql(
                    "SELECT sql FROM sqlite_master WHERE name = 'review_records'"
                )
            ).scalar_one()
            assert "question_versions__old_pk" not in record_ddl
            assert 'REFERENCES "question_versions"' in record_ddl
            assert (
                await connection.exec_driver_sql(
                    "SELECT name FROM sqlite_master WHERE name LIKE '%__old_pk'"
                )
            ).fetchall() == []
            await connection.exec_driver_sql(
                "INSERT INTO question_versions (id, question_id) VALUES (8, 3)"
            )
            await connection.exec_driver_sql(
                "INSERT INTO review_records (id, question_version_id) VALUES (2, 8)"
            )
            assert (
                await connection.exec_driver_sql("PRAGMA foreign_key_check")
            ).fetchall() == []
            assert (
                await connection.exec_driver_sql(
                    'PRAGMA foreign_key_list("review_records")'
                )
            ).fetchone()[2] == "question_versions"
            assert (
                await connection.exec_driver_sql(
                    "SELECT tbl_name FROM sqlite_master WHERE name='ix_backup_question'"
                )
            ).scalar_one() == "question_versions"
            constraints = await connection.run_sync(
                lambda conn: (
                    inspect(conn).get_unique_constraints("review_records"),
                    inspect(conn).get_check_constraints("review_records"),
                )
            )
            assert constraints[0][0]["column_names"] == ["question_version_id"]
            assert constraints[1][0]["sqltext"] == "id > 0"
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_repair_keeps_backup_and_rolls_back_when_source_data_is_missing(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'divergent.db'}")
    statements = []
    event.listen(
        engine.sync_engine,
        "before_cursor_execute",
        lambda conn, cursor, statement, params, context, many: statements.append(
            statement
        ),
    )
    try:
        async with engine.begin() as connection:
            await connection.exec_driver_sql(
                "CREATE TABLE question_versions(id INTEGER PRIMARY KEY)"
            )
            await connection.exec_driver_sql(
                "CREATE TABLE question_versions__old_pk(id BIGINT PRIMARY KEY)"
            )
            await connection.exec_driver_sql(
                "INSERT INTO question_versions__old_pk VALUES(7)"
            )
        with pytest.raises(RuntimeError, match="backup data differs"):
            await _repair_sqlite_schema_before_create(engine)
        async with engine.connect() as connection:
            assert (
                await connection.exec_driver_sql(
                    "SELECT id FROM question_versions__old_pk"
                )
            ).scalar_one() == 7
            assert (
                await connection.exec_driver_sql(
                    "SELECT COUNT(*) FROM question_versions"
                )
            ).scalar_one() == 0
            assert [
                statement
                for statement in statements
                if statement.startswith("PRAGMA foreign_keys")
            ] == ["PRAGMA foreign_keys=OFF", "PRAGMA foreign_keys=ON"]
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_repair_keeps_backup_when_legacy_index_conflicts(tmp_path):
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{tmp_path / 'index-conflict.db'}"
    )
    try:
        async with engine.begin() as connection:
            await connection.exec_driver_sql(
                "CREATE TABLE question_versions (id INTEGER PRIMARY KEY, question_id INTEGER)"
            )
            await connection.exec_driver_sql(
                "CREATE TABLE question_versions__old_pk (id BIGINT PRIMARY KEY, question_id INTEGER)"
            )
            await connection.exec_driver_sql(
                "INSERT INTO question_versions__old_pk VALUES (1, 7)"
            )
            await connection.exec_driver_sql(
                "CREATE UNIQUE INDEX ix_legacy ON question_versions__old_pk(question_id)"
            )
            await connection.exec_driver_sql(
                "INSERT INTO question_versions VALUES (1, 7)"
            )
            await connection.exec_driver_sql(
                "INSERT INTO question_versions VALUES (2, 7)"
            )
        with pytest.raises(Exception, match="UNIQUE"):
            await _repair_sqlite_schema_before_create(engine)
        async with engine.connect() as connection:
            assert (
                await connection.exec_driver_sql(
                    "SELECT COUNT(*) FROM sqlite_master WHERE name='question_versions__old_pk'"
                )
            ).scalar_one() == 1
    finally:
        await engine.dispose()
