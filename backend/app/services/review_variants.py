"""Read-only same-knowledge-point variant lookup for review feedback."""

from __future__ import annotations

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.subject_scope import selected_408_subject_ids
from app.models.admin import QuestionVersion, QuestionVersionKnowledgePoint, Subject
from app.models.question import Question
from app.models.question_knowledge_point import QuestionKnowledgePoint
from app.services.practice_service import PRACTICE_ANSWERABLE_QUESTION_TYPES
from app.services.question_revision_service import (
    load_latest_question_revision_ids,
    load_revision_kp_names,
    load_revision_views,
)


def _preview(revision) -> str:
    content = revision.content if isinstance(revision.content, dict) else {}
    text = content.get("text") or content.get("stem") or ""
    return str(text).strip()[:160]


def _empty_variant_result(reason: str) -> dict:
    return {
        "success": False,
        "reason": reason,
        "knowledge_points": [],
        "variants": [],
    }


async def _original_kp_context(
    db: AsyncSession, question_id: int
) -> tuple[int | None, list[int]]:
    latest = await load_latest_question_revision_ids(db, [question_id])
    version_id = latest.get(int(question_id))
    if version_id is None:
        return None, []

    kp_rows = await db.execute(
        select(QuestionVersionKnowledgePoint.knowledge_point_id).where(
            QuestionVersionKnowledgePoint.question_version_id == int(version_id)
        )
    )
    kp_ids = [int(row[0]) for row in kp_rows.all()]
    if not kp_ids:
        fallback_rows = await db.execute(
            select(QuestionKnowledgePoint.knowledge_point_id).where(
                QuestionKnowledgePoint.question_id == int(question_id)
            )
        )
        kp_ids = [int(row[0]) for row in fallback_rows.all()]
    return int(version_id), list(dict.fromkeys(kp_ids))


def _latest_version_subquery():
    return (
        select(
            QuestionVersion.question_id.label("question_id"),
            func.max(QuestionVersion.version).label("version"),
        )
        .group_by(QuestionVersion.question_id)
        .subquery()
    )


def _candidate_scope_conditions(
    question_id: int, kp_ids: list[int], allowed_subject_ids: set[int]
) -> list:
    return [
        QuestionVersion.question_id != int(question_id),
        Question.is_active.is_(True),
        Question.review_status == "approved",
        Question.subject_id.in_(allowed_subject_ids),
        QuestionVersion.subject_id == Question.subject_id,
        QuestionVersion.subject_id.in_(allowed_subject_ids),
        QuestionVersion.question_type == Question.question_type,
        QuestionVersion.question_type.in_(PRACTICE_ANSWERABLE_QUESTION_TYPES),
        QuestionVersion.is_active.is_(True),
        QuestionVersionKnowledgePoint.knowledge_point_id.in_(kp_ids),
    ]


async def _candidate_ids(
    db: AsyncSession,
    *,
    question_id: int,
    kp_ids: list[int],
    allowed_subject_ids: set[int],
    limit: int,
) -> list[int]:
    latest_version = _latest_version_subquery()
    matched_kp_count = func.count(
        func.distinct(QuestionVersionKnowledgePoint.knowledge_point_id)
    )
    candidate_rows = await db.execute(
        select(QuestionVersion.question_id)
        .join(
            latest_version,
            and_(
                latest_version.c.question_id == QuestionVersion.question_id,
                latest_version.c.version == QuestionVersion.version,
            ),
        )
        .join(
            QuestionVersionKnowledgePoint,
            QuestionVersionKnowledgePoint.question_version_id == QuestionVersion.id,
        )
        .join(Question, Question.id == QuestionVersion.question_id)
        .where(*_candidate_scope_conditions(question_id, kp_ids, allowed_subject_ids))
        .group_by(QuestionVersion.question_id)
        .order_by(matched_kp_count.desc(), QuestionVersion.question_id.asc())
        .limit(limit)
    )
    return [
        int(row[0]) for row in candidate_rows.all() if int(row[0]) != int(question_id)
    ]


def _build_variant_items(
    candidate_ids: list[int],
    candidate_latest: dict[int, int],
    views: dict,
    names: dict,
    allowed_subject_ids: set[int],
) -> list[dict]:
    variants: list[dict] = []
    for question_id_value in candidate_ids:
        revision_id = candidate_latest.get(question_id_value)
        revision = views.get(int(revision_id)) if revision_id else None
        if revision is None:
            continue
        if "is_active" in vars(revision) and revision.is_active is not True:
            continue
        if revision.subject_id not in allowed_subject_ids:
            continue
        if revision.question_type not in PRACTICE_ANSWERABLE_QUESTION_TYPES:
            continue
        variants.append(
            {
                "question_id": int(question_id_value),
                "question_version_id": int(revision.question_version_id),
                "subject_id": int(revision.subject_id)
                if revision.subject_id is not None
                else None,
                "question_type": revision.question_type,
                "stem": _preview(revision),
                "knowledge_points": names.get(int(revision.question_version_id), []),
            }
        )
    return variants


async def get_review_variants(
    db: AsyncSession,
    *,
    question_id: int,
    limit: int = 3,
) -> dict:
    """Return approved questions sharing a knowledge point, never the original."""
    original_version_id, kp_ids = await _original_kp_context(db, question_id)
    if original_version_id is None:
        return _empty_variant_result("original_unavailable")
    if not kp_ids:
        return _empty_variant_result("no_knowledge_point")

    subject_rows = await db.execute(select(Subject))
    allowed_subject_ids = selected_408_subject_ids(subject_rows.scalars().all())
    candidate_ids = await _candidate_ids(
        db,
        question_id=question_id,
        kp_ids=kp_ids,
        allowed_subject_ids=allowed_subject_ids,
        limit=max(1, min(int(limit), 5)),
    )
    if not candidate_ids:
        return _empty_variant_result("no_candidates")

    candidate_latest = await load_latest_question_revision_ids(db, candidate_ids)
    revision_ids = [original_version_id] + [
        int(candidate_latest[qid]) for qid in candidate_ids if candidate_latest.get(qid)
    ]
    views = await load_revision_views(db, revision_ids)
    names = await load_revision_kp_names(db, revision_ids)
    variants = _build_variant_items(
        candidate_ids, candidate_latest, views, names, allowed_subject_ids
    )
    return {
        "success": bool(variants),
        "reason": "ok" if variants else "no_candidates",
        "knowledge_points": names.get(original_version_id, []),
        "variants": variants,
    }
