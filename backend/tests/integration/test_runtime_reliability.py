"""Owned Redis processes and PostgreSQL enforce the runtime contracts."""

from __future__ import annotations

import asyncio
import json
import os
import sys
import time
from datetime import timedelta
from types import SimpleNamespace

import asyncpg
import pytest
from redis.asyncio import Redis
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

import app.models  # noqa: F401 - register all tables for the private PostgreSQL test
from app.core import ai_shared_admission as admission
from app.core.ai_runtime_guard import AIResourceRejectedError
from app.core.cache import CacheClient
from app.core.config import settings
from app.core.database import Base
from app.core.database_policy import postgres_server_settings
from app.core.resource_guard import ResourceGuard
from app.core.time_utils import utcnow
from app.models.admin import QuestionVersion, Subject
from app.models.ai_chat import AiChat
from app.models.error_diagnosis import WrongQuestionErrorDiagnosis
from app.models.question import Question
from app.models.task_outbox import TaskOutbox
from app.models.user import User
from app.models.wrong_question import WrongQuestion
from app.services import error_diagnosis_claim, error_diagnosis_service, outbox_service
from app.services.error_diagnosis_claim import diagnosis_claim_key
from app.services.task_queue_service import DurableTaskQueue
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


async def _seed_ai_diagnosis(factory) -> None:
    async with factory() as db:
        db.add_all(
            [
                User(id=1, openid="pg-ai-idempotency"),
                Subject(id=1, code="pg-ai", name="PG AI", path="pg-ai"),
            ]
        )
        await db.flush()
        db.add(
            Question(
                id=1,
                subject_id=1,
                content={"text": "synthetic"},
                options={"A": "A"},
                answer="A",
                review_status="approved",
                is_active=True,
            )
        )
        await db.flush()
        db.add(
            QuestionVersion(
                id=1,
                question_id=1,
                version=1,
                subject_id=1,
                content={"text": "synthetic"},
                options={"A": "A"},
                answer="A",
                difficulty=3,
            )
        )
        await db.flush()
        db.add(
            WrongQuestion(
                id=1,
                user_id=1,
                question_id=1,
                question_version_id=1,
                wrong_answer="B",
                is_active=True,
            )
        )
        await db.flush()
        db.add(
            WrongQuestionErrorDiagnosis(
                id=1,
                user_id=1,
                wrong_question_id=1,
                question_id=1,
                question_version_id=1,
                source_context="practice",
                occurred_at=utcnow(),
                ai_status="pending",
                classification_version=1,
            )
        )
        await db.commit()


def _ai_response(primary_type: str, tokens: int) -> dict:
    return {
        "content": json.dumps(
            {
                "primary_type": primary_type,
                "secondary_types": [],
                "confidence": 0.8,
                "reason": "evidence",
            }
        ),
        "tokens_used": tokens,
        "model": "stub",
        "duration_ms": 5,
    }


async def _real_redis_cache(monkeypatch, server):
    monkeypatch.setattr(settings, "REDIS_URL", server.url)
    cache_client = CacheClient()
    assert cache_client._enabled
    assert await cache_client._ensure_client() is not None
    monkeypatch.setattr(error_diagnosis_claim, "cache", cache_client)
    return cache_client


def _install_ai_budget_stubs(monkeypatch):
    counts = {"llm": 0, "reserve": 0, "settle": 0, "cancel": 0}

    async def reserve_token_budget(*_args, **_kwargs):
        counts["reserve"] += 1
        return SimpleNamespace(active=True, rpm_limit=None)

    async def settle_token_reservation(reservation, _tokens):
        counts["settle"] += 1
        reservation.active = False

    async def cancel_token_reservation(reservation):
        counts["cancel"] += 1
        reservation.active = False

    monkeypatch.setattr(
        error_diagnosis_service, "reserve_token_budget", reserve_token_budget
    )
    monkeypatch.setattr(
        error_diagnosis_service,
        "settle_token_reservation",
        settle_token_reservation,
    )
    monkeypatch.setattr(
        error_diagnosis_service,
        "cancel_token_reservation",
        cancel_token_reservation,
    )
    return counts


async def _close_owned_clients(*clients) -> None:
    for client in clients:
        if client is None:
            continue
        raw = getattr(client, "_client", None)
        if raw is not None:
            await raw.aclose()


async def test_postgres_slow_diagnosis_releases_row_lock_for_confirm_and_retry(
    monkeypatch,
):
    monkeypatch.setattr(settings, "DB_LOCK_TIMEOUT_MS", 3000)
    monkeypatch.setattr(settings, "DB_STATEMENT_TIMEOUT_WEB_MS", 15000)
    pg = OwnedPostgres()
    pg.start()
    redis_server = OwnedRedis()
    redis_server.start()
    worker_engine = web_engine = None
    cache_client = None
    try:
        bootstrap = await postgres_connection(pg)
        await bootstrap.close()
        worker_engine = create_async_engine(
            pg.url,
            echo=False,
            connect_args={
                "server_settings": postgres_server_settings(settings, "worker")
            },
        )
        web_engine = create_async_engine(
            pg.url,
            echo=False,
            connect_args={
                "server_settings": postgres_server_settings(settings, "web")
            },
        )
        async with web_engine.connect() as connection:
            assert await connection.scalar(text("SHOW lock_timeout")) in {
                "3s",
                "3000ms",
            }
        async with worker_engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        worker_factory = async_sessionmaker(
            worker_engine, class_=AsyncSession, expire_on_commit=False
        )
        web_factory = async_sessionmaker(
            web_engine, class_=AsyncSession, expire_on_commit=False
        )
        await _seed_ai_diagnosis(worker_factory)
        cache_client = await _real_redis_cache(monkeypatch, redis_server)
        counts = _install_ai_budget_stubs(monkeypatch)
        entered = asyncio.Event()
        release = asyncio.Event()
        responses = [
            _ai_response("memory_error", 100),
            _ai_response("reasoning_error", 120),
        ]

        async def chat_with_db_model(*_args, **_kwargs):
            counts["llm"] += 1
            index = counts["llm"] - 1
            assert index < len(responses)
            if index == 0:
                entered.set()
                await release.wait()
            return responses[index]

        monkeypatch.setattr(
            error_diagnosis_service, "chat_with_db_model", chat_with_db_model
        )

        async def run_generate(version):
            async with worker_factory() as db:
                return await error_diagnosis_service.generate_ai_suggestion(
                    db,
                    user_id=1,
                    diagnosis_id=1,
                    expected_classification_version=version,
                )

        first = asyncio.create_task(run_generate(1))
        await asyncio.wait_for(entered.wait(), 10)
        entered_at = time.monotonic()

        control = await postgres_connection(pg)
        try:
            idle_in_transaction = await control.fetchval(
                "SELECT count(*) FROM pg_stat_activity "
                "WHERE datname = current_database() "
                "AND state LIKE 'idle in transaction%'"
            )
        finally:
            await control.close()
        assert idle_in_transaction == 0

        started = time.monotonic()
        async with web_factory() as db:
            confirmed = await error_diagnosis_service.confirm_diagnosis(
                db,
                user_id=1,
                wrong_question_id=1,
                primary_type="memory_error",
                diagnosis_id=1,
            )
        async with web_factory() as db:
            retried, queued = await error_diagnosis_service.request_ai_suggestion(
                db, user_id=1, wrong_question_id=1
            )
        elapsed = time.monotonic() - started
        assert confirmed is not None
        assert confirmed.user_primary_type == "memory_error"
        assert retried is not None
        assert retried.classification_version == 2
        assert retried.ai_status == "pending"
        assert queued is True
        assert elapsed < 2.0

        remaining = 3.5 - (time.monotonic() - entered_at)
        if remaining > 0:
            await asyncio.sleep(remaining)
        release.set()
        first_result = await asyncio.wait_for(first, 10)
        assert first_result == {"processed": False, "stale": True}

        async with web_factory() as db:
            row = await db.get(WrongQuestionErrorDiagnosis, 1)
            assert row is not None
            assert row.classification_version == 2
            assert row.ai_status == "pending"
            assert row.ai_primary_type is None
            assert row.user_primary_type == "memory_error"
            chats = list((await db.scalars(select(AiChat))).all())
            assert len(chats) == 1
            assert chats[0].tokens_used == 100
            assert chats[0].context_snapshot["classification_version"] == 1

        second_result = await run_generate(2)
        assert second_result == {
            "processed": True,
            "suggested": True,
            "primary_type": "reasoning_error",
        }
        third_result = await run_generate(2)
        assert third_result["duplicate"] is True
        assert counts == {"llm": 2, "reserve": 2, "settle": 2, "cancel": 0}
        async with web_factory() as db:
            row = await db.get(WrongQuestionErrorDiagnosis, 1)
            assert row is not None
            assert row.ai_status == "suggested"
            assert row.ai_primary_type == "reasoning_error"
            assert row.user_primary_type == "memory_error"
            assert await db.scalar(select(func.count(AiChat.id))) == 2
        pg.record(
            "verified",
            scenario="slow-ai-releases-row-lock",
            elapsed=round(elapsed, 3),
            counts=counts,
        )
    finally:
        await _close_owned_clients(cache_client)
        if worker_engine is not None:
            await worker_engine.dispose()
        if web_engine is not None:
            await web_engine.dispose()
        redis_server.stop()
        pg.stop()


async def test_postgres_diagnosis_single_flight_and_lease_loss_recovery(
    monkeypatch,
):
    pg = OwnedPostgres()
    pg.start()
    redis_server = OwnedRedis()
    redis_server.start()
    engine = None
    cache_client = None
    redis_client = None
    try:
        bootstrap = await postgres_connection(pg)
        await bootstrap.close()
        engine = create_async_engine(pg.url, echo=False)
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        factory = async_sessionmaker(
            engine, class_=AsyncSession, expire_on_commit=False
        )
        await _seed_ai_diagnosis(factory)
        cache_client = await _real_redis_cache(monkeypatch, redis_server)
        redis_client = Redis.from_url(redis_server.url, decode_responses=True)
        counts = _install_ai_budget_stubs(monkeypatch)
        first_entered = asyncio.Event()
        first_release = asyncio.Event()
        second_entered = asyncio.Event()
        second_release = asyncio.Event()
        responses = [
            _ai_response("memory_error", 100),
            _ai_response("reasoning_error", 120),
        ]

        async def chat_with_db_model(*_args, **_kwargs):
            counts["llm"] += 1
            index = counts["llm"] - 1
            assert index < len(responses)
            if index == 0:
                first_entered.set()
                await first_release.wait()
            else:
                second_entered.set()
                await second_release.wait()
            return responses[index]

        monkeypatch.setattr(
            error_diagnosis_service, "chat_with_db_model", chat_with_db_model
        )

        async def run_generate():
            async with factory() as db:
                return await error_diagnosis_service.generate_ai_suggestion(
                    db,
                    user_id=1,
                    diagnosis_id=1,
                    expected_classification_version=1,
                )

        claim_key = diagnosis_claim_key(1, 1, 1)
        first = asyncio.create_task(run_generate())
        await asyncio.wait_for(first_entered.wait(), 10)
        token_one = await redis_client.get(claim_key)
        assert token_one

        second = asyncio.create_task(run_generate())
        await asyncio.sleep(0.5)
        assert counts["llm"] == 1
        assert second.done() is False

        # Simulate the first worker crashing after the provider call: its
        # 45s lease expires and the waiting worker re-claims the same version.
        await redis_client.delete(claim_key)
        await asyncio.wait_for(second_entered.wait(), 10)
        token_two = await redis_client.get(claim_key)
        assert token_two and token_two != token_one

        first_release.set()
        with pytest.raises(AIResourceRejectedError) as lost:
            await asyncio.wait_for(first, 10)
        assert lost.value.reason == "ai_claim_lost"
        assert await redis_client.get(claim_key) == token_two
        async with factory() as db:
            row = await db.get(WrongQuestionErrorDiagnosis, 1)
            assert row is not None
            assert row.ai_status == "pending"
            assert row.classification_version == 1
            assert await db.scalar(select(func.count(AiChat.id))) == 1

        second_release.set()
        second_result = await asyncio.wait_for(second, 10)
        assert second_result == {
            "processed": True,
            "suggested": True,
            "primary_type": "reasoning_error",
        }
        assert counts == {"llm": 2, "reserve": 2, "settle": 2, "cancel": 0}
        async with factory() as db:
            row = await db.get(WrongQuestionErrorDiagnosis, 1)
            assert row is not None
            assert row.ai_status == "suggested"
            assert row.ai_primary_type == "reasoning_error"
            chats = list((await db.scalars(select(AiChat))).all())
            assert sorted(chat.tokens_used for chat in chats) == [100, 120]

        third_result = await run_generate()
        assert third_result["duplicate"] is True
        assert counts == {"llm": 2, "reserve": 2, "settle": 2, "cancel": 0}
        async with factory() as db:
            assert await db.scalar(select(func.count(AiChat.id))) == 2
        pg.record(
            "verified",
            scenario="ai-single-flight-lease-loss",
            counts=counts,
        )
    finally:
        if redis_client is not None:
            await redis_client.aclose()
        await _close_owned_clients(cache_client)
        if engine is not None:
            await engine.dispose()
        redis_server.stop()
        pg.stop()


async def test_postgres_admin_retry_preserves_active_outbox_lease(monkeypatch):
    # DurableTaskQueue re-reads the deployment profile from the process
    # environment, so APP_ENV and DEPLOYMENT_PROFILE must move together here.
    # Patching only Settings leaves the CI step env (test/local_import) in
    # place and profile detection fails closed on the mixed pair.
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("DEPLOYMENT_PROFILE", "cloud_api")
    monkeypatch.setattr(settings, "APP_ENV", "production")
    monkeypatch.setattr(settings, "DEPLOYMENT_PROFILE", "cloud_api")
    monkeypatch.setattr(settings, "DEPLOY_PROFILE", "")
    monkeypatch.setattr(settings, "ALLOW_IN_MEMORY_TASK_QUEUE", True)
    pg = OwnedPostgres()
    pg.start()
    redis_server = OwnedRedis()
    redis_server.start()
    engine = None
    queue = None
    try:
        bootstrap = await postgres_connection(pg)
        await bootstrap.close()
        engine = create_async_engine(pg.url, echo=False)
        async with engine.begin() as connection:
            await connection.run_sync(TaskOutbox.__table__.create)
        factory = async_sessionmaker(
            engine, class_=AsyncSession, expire_on_commit=False
        )
        queue = DurableTaskQueue(redis_url=redis_server.url)
        enqueued = await queue.enqueue_v2(
            "owned_recovery", {"synthetic": True}, task_id="admin-retry-task"
        )
        assert enqueued.accepted
        task = await queue.dequeue_v2("owned_recovery", lease_sec=60)
        assert task is not None and task.task_id == "admin-retry-task"
        assert await queue.fail_v2(task, "synthetic dead", force_dead=True) == 1
        dead_state = await queue.get_task_v2("admin-retry-task")
        assert dead_state is not None and dead_state["status"] == "dead"

        now = utcnow()
        async with factory() as db:
            db.add_all(
                [
                    TaskOutbox(
                        task_id="admin-retry-task",
                        task_type="owned_recovery",
                        payload={"synthetic": True},
                        schema_version=2,
                        status="leased",
                        lease_token="lease-active",
                        lease_expires_at=now + timedelta(minutes=5),
                        created_at=now,
                        updated_at=now,
                    ),
                    TaskOutbox(
                        task_id="expired-lease",
                        task_type="owned_recovery",
                        payload={"synthetic": True},
                        schema_version=2,
                        status="leased",
                        lease_token="lease-expired",
                        lease_expires_at=now - timedelta(minutes=1),
                        created_at=now,
                        updated_at=now,
                    ),
                    TaskOutbox(
                        task_id="pending-outbox",
                        task_type="owned_recovery",
                        payload={"synthetic": True},
                        schema_version=2,
                        status="pending",
                        created_at=now,
                        updated_at=now,
                    ),
                ]
            )
            await db.commit()

        assert await queue.retry_from_dead_v2(
            "owned_recovery", "admin-retry-task"
        ) is True
        async with factory() as db:
            assert await outbox_service.mark_outbox_published_for_task(
                db, "admin-retry-task"
            ) == 0
        async with factory() as db:
            assert await outbox_service.mark_outbox_published_for_task(
                db, "expired-lease"
            ) == 1
        async with factory() as db:
            assert await outbox_service.mark_outbox_published_for_task(
                db, "pending-outbox"
            ) == 1

        async with factory() as db:
            active = await db.scalar(
                select(TaskOutbox).where(TaskOutbox.task_id == "admin-retry-task")
            )
            assert active is not None
            assert active.status == "leased"
            assert active.lease_token == "lease-active"
            assert active.lease_expires_at is not None
            assert await outbox_service.mark_published(
                db, active.id, active.task_id, "lease-active"
            ) is True

        async with factory() as db:
            rows = {
                row.task_id: row
                for row in (await db.scalars(select(TaskOutbox))).all()
            }
            for task_id in ("admin-retry-task", "expired-lease", "pending-outbox"):
                assert rows[task_id].status == "published"
                assert rows[task_id].lease_token is None

        reclaimed = await queue.dequeue_v2("owned_recovery", lease_sec=60)
        assert reclaimed is not None and reclaimed.task_id == "admin-retry-task"
        assert await queue.complete_v2(reclaimed) == 1
        pg.record(
            "verified",
            scenario="admin-retry-preserves-active-outbox-lease",
            outbox_states={
                task_id: row.status for task_id, row in rows.items()
            },
        )
    finally:
        if queue is not None:
            await queue.close()
        if engine is not None:
            await engine.dispose()
        redis_server.stop()
        pg.stop()
