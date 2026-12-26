"""Owned Redis processes and PostgreSQL enforce the runtime contracts."""

from __future__ import annotations

import asyncio
import os
import sys
import time

import asyncpg
import pytest
from app.core import ai_shared_admission as admission
from app.core.config import settings
from app.core.database_policy import postgres_server_settings
from app.core.resource_guard import ResourceGuard
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import create_async_engine
from tests.integration.owned_postgres import OwnedPostgres
from tests.integration.owned_redis import OwnedRedis

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

CHILD = """
import asyncio
import sys
import time
from app.core.ai_shared_admission import acquire_shared_ai_lease
from app.core.resource_guard import ResourceGuard
async def run():
    lease = await acquire_shared_ai_lease('https://owned.example', time.monotonic() + 20)
    print('ready', flush=True)
    await asyncio.to_thread(sys.stdin.readline)
    await lease.close()
    await ResourceGuard._close_redis_pool()
asyncio.run(run())
"""


async def test_real_processes_share_capacity_and_redis_script_cache(monkeypatch):
    server = OwnedRedis()
    server.start()
    child = None
    guard = ResourceGuard()
    monkeypatch.setattr(admission, "resource_guard", guard)
    for name, value in {
        "APP_ENV": "production",
        "REDIS_URL": server.url,
        "PROCESS_ROLE": "web",
        "AI_GLOBAL_MAX_CONCURRENCY": 1,
        "AI_INTERACTIVE_RESERVED_SLOTS": 0,
        "AI_QUEUE_WAIT_TIMEOUT_SEC": 0.1,
    }.items():
        monkeypatch.setattr(settings, name, value)
    environment = {
        **os.environ,
        "APP_ENV": "production",
        "DEPLOYMENT_PROFILE": "cloud_api",
        "DATABASE_URL": "sqlite+aiosqlite:///:memory:",
        "REDIS_URL": server.url,
        "AI_GLOBAL_MAX_CONCURRENCY": "1",
        "AI_INTERACTIVE_RESERVED_SLOTS": "0",
        "AI_QUEUE_WAIT_TIMEOUT_SEC": "1",
        "PROCESS_ROLE": "web",
    }
    try:
        await ResourceGuard._close_redis_pool()
        child = await asyncio.create_subprocess_exec(
            sys.executable,
            "-c",
            CHILD,
            env=environment,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        assert await asyncio.wait_for(child.stdout.readline(), 10) == b"ready\n"
        with pytest.raises(admission.SharedAdmissionRejectedError):
            await admission.acquire_shared_ai_lease(
                "https://owned.example", time.monotonic() + 2
            )
        child.stdin.write(b"release\n")
        await child.stdin.drain()
        _, error = await asyncio.wait_for(child.communicate(), 5)
        assert child.returncode == 0, error.decode()
        lease = await admission.acquire_shared_ai_lease(
            "https://owned.example", time.monotonic() + 2
        )
        client = await guard._get_redis_client()
        try:
            await client.script_flush()
        finally:
            await client.aclose()
        await lease.close()
        replacement = await admission.acquire_shared_ai_lease(
            "https://owned.example", time.monotonic() + 2
        )
        await replacement.close()
        server.crash()
        with pytest.raises(admission.SharedAdmissionRejectedError):
            await admission.acquire_shared_ai_lease(
                "https://owned.example", time.monotonic() + 2
            )
        server.start()
        recovered = await admission.acquire_shared_ai_lease(
            "https://owned.example", time.monotonic() + 2
        )
        await recovered.close()
    finally:
        if child is not None and child.returncode is None:
            child.kill()
            await child.communicate()
        await ResourceGuard._close_redis_pool()
        server.stop()


async def postgres_connection(server):
    deadline = time.monotonic() + 10
    while True:
        try:
            return await asyncpg.connect(
                host=str(server.socket),
                port=5432,
                user="owned_worker",
                database="postgres",
            )
        except (OSError, asyncpg.CannotConnectNowError):
            if time.monotonic() >= deadline:
                raise
            await asyncio.sleep(0.05)


async def test_postgres_enforces_role_timeouts_and_pool_recovers(monkeypatch):
    server = OwnedPostgres()
    server.start()
    control = None
    engine = None
    try:
        control = await postgres_connection(server)
        monkeypatch.setattr(settings, "DB_STATEMENT_TIMEOUT_WEB_MS", 80)
        monkeypatch.setattr(settings, "DB_LOCK_TIMEOUT_MS", 30)
        monkeypatch.setattr(settings, "DB_IDLE_TRANSACTION_TIMEOUT_MS", 120)
        engine = create_async_engine(
            server.url,
            pool_size=1,
            max_overflow=0,
            pool_pre_ping=True,
            connect_args={"server_settings": postgres_server_settings(settings, "web")},
        )
        async with engine.connect() as connection:
            values = (
                await connection.execute(
                    text(
                        "SELECT current_setting('statement_timeout'), current_setting('lock_timeout'), "
                        "current_setting('idle_in_transaction_session_timeout')"
                    )
                )
            ).one()
            assert tuple(values) == ("80ms", "30ms", "120ms")
            await connection.rollback()
            with pytest.raises(DBAPIError) as timeout:
                await connection.execute(text("SELECT pg_sleep(1)"))
            assert "statement timeout" in str(timeout.value)
            await connection.rollback()
            assert await connection.scalar(text("SELECT 1")) == 1
        await control.execute("CREATE TABLE runtime_lock_test (value int)")
        transaction = control.transaction()
        await transaction.start()
        await control.execute("LOCK TABLE runtime_lock_test IN ACCESS EXCLUSIVE MODE")
        try:
            async with engine.connect() as connection:
                with pytest.raises(DBAPIError) as timeout:
                    await connection.execute(text("SELECT * FROM runtime_lock_test"))
                assert "lock timeout" in str(timeout.value)
        finally:
            await transaction.rollback()
        async with engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
            await asyncio.sleep(0.2)
            with pytest.raises(DBAPIError):
                await connection.execute(text("SELECT 1"))
        async with engine.connect() as connection:
            assert await connection.scalar(text("SELECT 1")) == 1
        from app.cli.runtime_reliability import check_database
        from app.core import database

        monkeypatch.setattr(database, "engine", engine)
        monkeypatch.setattr(settings, "PROCESS_ROLE", "web")
        monkeypatch.setattr(settings, "GUNICORN_WORKERS", 1)
        monkeypatch.setattr(settings, "DB_CONNECTION_RESERVE", 3)
        monkeypatch.setattr(settings, "MAX_CONNECTIONS", 20)
        result = await check_database()
        assert result["ok"] and result["timeouts_match"], result
    finally:
        if engine is not None:
            await engine.dispose()
        if control is not None:
            await control.close()
        server.stop()
