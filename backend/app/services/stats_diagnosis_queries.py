"""Version-bound, user-scoped reads for wrong-book insights."""

from datetime import datetime
from typing import Any

from sqlalchemy import and_, case, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.admin import QuestionVersion, QuestionVersionKnowledgePoint, Subject
from app.models.knowledge_point import KnowledgePoint
from app.models.practice_record import PracticeRecord
from app.models.question import Question
from app.models.review_scheduler import ReviewRecord, ReviewSchedule
from app.models.syllabus import SyllabusKnowledgePoint
from app.models.wrong_question import WrongQuestion

SAMPLE_LIMIT = 12


def diagnosis_scope(user_id: int, since: datetime) -> Any:
    version_subject = (
        select(KnowledgePoint.subject_id)
        .join(QuestionVersionKnowledgePoint)
        .where(QuestionVersionKnowledgePoint.question_version_id == QuestionVersion.id)
        .order_by(
            QuestionVersionKnowledgePoint.position, QuestionVersionKnowledgePoint.id
        )
        .limit(1)
        .correlate(QuestionVersion)
        .scalar_subquery()
    )
    return (
        select(
            WrongQuestion.id.label("wrong_id"),
            WrongQuestion.question_id.label("question_id"),
            WrongQuestion.question_version_id.label("version_id"),
            WrongQuestion.mastered.label("mastered"),
            WrongQuestion.updated_at.label("updated_at"),
            func.coalesce(version_subject, QuestionVersion.subject_id).label(
                "subject_id"
            ),
        )
        .join(
            QuestionVersion,
            and_(
                QuestionVersion.id == WrongQuestion.question_version_id,
                QuestionVersion.question_id == WrongQuestion.question_id,
            ),
        )
        .join(Question, Question.id == WrongQuestion.question_id)
        .where(
            WrongQuestion.user_id == user_id,
            WrongQuestion.is_active.is_(True),
            Question.is_active.is_(True),
            QuestionVersion.is_active.is_(True),
            or_(
                WrongQuestion.mastered.is_(False),
                WrongQuestion.created_at >= since,
                WrongQuestion.last_review_at >= since,
            ),
        )
        .subquery()
    )


def _topic(
    topic_id: str, name: str, subject: str | None, total: int, mastered: int
) -> dict:
    return {
        "topic_id": topic_id,
        "knowledge_point": name,
        "subject": subject or "未分类",
        "total_wrong": total,
        "mastered": mastered,
    }


async def _load_mapped_totals(db: AsyncSession, scope: Any) -> list[dict]:
    name = func.coalesce(SyllabusKnowledgePoint.name_snapshot, KnowledgePoint.name)
    result = await db.execute(
        select(
            KnowledgePoint.id,
            func.max(name),
            Subject.name,
            func.count(func.distinct(scope.c.wrong_id)),
            func.count(func.distinct(case((scope.c.mastered, scope.c.wrong_id)))),
        )
        .select_from(scope)
        .join(
            QuestionVersionKnowledgePoint,
            QuestionVersionKnowledgePoint.question_version_id == scope.c.version_id,
        )
        .join(
            KnowledgePoint,
            KnowledgePoint.id == QuestionVersionKnowledgePoint.knowledge_point_id,
        )
        .outerjoin(
            SyllabusKnowledgePoint,
            SyllabusKnowledgePoint.id
            == QuestionVersionKnowledgePoint.syllabus_knowledge_point_id,
        )
        .outerjoin(Subject, Subject.id == KnowledgePoint.subject_id)
        .group_by(KnowledgePoint.id, Subject.name)
        .order_by(func.count(func.distinct(scope.c.wrong_id)).desc(), KnowledgePoint.id)
    )
    return [
        _topic(f"kp:{key}", name, subject, total, mastered)
        for key, name, subject, total, mastered in result.all()
    ]


async def _load_unmapped_totals(db: AsyncSession, scope: Any) -> list[dict]:
    unmapped = await db.execute(
        select(
            scope.c.subject_id,
            Subject.name,
            func.count(scope.c.wrong_id),
            func.count(case((scope.c.mastered, scope.c.wrong_id))),
        )
        .select_from(scope)
        .outerjoin(Subject, Subject.id == scope.c.subject_id)
        .where(
            ~exists().where(
                QuestionVersionKnowledgePoint.question_version_id == scope.c.version_id
            )
        )
        .group_by(scope.c.subject_id, Subject.name)
    )
    return [
        _topic(
            f"subject:{key}", f"{name or '未分类'}（知识点待补）", name, total, mastered
        )
        for key, name, total, mastered in unmapped.all()
    ]


async def load_topic_totals(db: AsyncSession, scope: Any) -> list[dict]:
    return await _load_mapped_totals(db, scope) + await _load_unmapped_totals(db, scope)


def _attempt_totals(
    model: Any,
    time_column: Any,
    user_id: int,
    since: datetime,
    until: datetime,
    scope: Any,
) -> Any:
    return (
        select(
            model.question_version_id.label("version_id"),
            func.count(model.id).label("attempts"),
            func.sum(case((model.is_correct.is_(False), 1), else_=0)).label("failures"),
        )
        .join(
            scope,
            and_(
                scope.c.version_id == model.question_version_id,
                scope.c.question_id == model.question_id,
            ),
        )
        .where(model.user_id == user_id, time_column >= since, time_column <= until)
        .group_by(model.question_version_id)
        .subquery()
    )


def _ranked_sample(scope: Any, user_id: int, since: datetime, now: datetime) -> Any:
    practice = _attempt_totals(
        PracticeRecord, PracticeRecord.answered_at, user_id, since, now, scope
    )
    review = _attempt_totals(
        ReviewRecord, ReviewRecord.reviewed_at, user_id, since, now, scope
    )
    failures = func.coalesce(practice.c.failures, 0) + func.coalesce(
        review.c.failures, 0
    )
    due = exists().where(
        ReviewSchedule.user_id == user_id,
        ReviewSchedule.question_id == scope.c.question_id,
        ReviewSchedule.question_version_id == scope.c.version_id,
        ReviewSchedule.is_active.is_(True),
        ReviewSchedule.mastered.is_(False),
        ReviewSchedule.next_review_at <= now,
    )
    priority = (
        scope.c.mastered.asc(),
        due.desc(),
        failures.desc(),
        scope.c.updated_at.desc(),
        scope.c.wrong_id.desc(),
    )
    return (
        select(
            scope,
            failures.label("failures"),
            due.label("due"),
            func.coalesce(practice.c.attempts, 0).label("practice_attempts"),
            func.coalesce(review.c.attempts, 0).label("review_attempts"),
            func.row_number()
            .over(partition_by=scope.c.subject_id, order_by=priority)
            .label("subject_rank"),
        )
        .outerjoin(practice, practice.c.version_id == scope.c.version_id)
        .outerjoin(review, review.c.version_id == scope.c.version_id)
        .subquery()
    )


async def load_sample(
    db: AsyncSession,
    scope: Any,
    user_id: int,
    since: datetime,
    now: datetime,
) -> list[Any]:
    ranked = _ranked_sample(scope, user_id, since, now)
    selected = (
        select(ranked)
        .order_by(
            ranked.c.mastered,
            ranked.c.subject_rank,
            ranked.c.due.desc(),
            ranked.c.failures.desc(),
            ranked.c.updated_at.desc(),
            ranked.c.wrong_id,
        )
        .limit(SAMPLE_LIMIT)
        .subquery()
    )
    rows = await db.execute(
        select(
            WrongQuestion,
            QuestionVersion,
            selected.c.failures,
            selected.c.due,
            selected.c.practice_attempts,
            selected.c.review_attempts,
        )
        .join(selected, selected.c.wrong_id == WrongQuestion.id)
        .join(QuestionVersion, QuestionVersion.id == selected.c.version_id)
        .order_by(
            selected.c.mastered,
            selected.c.subject_rank,
            selected.c.due.desc(),
            selected.c.failures.desc(),
            selected.c.wrong_id,
        )
    )
    return rows.all()


async def load_scope_counts(db: AsyncSession, scope: Any) -> dict:
    row = (
        await db.execute(
            select(
                func.count(scope.c.wrong_id),
                func.count(case((scope.c.mastered.is_(False), scope.c.wrong_id))),
            )
        )
    ).one()
    return {"total_wrong": row[0], "unmastered": row[1]}
