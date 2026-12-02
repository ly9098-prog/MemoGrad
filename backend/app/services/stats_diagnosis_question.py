"""Read-only representative questions pinned to the insight's source revision."""

from fastapi import HTTPException
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.admin import QuestionVersion
from app.models.exam import ExamAttempt
from app.models.question import Question
from app.models.wrong_question import WrongQuestion
from app.services.question_revision_service import (
    QuestionRevisionView,
    load_revision_kp_names,
    load_revision_views,
)


async def diagnosis_access_blocked(db: AsyncSession, user_id: int) -> bool:
    return (
        await db.scalar(
            select(ExamAttempt.id)
            .where(
                ExamAttempt.user_id == user_id,
                ExamAttempt.status == "in_progress",
            )
            .limit(1)
        )
        is not None
    )


async def load_representative_question(
    db: AsyncSession,
    user_id: int,
    wrong_id: int,
    version_id: int,
) -> dict:
    wrong = (
        await db.execute(
            select(WrongQuestion)
            .join(Question, Question.id == WrongQuestion.question_id)
            .join(
                QuestionVersion,
                and_(
                    QuestionVersion.id == WrongQuestion.question_version_id,
                    QuestionVersion.question_id == WrongQuestion.question_id,
                ),
            )
            .where(
                WrongQuestion.id == wrong_id,
                WrongQuestion.user_id == user_id,
                WrongQuestion.is_active.is_(True),
                Question.is_active.is_(True),
                Question.review_status == "approved",
                QuestionVersion.is_active.is_(True),
                WrongQuestion.question_version_id == version_id,
            )
        )
    ).scalar_one_or_none()
    if wrong is None:
        raise HTTPException(404, "分析依据已变更或不可用，请返回错题本更新洞察")
    revision = (await load_revision_views(db, [version_id]))[version_id]
    knowledge_points = (await load_revision_kp_names(db, [version_id])).get(
        version_id, []
    )
    return _project_question(wrong, revision, knowledge_points)


def _project_question(
    wrong: WrongQuestion,
    revision: QuestionRevisionView,
    knowledge_points: list[str],
) -> dict:
    subject = revision.subject_ref
    return {
        "id": wrong.id,
        "question_id": wrong.question_id,
        "question_version_id": revision.question_version_id,
        "question_type": revision.question_type,
        "subject_id": revision.subject_id,
        "subject_code": subject.code if subject else None,
        "subject_name": subject.name if subject else None,
        "content": revision.content,
        "options": revision.options,
        "answer": revision.answer,
        "analysis": revision.analysis,
        "image_url": revision.image_url,
        "knowledge_points": knowledge_points,
        "wrong_answer": wrong.wrong_answer,
    }
