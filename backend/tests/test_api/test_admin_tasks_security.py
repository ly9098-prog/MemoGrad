"""Admin task API: audit trail, payload redaction and query whitelisting.

Covers the administrator queue operations that mutate another user's task
(retry, cancel, outbox retry, scheduled run) and the read paths that used to
leak unredacted free text or a fencing-credential prefix.
"""

from __future__ import annotations

import hashlib
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.v1 import admin_tasks
from app.models.admin import AdminUser, AuditLog, Role
from app.models.task_outbox import TaskOutbox
from app.services import task_queue_service
from app.services.system_task_service import TaskRunOutcome

ADMIN = SimpleNamespace(id=7, username="operator", role_id=1)


@pytest.fixture
def patch_client(monkeypatch):
    def _apply(client):
        monkeypatch.setattr(
            admin_tasks, "_get_redis_client", AsyncMock(return_value=client)
        )
        return client

    return _apply


@pytest_asyncio.fixture
async def db_factory(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'audit.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(lambda sync: TaskOutbox.__table__.create(sync))
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    yield factory
    await engine.dispose()


@pytest.fixture
def audit(monkeypatch):
    mock = AsyncMock()
    monkeypatch.setattr(admin_tasks, "write_admin_audit", mock)
    return mock


@pytest_asyncio.fixture
async def audit_db(tmp_path):
    """Real SQLite carrying only the tables a genuine audit write touches.

    The mock-based cases prove the call happens; this fixture proves the row
    actually reaches ``audit_logs`` through ``write_admin_audit`` (operators,
    action and resource id intact), so a lost commit or a swapped session
    cannot pass unnoticed.
    """
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'audit-real.db'}")
    async with engine.begin() as connection:
        for table in (Role.__table__, AdminUser.__table__, AuditLog.__table__):
            await connection.run_sync(lambda sync, t=table: t.create(sync))
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    yield factory
    await engine.dispose()


def _hash(**fields) -> dict[str, str]:
    return {"data": json.dumps(fields), **fields}


# ── L2: free-text redaction ──


@pytest.mark.asyncio
async def test_inspect_task_redacts_unparsable_payload(patch_client):
    client = AsyncMock()
    client.hgetall = AsyncMock(
        return_value={
            "status": "dead",
            "data": json.dumps(
                {
                    "task_type": "import_pipeline",
                    "payload": "password=hunter2 token=abc123secret",
                }
            ),
        }
    )
    client.lpos = AsyncMock(return_value=None)
    client.zscore = AsyncMock(return_value=None)
    client.get = AsyncMock(return_value=None)
    patch_client(client)

    detail = await admin_tasks.inspect_task("t-raw", None)

    raw = detail.payload_summary["_raw_str"]
    assert "hunter2" not in raw
    assert "abc123secret" not in raw
    assert raw.count("<redacted>") == 2


@pytest.mark.asyncio
async def test_inspect_task_redacts_credentials_in_last_error(patch_client):
    client = AsyncMock()
    client.hgetall = AsyncMock(
        return_value={
            "status": "failed",
            "data": json.dumps({"task_type": "import_pipeline"}),
            "error": (
                "could not connect to postgresql://pguser:s3cretpw@db:5432/app "
                "using api_key=sk-live-123456"
            ),
        }
    )
    client.lpos = AsyncMock(return_value=None)
    client.zscore = AsyncMock(return_value=None)
    client.get = AsyncMock(return_value=None)
    patch_client(client)

    detail = await admin_tasks.inspect_task("t-err", None)

    assert "s3cretpw" not in detail.last_error
    assert "sk-live-123456" not in detail.last_error
    assert "<redacted>" in detail.last_error
    # The surrounding diagnostic context must survive redaction.
    assert "could not connect" in detail.last_error


@pytest.mark.parametrize(
    "secret_text, token",
    [
        ("Authorization: Bearer {token}", "eyJhbGciOiJIUzI1NiJ9.payload.signature"),
        ("authorization=Basic {token}", "dXNlcjpwYXNzd29yZA=="),
        ("Authorization: {token}", "eyJhbGciOiJIUzI1NiJ9.payload.signature"),
    ],
)
def test_redaction_covers_scheme_prefixed_tokens(secret_text, token):
    """The token itself must go, not just the ``Bearer``/``Basic`` scheme word.

    The first pattern used to match ``authorization`` and replace the scheme
    word with ``<redacted>``, which left the actual credential in the text and
    made the ``Bearer|Basic <token>`` rule unreachable.
    """
    redacted = admin_tasks._redact_secret_text(secret_text.format(token=token))

    assert token not in redacted
    assert "<redacted>" in redacted


def test_redaction_leaves_ordinary_diagnostics_alone():
    text = "token_count=5 job failed after 3 attempts"

    assert admin_tasks._redact_secret_text(text) == text


def test_redaction_accepts_the_prose_false_positive():
    """Documented trade-off, not a guarantee.

    ``varying token: abc123`` is ordinary prose, but a free-text redactor cannot
    tell it from ``token: abc123`` without weakening the rule for short secrets.
    Over-redacting only costs readability on the admin detail page, so the false
    positive is accepted deliberately; ``token_count=`` (no separator) is not
    affected because the rule requires ``:``/``=`` right after the key.
    """
    assert admin_tasks._redact_secret_text("varying token: abc123") == (
        "varying token: <redacted>"
    )


@pytest.mark.asyncio
async def test_inspect_task_keeps_bounded_error_length(patch_client):
    client = AsyncMock()
    client.hgetall = AsyncMock(
        return_value={
            "status": "failed",
            "data": json.dumps({"task_type": "import_pipeline"}),
            "error": "x" * 4000,
        }
    )
    client.lpos = AsyncMock(return_value=None)
    client.zscore = AsyncMock(return_value=None)
    client.get = AsyncMock(return_value=None)
    patch_client(client)

    detail = await admin_tasks.inspect_task("t-long", None)

    assert len(detail.last_error) == 1000


# ── L3: owner token fingerprint ──


@pytest.mark.asyncio
async def test_inspect_task_exposes_only_an_irreversible_owner_fingerprint(
    patch_client,
):
    owner_token = "a" * 32
    client = AsyncMock()
    client.hgetall = AsyncMock(
        return_value={
            "status": "processing",
            "owner_token": owner_token,
            "data": json.dumps({"task_type": "import_pipeline"}),
        }
    )
    client.lpos = AsyncMock(return_value=None)
    client.zscore = AsyncMock(return_value=None)
    client.get = AsyncMock(return_value="1")
    patch_client(client)

    detail = await admin_tasks.inspect_task("t-owner", None)

    assert (
        detail.owner_token_prefix
        == hashlib.sha256(owner_token.encode("utf-8")).hexdigest()[:8]
    )
    assert owner_token[:8] not in detail.model_dump_json()
    # Enough bits to correlate two sightings of the same worker, not enough to
    # reconstruct any part of the fencing credential.
    assert len(detail.owner_token_prefix) == 8


# ── L5: task_type query whitelist ──


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "task_type", ["taskq:v2:task", "import_pipelin", "*", "ready:import_pipeline"]
)
async def test_list_tasks_rejects_unknown_task_type(task_type):
    with pytest.raises(HTTPException) as exc:
        await admin_tasks.list_tasks(
            task_type=task_type,
            status=None,
            limit=50,
            offset=0,
            _=None,
        )

    assert exc.value.status_code == 422
    assert task_type in exc.value.detail


# ── M2: audit trail on every queue mutation ──


@pytest.fixture
def cancel_v2(monkeypatch):
    mock = AsyncMock(return_value=1)
    monkeypatch.setattr(task_queue_service.task_queue, "cancel_v2", mock)
    return mock


@pytest.mark.asyncio
async def test_cancel_writes_admin_audit(patch_client, cancel_v2, audit, db_factory):
    patch_client(
        AsyncMock(
            hgetall=AsyncMock(
                return_value=_hash(task_type="import_pipeline", status="pending")
            )
        )
    )

    async with db_factory() as db:
        result = await admin_tasks.cancel_task("t1", None, ADMIN, db)

    assert result.success is True
    audit.assert_awaited_once()
    args, kwargs = audit.await_args
    assert args[2] == "task.cancel"
    assert args[3] == "task"
    assert args[4] == "t1"
    assert kwargs["detail"] == {
        "task_type": "import_pipeline",
        "previous_status": "pending",
    }


@pytest.mark.asyncio
async def test_cancel_failure_writes_no_audit(
    patch_client, cancel_v2, audit, db_factory
):
    cancel_v2.return_value = 0
    patch_client(
        AsyncMock(hgetall=AsyncMock(return_value=_hash(task_type="import_pipeline")))
    )

    async with db_factory() as db:
        with pytest.raises(HTTPException):
            await admin_tasks.cancel_task("t1", None, ADMIN, db)

    audit.assert_not_awaited()


@pytest.mark.asyncio
async def test_cancel_audit_failure_does_not_fail_the_operation(
    patch_client, cancel_v2, audit, db_factory
):
    audit.side_effect = RuntimeError("audit store down")
    patch_client(
        AsyncMock(hgetall=AsyncMock(return_value=_hash(task_type="import_pipeline")))
    )

    async with db_factory() as db:
        result = await admin_tasks.cancel_task("t1", None, ADMIN, db)

    # The Redis transition already happened; reporting an error would invite a
    # duplicate cancel attempt.
    assert result.success is True
    cancel_v2.assert_awaited_once()


@pytest.mark.asyncio
async def test_retry_writes_admin_audit(patch_client, monkeypatch, audit, db_factory):
    monkeypatch.setattr(
        task_queue_service.task_queue,
        "retry_from_dead_v2",
        AsyncMock(return_value=True),
    )
    patch_client(
        AsyncMock(
            hgetall=AsyncMock(
                return_value=_hash(task_type="import_pipeline", status="dead")
            )
        )
    )

    async with db_factory() as db:
        result = await admin_tasks.retry_task("t1", None, ADMIN, db)

    assert result.success is True
    audit.assert_awaited_once()
    args, kwargs = audit.await_args
    assert args[2] == "task.retry"
    assert args[4] == "t1"
    assert kwargs["detail"] == {
        "task_type": "import_pipeline",
        "previous_status": "dead",
    }


@pytest.mark.asyncio
async def test_outbox_retry_writes_admin_audit(patch_client, audit, db_factory):
    patch_client(AsyncMock())
    async with db_factory() as db:
        db.add(
            TaskOutbox(
                task_id="t-out",
                task_type="answer_projection",
                payload={"practice_record_id": 1},
                schema_version=2,
                status="failed",
            )
        )
        await db.commit()
        row_id = (
            await db.execute(__import__("sqlalchemy").select(TaskOutbox.id))
        ).scalar_one()

    async with db_factory() as db:
        result = await admin_tasks.retry_outbox(row_id, None, ADMIN, db)

    assert result.success is True
    assert result.operation == "outbox_retry"
    audit.assert_awaited_once()
    args, kwargs = audit.await_args
    assert args[2] == "task.outbox_retry"
    assert args[3] == "task_outbox"
    assert args[4] == row_id
    assert kwargs["detail"] == {
        "task_id": "t-out",
        "task_type": "answer_projection",
    }


@pytest.mark.asyncio
async def test_scheduled_run_writes_admin_audit(monkeypatch, audit, db_factory):
    outcome = TaskRunOutcome(status="success", message="done")
    monkeypatch.setattr(
        "app.services.system_task_service.run_scheduled_task_now",
        AsyncMock(return_value=outcome),
    )

    async with db_factory() as db:
        result = await admin_tasks.run_scheduled_task("token_cleanup", None, ADMIN, db)

    assert result.success is True
    audit.assert_awaited_once()
    args, kwargs = audit.await_args
    assert args[2] == "task.scheduled_run"
    assert args[3] == "scheduled_task"
    assert args[4] == "token_cleanup"
    assert kwargs["detail"]["status"] == "success"
    assert kwargs["status"] == "success"
    assert kwargs["error_message"] is None


@pytest.mark.asyncio
async def test_scheduled_run_failure_is_audited_as_failed(monkeypatch, audit, db_factory):
    """``failed``/``skipped`` are return values, so the audit row must say so."""
    outcome = TaskRunOutcome(status="failed", message="backup target missing")
    monkeypatch.setattr(
        "app.services.system_task_service.run_scheduled_task_now",
        AsyncMock(return_value=outcome),
    )

    async with db_factory() as db:
        result = await admin_tasks.run_scheduled_task("token_cleanup", None, ADMIN, db)

    assert result.success is False
    audit.assert_awaited_once()
    _args, kwargs = audit.await_args
    assert kwargs["status"] == "failed"
    assert kwargs["error_message"] == "backup target missing"
    assert kwargs["detail"]["status"] == "failed"


@pytest.mark.asyncio
async def test_cancel_persists_a_real_audit_row(patch_client, cancel_v2, audit_db):
    """End-to-end: the cancelling administrator must be findable in the table."""
    patch_client(
        AsyncMock(
            hgetall=AsyncMock(
                return_value=_hash(task_type="import_pipeline", status="pending")
            )
        )
    )

    async with audit_db() as db:
        result = await admin_tasks.cancel_task("t-real", None, ADMIN, db)

    assert result.success is True
    async with audit_db() as db:
        rows = (await db.execute(select(AuditLog))).scalars().all()

    assert len(rows) == 1, rows
    row = rows[0]
    assert row.operator_id == 7
    assert row.operator_name == "operator"
    assert row.action == "task.cancel"
    assert row.resource_type == "task"
    assert row.resource_id == "t-real"
    assert row.status == "success"
    assert row.detail == {"task_type": "import_pipeline", "previous_status": "pending"}
