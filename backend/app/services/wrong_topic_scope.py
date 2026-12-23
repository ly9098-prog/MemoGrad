"""Shared topic attribution for report links and the learner's wrong book."""

from sqlalchemy import and_, func, or_, select

from app.models.admin import QuestionVersionKnowledgePoint
from app.models.knowledge_point import KnowledgePoint
from app.models.question import Question
from app.models.question_knowledge_point import QuestionKnowledgePoint
from app.models.syllabus import SyllabusKnowledgePoint
from app.models.wrong_question import WrongQuestion


def visible_wrong_conditions(user_id: int) -> list:
    return [
        WrongQuestion.user_id == user_id,
        WrongQuestion.is_active,
        WrongQuestion.question_id.in_(
            select(Question.id).where(
                Question.is_active.is_(True), Question.review_status == "approved"
            )
        ),
    ]


def frozen_topic_name():
    return func.coalesce(SyllabusKnowledgePoint.name_snapshot, KnowledgePoint.name)


def version_topics(*columns):
    return (
        select(*columns)
        .select_from(KnowledgePoint)
        .join(
            QuestionVersionKnowledgePoint,
            QuestionVersionKnowledgePoint.knowledge_point_id == KnowledgePoint.id,
        )
        .outerjoin(
            SyllabusKnowledgePoint,
            SyllabusKnowledgePoint.id
            == QuestionVersionKnowledgePoint.syllabus_knowledge_point_id,
        )
    )


def unmastered_topic_counts(user_id: int, limit: int):
    name = frozen_topic_name()
    count = func.count(func.distinct(WrongQuestion.id))
    return (
        version_topics(KnowledgePoint.id, name, count)
        .join(
            WrongQuestion,
            WrongQuestion.question_version_id
            == QuestionVersionKnowledgePoint.question_version_id,
        )
        .where(*visible_wrong_conditions(user_id), ~WrongQuestion.mastered)
        .group_by(KnowledgePoint.id, name)
        .order_by(count.desc(), KnowledgePoint.id.asc())
        .limit(limit)
    )


def matches_knowledge_point(point_id):
    """Prefer the recorded revision. Older revisions can lack topic mappings."""
    version = QuestionVersionKnowledgePoint
    recorded = select(version.id).where(
        version.question_version_id == WrongQuestion.question_version_id
    ).correlate_except(version)
    legacy = select(QuestionKnowledgePoint.question_id).where(
        QuestionKnowledgePoint.question_id == WrongQuestion.question_id,
        QuestionKnowledgePoint.knowledge_point_id == point_id,
    ).correlate_except(QuestionKnowledgePoint)
    return or_(
        recorded.where(version.knowledge_point_id == point_id).exists(),
        and_(~recorded.exists(), legacy.exists()),
    )
