"""Admin cancel_task must always return its pooled Redis client."""

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.v1 import admin_tasks
from app.core.admin_security import require_permissions
from app.core.error_codes import ApiError, ErrorCode
from app.models.task_outbox import TaskOutbox
from app.services import task_queue_service


def _client(hgetall):
    client = AsyncMock()
    client.hgetall = hgetall
    return client


@pytest.fixture
def patch_client(monkeypatch):
    def _apply(client):
        monkeypatch.setattr(
            admin_tasks, "_get_redis_client", AsyncMock(return_value=client)
        )
        return client

    return _apply


@pytest.mark.asyncio
async def test_cancel_closes_client_when_hgetall_raises(patch_client):
    client = patch_client(_client(AsyncMock(side_effect=RuntimeError("redis down"))))

    with pytest.raises(RuntimeError):
        await admin_tasks.cancel_task("t1", None, None)

    assert client.aclose.await_count == 1


@pytest.fixture
def cancel_v2(monkeypatch):
    mock = AsyncMock(return_value=1)
    monkeypatch.setattr(task_queue_service.task_queue, "cancel_v2", mock)
    return mock


def _task_hash(task_type):
    return {"data": json.dumps({"task_type": task_type})}


@pytest.mark.asyncio
async def test_cancel_closes_client_once_on_missing_task(patch_client, cancel_v2):
    client = patch_client(_client(AsyncMock(return_value={})))

    with pytest.raises(ApiError) as exc:
        await admin_tasks.cancel_task("t1", None, None)

    assert exc.value.code == ErrorCode.TASK_NOT_FOUND
    assert client.aclose.await_count == 1
    cancel_v2.assert_not_awaited()


@pytest.mark.asyncio
async def test_cancel_rejects_hash_without_task_type(patch_client, cancel_v2):
    client = patch_client(_client(AsyncMock(return_value=_task_hash(""))))

    with pytest.raises(HTTPException) as exc:
        await admin_tasks.cancel_task("t1", None, None)

    assert exc.value.status_code == 400
    assert client.aclose.await_count == 1
    cancel_v2.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize(("code", "outcome"), [(2, True), (0, 400), (99, 500)])
async def test_cancel_result_codes_unchanged(patch_client, cancel_v2, code, outcome):
    patch_client(_client(AsyncMock(return_value=_task_hash("import_pipeline"))))
    cancel_v2.return_value = code

    if outcome is True:
        result = await admin_tasks.cancel_task("t1", None, None)
        assert result.success is True
        return
    with pytest.raises(HTTPException) as exc:
        await admin_tasks.cancel_task("t1", None, None)
    assert exc.value.status_code == outcome


@pytest.mark.asyncio
async def test_cancel_closes_client_before_cancel_v2(patch_client, monkeypatch):
    client = patch_client(
        _client(
            AsyncMock(
                return_value={"data": json.dumps({"task_type": "import_pipeline"})}
            )
        )
    )
    order = []
    client.aclose.side_effect = lambda: order.append("aclose")

    async def fake_cancel(task_id, task_type, reason):
        order.append(("cancel_v2", task_id, task_type))
        return 1

    monkeypatch.setattr(task_queue_service.task_queue, "cancel_v2", fake_cancel)

    result = await admin_tasks.cancel_task("t1", None, None)

    assert result.success is True
    assert order == ["aclose", ("cancel_v2", "t1", "import_pipeline")]


@pytest.mark.asyncio
async def test_list_tasks_surfaces_dead_trimmed_entries(patch_client):
    client = AsyncMock()
    client.lrange = AsyncMock(return_value=[])
    client.zrange = AsyncMock(side_effect=lambda key, *_args, **_kwargs: (
        ["t-trim"] if key == "taskq:v2:dead_trimmed:import_pipeline" else []
    ))
    client.hgetall = AsyncMock(return_value={
        "status": "dead",
        "retry_count": "0",
        "generation": "1",
        "data": json.dumps({
            "task_id": "t-trim",
            "task_type": "demo",
            "max_retries": 0,
        }),
    })
    patch_client(client)

    result = await admin_tasks.list_tasks(
        task_type="import_pipeline",
        status=None,
        limit=50,
        offset=0,
        _=None,
    )

    assert [(item.task_id, item.status, item.queue_location) for item in result.tasks] == [
        ("t-trim", "dead", "dead")
    ]
    assert result.tasks[0].trimmed is True
    assert client.aclose.await_count == 1


@pytest.mark.asyncio
async def test_inspect_task_maps_trimmed_entry_to_retryable_dead(patch_client):
    client = AsyncMock()
    client.hgetall = AsyncMock(
        return_value={
            "status": "dead",
            "retry_count": "0",
            "generation": "2",
            "data": json.dumps(
                {
                    "task_id": "t-trim",
                    "task_type": "demo",
                    "max_retries": 0,
                    "payload": {"synthetic": True},
                }
            ),
        }
    )
    client.lpos = AsyncMock(return_value=None)
    client.zscore = AsyncMock(
        side_effect=lambda key, *_args: 1
        if key == "taskq:v2:dead_trimmed:demo"
        else None
    )
    client.get = AsyncMock(return_value=None)
    patch_client(client)

    detail = await admin_tasks.inspect_task("t-trim", None)

    assert detail.queue_location == "dead"
    assert detail.trimmed is True
    assert detail.status == "dead"
    assert client.aclose.await_count == 1


@pytest.mark.asyncio
async def test_retry_task_requeues_trimmed_and_aligns_outbox(
    patch_client, monkeypatch, tmp_path
):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'outbox.db'}")
    try:
        async with engine.begin() as connection:
            await connection.run_sync(lambda sync: TaskOutbox.__table__.create(sync))
        factory = async_sessionmaker(
            engine, class_=AsyncSession, expire_on_commit=False
        )
        async with factory() as db:
            db.add(
                TaskOutbox(
                    task_id="t-trim",
                    task_type="demo",
                    payload={"synthetic": True},
                    schema_version=2,
                    status="pending",
                )
            )
            await db.commit()

        retry = AsyncMock(return_value=True)
        monkeypatch.setattr(
            task_queue_service.task_queue, "retry_from_dead_v2", retry
        )
        client = AsyncMock()
        client.hgetall = AsyncMock(
            return_value={
                "status": "dead",
                "data": json.dumps({"task_id": "t-trim", "task_type": "demo"}),
            }
        )
        patch_client(client)

        async with factory() as db:
            result = await admin_tasks.retry_task("t-trim", None, None, db)

        assert result.success is True
        assert result.operation == "retry"
        retry.assert_awaited_once_with("demo", "t-trim")
        assert client.aclose.await_count == 1
        async with factory() as db:
            row = await db.scalar(
                select(TaskOutbox).where(TaskOutbox.task_id == "t-trim")
            )
        assert row is not None and row.status == "published"
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_retry_task_rejects_trimmed_entry_whose_hash_expired(
    patch_client, monkeypatch
):
    retry = AsyncMock(return_value=True)
    monkeypatch.setattr(task_queue_service.task_queue, "retry_from_dead_v2", retry)
    client = AsyncMock()
    client.hgetall = AsyncMock(return_value={})
    patch_client(client)

    with pytest.raises(ApiError) as exc:
        await admin_tasks.retry_task("t-expired", None, None, None)

    assert exc.value.code == ErrorCode.TASK_NOT_FOUND
    retry.assert_not_awaited()
    assert client.aclose.await_count == 1


@pytest.mark.asyncio
async def test_retry_task_requires_system_write_permission():
    class _Result:
        def __init__(self, names):
            self._names = names

        def scalars(self):
            return SimpleNamespace(all=lambda: list(self._names))

    class _PermissionDb:
        def __init__(self, names):
            self._names = names
            self.calls = 0

        async def execute(self, _statement):
            self.calls += 1
            return _Result(self._names)

    denied_db = _PermissionDb(["system:read"])
    dependency = require_permissions("system:write")
    with pytest.raises(HTTPException) as denied:
        await dependency(
            current_admin=SimpleNamespace(role_id=98765), db=denied_db
        )
    assert denied.value.status_code == 403
    assert denied_db.calls == 1

    allowed_db = _PermissionDb(["system:write"])
    principal = await dependency(
        current_admin=SimpleNamespace(role_id=98766), db=allowed_db
    )
    assert principal.role_id == 98766
