"""Regression: batch grading and responses consume immutable revision views."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.services import error_diagnosis_service
from app.services.practice.batch_submission import (
    build_response_by_question,
    evaluate_batch_answers,
)
from app.services.practice.batch_wrong_book import persist_wrong_answer
from app.services.question_revision_service import QuestionRevisionView


def revision_view(
    question_id: int, *, version_id: int | None = None, answer: str = "A"
) -> QuestionRevisionView:
    return QuestionRevisionView(
        question_id=question_id,
        question_version_id=version_id if version_id is not None else 900 + question_id,
        version=1,
        subject_id=3,
        subject_ref=None,
        question_type="single_choice",
        content={"text": "题干"},
        options={"A": "选项 A", "B": "选项 B"},
        answer=answer,
        analysis="解析",
        difficulty=3,
        image_url=None,
        is_active=True,
        source=None,
        source_type=None,
        source_file=None,
        raw_content=None,
        year=None,
        state_hash=None,
    )


def test_evaluate_batch_answers_uses_revision_question_id():
    view = revision_view(7)

    evaluated, request_ids, correct, wrong = evaluate_batch_answers(
        answers=[
            {
                "question_id": 7,
                "user_answer": "A",
                "used_time": 12,
                "request_id": "request-7",
            }
        ],
        questions={7: view},
    )

    assert evaluated == [(view, True, "A", 12)]
    assert request_ids == {7: "request-7"}
    assert (correct, wrong) == (1, 0)


def test_build_response_by_question_uses_revision_question_id():
    answered = revision_view(7)
    skipped = revision_view(8)

    payload = build_response_by_question(
        records=[(SimpleNamespace(id=101), answered, False, "B", 9)],
        skipped_questions=[skipped],
        revision_kps={907: ["栈"], 908: ["队列"]},
        wrong_question_ids={7: 501},
    )

    assert payload[7] == {
        "record_id": 101,
        "question_id": 7,
        "is_correct": False,
        "correct_answer": "A",
        "status": "wrong",
        "analysis": "解析",
        "knowledge_points": ["栈"],
        "is_wrong_added": True,
        "wrong_question_id": 501,
        "error_diagnosis": None,
    }
    assert payload[8]["question_id"] == 8
    assert payload[8]["status"] == "skipped"
    assert payload[8]["knowledge_points"] == ["队列"]


@pytest.mark.asyncio
async def test_persist_wrong_answer_uses_revision_question_id(monkeypatch):
    captured = {}

    async def record_error_event(_db, **kwargs):
        captured.update(kwargs)
        return SimpleNamespace(id=42)

    monkeypatch.setattr(
        error_diagnosis_service, "record_error_event", record_error_event
    )
    monkeypatch.setattr(
        error_diagnosis_service,
        "serialize_diagnosis",
        lambda diagnosis: {"diagnosis_id": diagnosis.id},
    )

    result = await persist_wrong_answer(
        None,
        user_id=8,
        record=SimpleNamespace(id=101, user_answer="B", answered_at=None),
        question=revision_view(7),
        wrong=SimpleNamespace(id=501),
        now=None,
    )

    assert captured["question_id"] == 7
    assert captured["question_version_id"] == 907
    assert result == {"diagnosis_id": 42}
