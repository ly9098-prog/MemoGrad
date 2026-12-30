"""SQLite startup repairs for legacy BIGINT primary keys."""

from __future__ import annotations

import pytest
from sqlalchemy import inspect
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

import app.models  # noqa: F401 - register the complete ORM metadata
from app.core.database import _repair_sqlite_admin_bigint_pk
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
