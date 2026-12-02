"""Grounded wrong-book diagnosis with real version-bound SQLite records."""

import json
from datetime import datetime, timedelta

import pytest
import pytest_asyncio
from sqlalchemy import event, select

from app.ai.prompts_learning import build_wrong_book_insight_prompt
from app.models.admin import QuestionVersion, QuestionVersionKnowledgePoint, Subject
from app.models.knowledge_point import KnowledgePoint
from app.models.practice_record import PracticeRecord
from app.models.question import Question
from app.models.review_scheduler import ReviewRecord, ReviewSchedule
from app.models.user import User
from app.models.wrong_question import WrongQuestion
from app.services.stats_diagnosis_evidence import (
    EVIDENCE_CHAR_LIMIT,
    _bounded_evidence,
    load_diagnosis_evidence,
    provider_payload,
)
from app.services.stats_diagnosis_projection import (
    build_grounded_diagnosis,
    build_local_diagnosis,
)
from tests.test_services.test_stats_service_contract import (
    _make_database,
    _seed_subjects,
)

NOW = datetime(2026, 12, 3, 8)
SINCE = NOW - timedelta(days=60)


def test_global_context_budget_preserves_complete_evidence_instead_of_cutting_json():
    items = [
        {"evidence_id": f"e{index}", "stem": "长题干" * 1000} for index in range(12)
    ]
    result = _bounded_evidence(items)
    assert 0 < len(result) < len(items)
    assert (
        sum(len(json.dumps(item, ensure_ascii=False)) for item in result)
        <= EVIDENCE_CHAR_LIMIT
    )
    assert result[0] == items[0]


@pytest_asyncio.fixture
async def evidence_db(tmp_path):
    engine, sessions = await _make_database(tmp_path)
    await _seed_subjects(sessions)
    async with sessions() as db:
        db.add_all(
            [
                User(id=2, openid="other-evidence-user"),
                KnowledgePoint(id=7, subject_id=2, name="链表", normalized_name="链表"),
                QuestionVersionKnowledgePoint(
                    question_version_id=1, knowledge_point_id=7
                ),
                WrongQuestion(
                    user_id=1,
                    question_id=10,
                    question_version_id=1,
                    wrong_answer="B",
                    review_count=99,
                    mastered=False,
                    created_at=NOW - timedelta(days=100),
                    is_active=True,
                ),
            ]
        )
        version = await db.get(QuestionVersion, 1)
        version.content = {"stem": "删除单链表结点时如何保持后继？"}
        version.options = {"A": "先保存后继", "B": "先释放结点"}
        version.analysis = "先保存 next，再释放。"
        await db.commit()
        yield db
    await engine.dispose()


def practice(user_id=1, version_id=1, correct=False, answered_at=NOW):
    return PracticeRecord(
        user_id=user_id,
        question_id=10,
        question_version_id=version_id,
        subject_id=2,
        user_answer="B",
        is_correct=correct,
        answered_at=answered_at,
    )


@pytest.mark.asyncio
async def test_uses_revision_facts_and_actual_failures_not_review_count(evidence_db):
    db = evidence_db
    db.add_all(
        [
            practice(),
            practice(correct=True),
            practice(user_id=2),
            practice(answered_at=SINCE - timedelta(seconds=1)),
            ReviewRecord(
                user_id=1,
                question_id=10,
                question_version_id=1,
                request_id="r1",
                occurrence_seq=0,
                user_answer="B",
                is_correct=False,
                rating=1,
                reviewed_at=NOW,
            ),
            ReviewRecord(
                user_id=1,
                question_id=10,
                question_version_id=1,
                request_id="r2",
                occurrence_seq=1,
                user_answer=None,
                is_correct=None,
                rating=5,
                reviewed_at=NOW,
            ),
        ]
    )
    await db.commit()
    result = await load_diagnosis_evidence(db, 1, SINCE, NOW)
    item = result["evidence"][0]
    assert result["total_wrong"] == 1
    assert result["topics"][0]["knowledge_point"] == "链表"
    assert item["correct_answer"] == "A" and item["wrong_answer"] == "B"
    assert "保存后继" in item["options"] and "next" in item["reference_analysis"]
    assert item["recorded_failures"] == 2
    assert item["practice_attempts"] == 2 and item["review_attempts"] == 2
    assert len(item["practice_history"]) == 2
    assert item["topic_ids"] == ["kp:7"]
    assert "wrong_question_id" not in provider_payload(result)["evidence"][0]
    prompt = build_wrong_book_insight_prompt(provider_payload(result))
    assert json.loads(prompt[1]["content"])["evidence"][0]["wrong_answer"] == "B"


@pytest.mark.asyncio
async def test_excludes_removed_and_other_user_wrong_questions(evidence_db):
    db = evidence_db
    db.add_all(
        [
            WrongQuestion(
                user_id=2, question_id=10, question_version_id=1, wrong_answer="SECRET"
            ),
            WrongQuestion(
                user_id=1,
                question_id=11,
                question_version_id=2,
                is_active=False,
                wrong_answer="REMOVED",
            ),
            QuestionVersion(
                id=3,
                question_id=10,
                version=2,
                subject_id=2,
                content={"stem": "NEW_VERSION"},
                answer="D",
                difficulty=3,
                question_type="single_choice",
                is_active=True,
            ),
            practice(version_id=3),
        ]
    )
    await db.commit()
    result = await load_diagnosis_evidence(db, 1, SINCE, NOW)
    encoded = json.dumps(provider_payload(result), ensure_ascii=False)
    assert result["total_wrong"] == 1
    assert all(text not in encoded for text in ("SECRET", "REMOVED", "NEW_VERSION"))
    assert result["evidence"][0]["recorded_failures"] == 0


@pytest.mark.asyncio
async def test_bounded_history_context_and_honest_mastery(evidence_db):
    db = evidence_db
    version = await db.get(QuestionVersion, 1)
    version.content = {"stem": "x" * 20000}
    db.add_all([practice() for _ in range(20)])
    await db.commit()
    result = await load_diagnosis_evidence(db, 1, SINCE, NOW)
    item = result["evidence"][0]
    assert len(item["stem"]) <= 1200 and item["text_truncated"] is True
    assert len(item["practice_history"]) == 3
    assert item["recorded_failures"] == 20
    finding = {
        "topic_id": "kp:7",
        "evidence_ids": ["e1"],
        "hypothesis": "后继保存顺序可能混淆",
        "action": "画三个结点，遮住解析模拟删除中间结点",
        "self_check": "能说明释放前保存哪个指针",
    }
    diagnosis = build_grounded_diagnosis(
        {"findings": [finding], "accuracy": 0.99}, result
    )
    point = diagnosis["weak_points"][0]
    assert point["accuracy"] == 0 and point["total_wrong"] == 1
    assert point["evidence"][0]["recorded_failures"] == 20
    assert "自测标准" in point["suggestion"]
    assert diagnosis["generated"] and diagnosis["source"] == "llm"
    for patch in (
        {"topic_id": "invented"},
        {"evidence_ids": ["e99"]},
        {"action": ""},
        {"topic_id": []},
        {"evidence_ids": [{}]},
    ):
        assert (
            build_grounded_diagnosis({"findings": [{**finding, **patch}]}, result)
            is None
        )
    local = build_local_diagnosis(result, provider_failed=True)
    assert local["source"] == "rules" and not local["generated"]
    assert local["weak_points"][0]["evidence"][0]["wrong_question_id"] > 0


@pytest.mark.asyncio
async def test_unlabelled_question_can_still_receive_evidence_based_coaching(
    evidence_db,
):
    db = evidence_db
    db.add(
        WrongQuestion(
            user_id=1,
            question_id=11,
            question_version_id=2,
            wrong_answer="C",
            mastered=False,
            is_active=True,
        )
    )
    await db.commit()
    result = await load_diagnosis_evidence(db, 1, SINCE, NOW)
    assert result["total_wrong"] == 2
    assert any(item["topic_id"] == "subject:2" for item in result["topics"])
    unlabelled = next(item for item in result["evidence"] if item["question_id"] == 11)
    assert unlabelled["topic_ids"] == ["subject:2"]
    assert len(build_local_diagnosis(result)["weak_points"]) == 2


@pytest.mark.asyncio
async def test_empty_removed_scope_does_not_claim_ai_generation(evidence_db):
    db = evidence_db
    wrong = await db.scalar(select(WrongQuestion).where(WrongQuestion.user_id == 1))
    wrong.is_active = False
    await db.commit()
    result = await load_diagnosis_evidence(db, 1, SINCE, NOW)
    assert result["total_wrong"] == 0 and result["evidence"] == []
    assert build_local_diagnosis(result)["summary"] == "暂无可分析的在册错题。"


@pytest.mark.asyncio
async def test_sample_is_bounded_diverse_and_prioritizes_real_failures(evidence_db):
    db = evidence_db
    db.add(Subject(id=3, code="math", name="数学", path="math", level=1))
    for index in range(16):
        question_id = 100 + index
        subject_id = 3 if index == 15 else 2
        db.add_all(
            [
                Question(
                    id=question_id,
                    subject_id=subject_id,
                    content={},
                    answer="A",
                    question_type="single_choice",
                    is_active=True,
                ),
                QuestionVersion(
                    id=question_id,
                    question_id=question_id,
                    version=1,
                    subject_id=subject_id,
                    content={},
                    answer="A",
                    difficulty=3,
                    question_type="single_choice",
                    is_active=True,
                ),
                WrongQuestion(
                    user_id=1,
                    question_id=question_id,
                    question_version_id=question_id,
                    wrong_answer="B",
                    mastered=False,
                    is_active=True,
                    review_count=999 if index == 1 else 0,
                ),
            ]
        )
    await db.flush()
    db.add(
        ReviewSchedule(
            user_id=1,
            question_id=100,
            question_version_id=100,
            is_active=True,
            mastered=False,
            next_review_at=NOW - timedelta(days=1),
        )
    )
    for _ in range(3):
        record = practice(version_id=102)
        record.question_id = 102
        db.add(record)
    await db.commit()
    statements = []

    def listener(*args):
        statements.append(args[2])

    engine = db.bind.sync_engine
    event.listen(engine, "before_cursor_execute", listener)
    try:
        result = await load_diagnosis_evidence(db, 1, SINCE, NOW)
    finally:
        event.remove(engine, "before_cursor_execute", listener)
    assert result["total_wrong"] == 17
    assert len(result["evidence"]) == 12 and len(statements) == 7
    ids = [item["question_id"] for item in result["evidence"]]
    assert ids[0] == 100 and 115 in ids
    assert 102 in ids and 101 not in ids
    repeated = next(item for item in result["evidence"] if item["question_id"] == 102)
    assert repeated["recorded_failures"] == 3


@pytest.mark.asyncio
async def test_topic_counts_handle_multiple_topics_and_reject_cross_topic_citations(
    evidence_db,
):
    db = evidence_db
    db.add_all(
        [
            KnowledgePoint(id=8, subject_id=2, name="树", normalized_name="树"),
            QuestionVersionKnowledgePoint(
                question_version_id=1, knowledge_point_id=8, position=1
            ),
            QuestionVersionKnowledgePoint(question_version_id=2, knowledge_point_id=8),
            WrongQuestion(
                user_id=1,
                question_id=11,
                question_version_id=2,
                mastered=True,
                is_active=True,
                created_at=NOW,
            ),
        ]
    )
    await db.commit()
    result = await load_diagnosis_evidence(db, 1, SINCE, NOW)
    topic = next(item for item in result["topics"] if item["topic_id"] == "kp:7")
    assert topic["total_wrong"] == 1 and topic["mastered"] == 0
    shared = next(item for item in result["topics"] if item["topic_id"] == "kp:8")
    assert shared["total_wrong"] == 2 and shared["mastered"] == 1
    wrong_evidence = next(
        item for item in result["evidence"] if item["question_id"] == 11
    )
    finding = {
        "topic_id": "kp:7",
        "evidence_ids": [wrong_evidence["evidence_id"]],
        "hypothesis": "some hypothesis",
        "action": "some action",
        "self_check": "check",
    }
    assert build_grounded_diagnosis({"findings": [finding]}, result) is None


@pytest.mark.asyncio
async def test_representative_question_pins_revision_and_enforces_owner_and_active_state(
    evidence_db,
):
    from fastapi import HTTPException

    from app.services.stats_diagnosis_question import load_representative_question

    db = evidence_db
    wrong = await db.scalar(select(WrongQuestion).where(WrongQuestion.user_id == 1))
    current = await db.get(Question, 10)
    current.answer = "D"
    current.content = {"stem": "管理员已更新此题"}
    await db.commit()
    data = await load_representative_question(db, 1, wrong.id, 1)
    assert data["answer"] == "A"
    assert data["question_version_id"] == 1
    assert "删除单链表" in str(data["content"])
    assert data["knowledge_points"] == ["链表"]
    for user_id, version in ((2, 1), (1, 2)):
        with pytest.raises(HTTPException) as error:
            await load_representative_question(db, user_id, wrong.id, version)
        assert error.value.status_code == 404
    wrong.is_active = False
    await db.commit()
    with pytest.raises(HTTPException):
        await load_representative_question(db, 1, wrong.id, 1)
