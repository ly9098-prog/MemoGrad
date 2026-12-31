"""Error-diagnosis AI delivery must be idempotent across retries and quota holds."""

from __future__ import annotations

import json
from datetime import datetime
from types import SimpleNamespace

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.ai import gateway
from app.ai.gateway import LLMRuntimeConfig
from app.core.ai_runtime_guard import AIResourceRejectedError
from app.models.ai_chat import AiChat
from app.models.error_diagnosis import WrongQuestionErrorDiagnosis
from app.services import error_diagnosis_service as service
from tests.test_features.test_wrong_question_batch import (
    _add_user,
    _add_wq,
    _close_db,
    _make_db,
)

pytestmark = pytest.mark.asyncio


async def seed_diagnosis(db, *, version=1, ai_status="pending"):
    await _add_user(db, 1)
    wq = await _add_wq(db, 1, 1)
    row = WrongQuestionErrorDiagnosis(
        user_id=1,
        wrong_question_id=wq.id,
        question_id=wq.question_id,
        question_version_id=wq.question_version_id,
        source_context="practice",
        occurred_at=datetime(2026, 12, 31, 1),
        ai_status=ai_status,
        classification_version=version,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


def install_ai_stubs(monkeypatch, *, response=None, reserve=True):
    calls = {"reserve": 0, "settle": 0, "cancel": 0, "llm": 0}

    async def reserve_token_budget(*_args, **_kwargs):
        calls["reserve"] += 1
        if not reserve:
            return None
        return SimpleNamespace(active=True, rpm_limit=None)

    async def settle_token_reservation(reservation, tokens):
        calls["settle"] += 1
        reservation.active = False

    async def cancel_token_reservation(reservation):
        calls["cancel"] += 1
        reservation.active = False

    async def chat_with_db_model(*_args, **_kwargs):
        calls["llm"] += 1
        return response

    monkeypatch.setattr(service, "reserve_token_budget", reserve_token_budget)
    monkeypatch.setattr(service, "settle_token_reservation", settle_token_reservation)
    monkeypatch.setattr(service, "cancel_token_reservation", cancel_token_reservation)
    monkeypatch.setattr(service, "chat_with_db_model", chat_with_db_model)
    return calls


async def ai_chat_count(db):
    return int(await db.scalar(select(func.count(AiChat.id))) or 0)


async def test_retry_after_suggested_returns_duplicate_without_llm_or_records(monkeypatch):
    engine, db, path = await _make_db()
    try:
        row = await seed_diagnosis(db)
        diagnosis_id = row.id
        calls = install_ai_stubs(
            monkeypatch,
            response={
                "content": json.dumps(
                    {
                        "primary_type": "memory_error",
                        "secondary_types": [],
                        "confidence": 0.8,
                        "reason": "证据",
                    },
                    ensure_ascii=False,
                ),
                "tokens_used": 120,
                "model": "stub",
                "duration_ms": 5,
            },
        )

        first = await service.generate_ai_suggestion(
            db,
            user_id=1,
            diagnosis_id=diagnosis_id,
            expected_classification_version=1,
        )
        second = await service.generate_ai_suggestion(
            db,
            user_id=1,
            diagnosis_id=diagnosis_id,
            expected_classification_version=1,
        )

        assert first == {
            "processed": True,
            "suggested": True,
            "primary_type": "memory_error",
        }
        assert second == {
            "processed": False,
            "duplicate": True,
            "suggested": True,
            "reason": "suggested",
            "primary_type": "memory_error",
        }
        assert calls == {"reserve": 1, "settle": 1, "cancel": 0, "llm": 1}
        assert await ai_chat_count(db) == 1
    finally:
        await _close_db(engine, db, path)


async def test_quota_exhaustion_is_recorded_once_and_retry_does_not_re_reserve(
    monkeypatch,
):
    engine, db, path = await _make_db()
    try:
        row = await seed_diagnosis(db)
        diagnosis_id = row.id
        calls = install_ai_stubs(monkeypatch, reserve=False)

        first = await service.generate_ai_suggestion(
            db,
            user_id=1,
            diagnosis_id=diagnosis_id,
            expected_classification_version=1,
        )
        second = await service.generate_ai_suggestion(
            db,
            user_id=1,
            diagnosis_id=diagnosis_id,
            expected_classification_version=1,
        )

        assert first == {
            "processed": True,
            "suggested": False,
            "reason": "quota_exceeded",
        }
        assert second == {
            "processed": False,
            "duplicate": True,
            "suggested": False,
            "reason": "failed",
        }
        assert calls == {"reserve": 1, "settle": 0, "cancel": 0, "llm": 0}
        assert await ai_chat_count(db) == 0
        assert (
            await db.get(WrongQuestionErrorDiagnosis, diagnosis_id)
        ).ai_status == "failed"
    finally:
        await _close_db(engine, db, path)


async def test_invalid_json_records_one_chat_and_retry_is_idempotent(monkeypatch):
    engine, db, path = await _make_db()
    try:
        row = await seed_diagnosis(db)
        diagnosis_id = row.id
        calls = install_ai_stubs(
            monkeypatch,
            response={
                "content": "not-json",
                "tokens_used": 45,
                "model": "stub",
                "duration_ms": 3,
            },
        )

        first = await service.generate_ai_suggestion(
            db,
            user_id=1,
            diagnosis_id=diagnosis_id,
            expected_classification_version=1,
        )
        second = await service.generate_ai_suggestion(
            db,
            user_id=1,
            diagnosis_id=diagnosis_id,
            expected_classification_version=1,
        )

        assert first == {
            "processed": True,
            "suggested": False,
            "reason": "invalid_json",
        }
        assert second["duplicate"] is True and second["reason"] == "failed"
        assert calls == {"reserve": 1, "settle": 1, "cancel": 0, "llm": 1}
        assert await ai_chat_count(db) == 1
    finally:
        await _close_db(engine, db, path)


async def test_stale_version_never_reserves_tokens_or_calls_llm(monkeypatch):
    engine, db, path = await _make_db()
    try:
        row = await seed_diagnosis(db, version=2)
        diagnosis_id = row.id
        calls = install_ai_stubs(monkeypatch, response={})

        result = await service.generate_ai_suggestion(
            db,
            user_id=1,
            diagnosis_id=diagnosis_id,
            expected_classification_version=1,
        )

        assert result == {"processed": False, "stale": True}
        assert calls == {"reserve": 0, "settle": 0, "cancel": 0, "llm": 0}
        assert await ai_chat_count(db) == 0
    finally:
        await _close_db(engine, db, path)


async def test_inflight_version_advance_records_billed_chat_without_overwrite(
    monkeypatch,
):
    engine, db, path = await _make_db()
    try:
        row = await seed_diagnosis(db)
        diagnosis_id = row.id
        calls = install_ai_stubs(
            monkeypatch,
            response={
                "content": json.dumps(
                    {
                        "primary_type": "memory_error",
                        "secondary_types": [],
                        "confidence": 0.8,
                        "reason": "stale",
                    }
                ),
                "tokens_used": 100,
                "model": "stub",
                "duration_ms": 4,
            },
        )

        async def advance_version_in_flight(*_args, **_kwargs):
            calls["llm"] += 1
            factory = async_sessionmaker(
                engine, class_=AsyncSession, expire_on_commit=False
            )
            async with factory() as other:
                target = await other.get(WrongQuestionErrorDiagnosis, diagnosis_id)
                assert target is not None
                target.classification_version = 2
                target.ai_status = "pending"
                await other.commit()
            return {
                "content": json.dumps(
                    {
                        "primary_type": "memory_error",
                        "secondary_types": [],
                        "confidence": 0.8,
                        "reason": "stale",
                    }
                ),
                "tokens_used": 100,
                "model": "stub",
                "duration_ms": 4,
            }

        monkeypatch.setattr(service, "chat_with_db_model", advance_version_in_flight)

        stale = await service.generate_ai_suggestion(
            db,
            user_id=1,
            diagnosis_id=diagnosis_id,
            expected_classification_version=1,
        )

        assert stale == {"processed": False, "stale": True}
        assert calls == {"reserve": 1, "settle": 1, "cancel": 0, "llm": 1}
        factory = async_sessionmaker(
            engine, class_=AsyncSession, expire_on_commit=False
        )
        async with factory() as fresh_db:
            fresh = await fresh_db.get(WrongQuestionErrorDiagnosis, diagnosis_id)
        assert fresh is not None
        assert fresh.classification_version == 2
        assert fresh.ai_status == "pending"
        assert fresh.ai_primary_type is None
        assert await ai_chat_count(db) == 1
        chat = await db.scalar(select(AiChat))
        assert chat is not None
        assert chat.tokens_used == 100
        assert chat.context_snapshot == {
            "diagnosis_id": diagnosis_id,
            "classification_version": 1,
        }

        again = await service.generate_ai_suggestion(
            db,
            user_id=1,
            diagnosis_id=diagnosis_id,
            expected_classification_version=1,
        )
        assert again == {"processed": False, "stale": True}
        assert calls == {"reserve": 1, "settle": 1, "cancel": 0, "llm": 1}
        assert await ai_chat_count(db) == 1
    finally:
        await _close_db(engine, db, path)


async def test_lease_loss_after_provider_call_records_chat_once_and_raises(
    monkeypatch,
):
    engine, db, path = await _make_db()
    try:
        row = await seed_diagnosis(db)
        diagnosis_id = row.id
        calls = install_ai_stubs(
            monkeypatch,
            response={
                "content": json.dumps(
                    {
                        "primary_type": "memory_error",
                        "secondary_types": [],
                        "confidence": 0.8,
                        "reason": "billed",
                    }
                ),
                "tokens_used": 90,
                "model": "stub",
                "duration_ms": 4,
            },
        )

        async def lease_lost(*_args, **_kwargs):
            return False

        monkeypatch.setattr(service, "renew_diagnosis_ai_claim", lease_lost)

        with pytest.raises(AIResourceRejectedError) as rejected:
            await service.generate_ai_suggestion(
                db,
                user_id=1,
                diagnosis_id=diagnosis_id,
                expected_classification_version=1,
            )

        assert rejected.value.reason == "ai_claim_lost"
        assert calls == {"reserve": 1, "settle": 1, "cancel": 0, "llm": 1}
        assert await ai_chat_count(db) == 1
        chat = await db.scalar(select(AiChat))
        assert chat is not None
        assert chat.tokens_used == 90
        assert chat.context_snapshot == {
            "diagnosis_id": diagnosis_id,
            "classification_version": 1,
        }
        fresh = await db.get(WrongQuestionErrorDiagnosis, diagnosis_id)
        assert fresh is not None
        assert fresh.ai_status == "pending"
        assert fresh.ai_primary_type is None
    finally:
        await _close_db(engine, db, path)


async def test_gateway_releases_transaction_before_provider_call(monkeypatch):
    order: list[str] = []

    class FakeDb:
        async def rollback(self):
            order.append("rollback")

    class FakeLlm:
        async def chat(self, *_args, **_kwargs):
            order.append("chat")
            return {"content": "ok"}

    async def no_runtime(*_args, **_kwargs):
        return None

    monkeypatch.setattr(gateway, "llm", FakeLlm())
    monkeypatch.setattr(gateway, "resolve_llm_runtime_config", no_runtime)
    runtime = LLMRuntimeConfig(
        api_key="test-key",
        base_url="https://owned.example",
        model_name="stub",
        provider="openai_compatible",
    )

    result = await gateway.chat_with_db_model(
        FakeDb(),
        [{"role": "user", "content": "hi"}],
        runtime=runtime,
        rate_limit=10,
        release_transaction_before_call=True,
    )

    assert result == {"content": "ok"}
    assert order == ["rollback", "chat"]
    order.clear()
    missing = await gateway.chat_with_db_model(
        FakeDb(),
        [{"role": "user", "content": "hi"}],
        release_transaction_before_call=True,
    )
    assert missing is None
    assert order == ["rollback"]


async def test_unlocked_diagnosis_read_preserves_pending_session_state():
    engine, db, path = await _make_db()
    try:
        row = await seed_diagnosis(db)
        diagnosis_id = row.id
        loaded = await service.get_diagnosis_by_id(db, 1, diagnosis_id)
        assert loaded is not None
        loaded.ai_reason = "unflushed-local"

        with db.no_autoflush:
            unlocked = await service.get_diagnosis_by_id(db, 1, diagnosis_id)
        assert unlocked is loaded
        assert unlocked.ai_reason == "unflushed-local"

        with db.no_autoflush:
            locked = await service.get_diagnosis_by_id(
                db, 1, diagnosis_id, lock=True
            )
        assert locked is loaded
        assert locked.ai_reason is None
        await db.rollback()
    finally:
        await _close_db(engine, db, path)
