"""Shared effective cause and actionable wrong-book scope for diagnosis events."""

from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import ColumnElement, Select, case, func, select

from app.models.admin import QuestionVersion
from app.models.error_diagnosis import WrongQuestionErrorDiagnosis

LEGACY_TYPE_MAP = {
    "knowledge_gap": "knowledge_gap",
    "concept_confusion": "concept_confusion",
    "memory_error": "memory_error",
    "calculation_error": "calculation_error",
    "misread": "misread",
    "reasoning_error": "reasoning_error",
    "time_pressure": "time_pressure",
    "careless": "careless",
    "unknown": "unknown",
    "concept_mistake": "concept_confusion",
    "concept": "concept_confusion",
    "calculation": "calculation_error",
    "memory": "memory_error",
    "method": "reasoning_error",
    "logic": "reasoning_error",
    "other": "unknown",
    "": "unknown",
}


def effective_type_sql() -> ColumnElement[str]:
    return case(
        (
            WrongQuestionErrorDiagnosis.user_confirmed_at.is_not(None),
            WrongQuestionErrorDiagnosis.user_primary_type,
        ),
        (
            WrongQuestionErrorDiagnosis.ai_status == "suggested",
            WrongQuestionErrorDiagnosis.ai_primary_type,
        ),
        else_="unknown",
    )


def pending_wrong_ids(
    user_id: int,
    start: datetime,
    revision_conditions: Sequence[ColumnElement[bool]] = (),
) -> Select[tuple[int]]:
    """Only the latest event can be edited in wrong-detail, even on timestamp ties."""
    event = WrongQuestionErrorDiagnosis
    latest = (
        select(
            event.question_version_id,
            event.wrong_question_id,
            effective_type_sql().label("cause"),
            func.row_number()
            .over(
                partition_by=event.wrong_question_id,
                order_by=(event.occurred_at.desc(), event.id.desc()),
            )
            .label("position"),
        )
        .where(event.user_id == user_id, event.occurred_at >= start)
        .subquery()
    )
    classified = [key for key, value in LEGACY_TYPE_MAP.items() if value != "unknown"]
    return (
        select(latest.c.wrong_question_id)
        .join(QuestionVersion, QuestionVersion.id == latest.c.question_version_id)
        .where(
            latest.c.position == 1,
            func.trim(func.coalesce(latest.c.cause, "")).not_in(classified),
            *revision_conditions,
        )
    )
