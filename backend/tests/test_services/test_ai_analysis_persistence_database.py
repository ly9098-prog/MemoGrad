"""Real isolated SQLite durability; no provider, Redis or production data."""

import pytest
from sqlalchemy import select

from app.models.ai_chat import AiChat
from app.models.question import Question
from app.models.wrong_question import WrongQuestion
from tests.test_services.analysis_persistence_support import (
    business_expectation,
    execute,
    harness,
)
from tests.test_services.test_ai_analysis_compatibility import (
    _make_database,
    _make_question,
    _make_version,
    _seed_subject_user,
)


class CommitBoundary:
    def __init__(self, db, fail_second):
        self.db = db
        self.fail_second = fail_second
        self.commits = 0

    async def commit(self):
        self.commits += 1
        if self.fail_second and self.commits == 2:
            raise RuntimeError("synthetic second commit failure")
        await self.db.commit()

    def add(self, value):
        self.db.add(value)


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["repair", "valid"])
@pytest.mark.parametrize("fail_second", [False, True])
async def test_analysis_is_durable_before_chat_commit(
    monkeypatch, tmp_path, kind, fail_second
):
    engine, sessions = await _make_database(tmp_path)
    try:
        subject_id, user_id = await _seed_subject_user(sessions)
        async with sessions() as db:
            wrong, wrong_id = await seed_wrong_question(db, subject_id, user_id)
            h = harness(monkeypatch)
            h.args.update(wrong_question=wrong, user_id=user_id)
            h.db = CommitBoundary(db, fail_second)
            expected_business, _ = business_expectation(h, kind)
            if fail_second:
                with pytest.raises(
                    RuntimeError, match="synthetic second commit failure"
                ):
                    await execute(h, kind)
                await db.rollback()
            else:
                await execute(h, kind)
            assert h.db.commits == 2
        async with sessions() as db:
            persisted = await db.get(WrongQuestion, wrong_id)
            chats = list(
                await db.scalars(select(AiChat).where(AiChat.user_id == user_id))
            )
            if kind == "valid":
                expected_business["mistake_diagnosis"] = "merged"
            assert {
                k: v for k, v in persisted.ai_analysis.items() if k != "_meta"
            } == expected_business
            assert len(chats) == (0 if fail_second else 1)
            if chats:
                assert chats[0].ai_response == "provider-content"
                assert chats[0].context_snapshot["visual_input_count"] == 2
                assert chats[0].tokens_used == 31
    finally:
        await engine.dispose()


async def seed_wrong_question(db, subject_id, user_id):
    question = _make_question(subject_id)
    db.add(question)
    await db.flush()
    version = _make_version(question.id, 1)
    db.add(version)
    await db.flush()
    wrong = WrongQuestion(
        user_id=user_id,
        question_id=question.id,
        question_version_id=version.id,
        wrong_answer="A",
    )
    db.add(wrong)
    await db.commit()
    wrong_id = wrong.id
    return wrong, wrong_id


@pytest.mark.asyncio
@pytest.mark.parametrize("signature_style", ["legacy", "v2"])
async def test_reopened_database_session_restores_saved_analysis_after_review_changes(
    tmp_path, monkeypatch, signature_style
):
    from app.ai.answer_grounding import (
        build_answer_grounding,
        grounding_verification_payload,
    )
    from app.services import ai_service

    engine, sessions = await _make_database(tmp_path)
    try:
        subject_id, user_id = await _seed_subject_user(sessions)
        async with sessions() as db:
            wrong, wrong_id = await seed_wrong_question(db, subject_id, user_id)
            question = await db.get(Question, wrong.question_id)
            grounding = build_answer_grounding(
                question_type=question.question_type,
                content=question.content,
                options=question.options,
                correct_answer=question.answer,
                user_answer=wrong.wrong_answer,
            )
            wrong.ai_analysis = {
                "mistake_diagnosis": "已生成的诊断",
                "knowledge_patch": "补漏重点",
                "review_task": "复练任务",
                "_meta": {
                    "version": "old-prompt",
                    "model_signature": "old-model",
                    "input_signature": "old-review-state",
                    "answer_check": grounding_verification_payload(grounding),
                },
            }
            if signature_style == "v2":
                wrong.ai_analysis["_meta"]["input_signature"] = (
                    ai_service._analysis_input_signature(wrong, question, [])
                )
            wrong.review_count = 5
            wrong.error_type = "calculation"
            await db.commit()
        monkeypatch.setattr(
            ai_service,
            "_resolve_healthy_analysis_runtime",
            lambda *a: pytest.fail("must not resolve model"),
        )
        for _ in range(2):
            async with sessions() as db:
                wrong = await db.get(WrongQuestion, wrong_id)
                question = await db.get(Question, wrong.question_id)
                saved = await ai_service.evaluate_cached_error_analysis(
                    db, wrong, question
                )
                assert saved["status"] == "ready"
                assert saved["analysis"]["mistake_diagnosis"] == "已生成的诊断"
                assert not db.dirty
        async with sessions() as db:
            wrong = await db.get(WrongQuestion, wrong_id)
            question = await db.get(Question, wrong.question_id)
            question.content = {"stem": "题干已变化，选项和答案字母保持不变"}
            await db.commit()
        async with sessions() as db:
            wrong = await db.get(WrongQuestion, wrong_id)
            question = await db.get(Question, wrong.question_id)
            rejected = await ai_service.evaluate_cached_error_analysis(
                db, wrong, question
            )
            assert rejected["status"] == "stale"
            assert rejected["reason"] == "question_material"
    finally:
        await engine.dispose()
