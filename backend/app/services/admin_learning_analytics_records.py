from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.admin import QuestionVersion
from app.models.practice_record import PracticeRecord
from app.models.wrong_question import WrongQuestion
from app.schemas.admin_learning_analytics import (
    LearningQuestionSnapshot,
    PracticeRecordDetail,
    PracticeRecordListItem,
    WrongQuestionListItem,
)
from app.services.admin_learning_analytics_common import (
    practice_window,
    require_learning_user,
)
from app.services.audit_question_resolver import extract_question_content_text
from app.services.question_revision_service import (
    QuestionRevisionView,
    load_revision_views,
)


def question_snapshot(
    question_id: int,
    revision_id: int | None,
    revisions: dict[int, QuestionRevisionView],
    *,
    include_solution: bool = False,
) -> LearningQuestionSnapshot:
    revision = revisions.get(int(revision_id or 0))
    if revision is None:
        return LearningQuestionSnapshot(
            available=False,
            question_id=question_id,
            question_version_id=revision_id,
        )
    subject = revision.subject_ref
    return LearningQuestionSnapshot(
        available=True,
        question_id=question_id,
        question_version_id=revision.question_version_id,
        version=revision.version,
        subject_name=getattr(subject, "name", None),
        question_type=revision.question_type,
        content=revision.content,
        content_text=extract_question_content_text(revision.content),
        options=revision.options,
        answer=revision.answer if include_solution else None,
        analysis=revision.analysis if include_solution else None,
        difficulty=revision.difficulty,
        image_url=revision.image_url,
        source=revision.source,
    )


async def list_practice_records(
    db: AsyncSession,
    *,
    user_id: int,
    page: int,
    page_size: int,
    start: datetime,
    end: datetime,
    subject_id: int | None = None,
    is_correct: bool | None = None,
    mode: str | None = None,
) -> tuple[list[PracticeRecordListItem], int]:
    await require_learning_user(db, user_id)
    conditions = [
        PracticeRecord.user_id == user_id,
        *practice_window(start, end, subject_id),
    ]
    if is_correct is not None:
        conditions.append(PracticeRecord.is_correct.is_(is_correct))
    if mode:
        conditions.append(PracticeRecord.mode == mode)
    total = int(
        await db.scalar(
            select(func.count()).select_from(PracticeRecord).where(*conditions)
        )
        or 0
    )
    result = await db.execute(
        select(PracticeRecord)
        .where(*conditions)
        .order_by(PracticeRecord.answered_at.desc(), PracticeRecord.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    records = list(result.scalars().all())
    revisions = await load_revision_views(
        db, [record.question_version_id for record in records]
    )
    return [_practice_record_item(record, revisions) for record in records], total


def _practice_record_item(
    record: PracticeRecord,
    revisions: dict[int, QuestionRevisionView],
    *,
    include_solution: bool = False,
) -> PracticeRecordListItem:
    return PracticeRecordListItem(
        id=record.id,
        answered_at=record.answered_at,
        subject_id=record.subject_id,
        question_type=record.question_type,
        user_answer=record.user_answer,
        is_correct=record.is_correct,
        used_time=record.used_time,
        mode=record.mode,
        projection_state=record.projection_state,
        practice_session_id=record.practice_session_id,
        question=question_snapshot(
            record.question_id,
            record.question_version_id,
            revisions,
            include_solution=include_solution,
        ),
    )


async def get_practice_record(
    db: AsyncSession, *, user_id: int, record_id: int
) -> PracticeRecordDetail:
    await require_learning_user(db, user_id)
    record = await db.scalar(
        select(PracticeRecord).where(
            PracticeRecord.id == record_id,
            PracticeRecord.user_id == user_id,
        )
    )
    if record is None:
        raise ValueError("答题记录不存在")
    revisions = await load_revision_views(db, [record.question_version_id])
    base = _practice_record_item(
        record,
        revisions,
        include_solution=True,
    )
    return PracticeRecordDetail(
        **base.model_dump(),
        answer_timing=record.answer_timing,
    )


async def list_wrong_questions(
    db: AsyncSession,
    *,
    user_id: int,
    page: int,
    page_size: int,
    wrong_status: str,
    subject_id: int | None = None,
) -> tuple[list[WrongQuestionListItem], int]:
    await require_learning_user(db, user_id)
    conditions = [WrongQuestion.user_id == user_id]
    if subject_id is not None:
        conditions.append(
            WrongQuestion.question_version_id.in_(
                select(QuestionVersion.id).where(
                    QuestionVersion.subject_id == subject_id
                )
            )
        )
    if wrong_status == "active":
        conditions.extend(
            [WrongQuestion.is_active.is_(True), WrongQuestion.mastered.is_(False)]
        )
    elif wrong_status == "mastered":
        conditions.extend(
            [WrongQuestion.is_active.is_(True), WrongQuestion.mastered.is_(True)]
        )
    elif wrong_status == "removed":
        conditions.append(WrongQuestion.is_active.is_(False))
    total = int(
        await db.scalar(
            select(func.count()).select_from(WrongQuestion).where(*conditions)
        )
        or 0
    )
    result = await db.execute(
        select(WrongQuestion)
        .where(*conditions)
        .order_by(WrongQuestion.updated_at.desc(), WrongQuestion.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = list(result.scalars().all())
    revisions = await load_revision_views(
        db, [row.question_version_id for row in rows]
    )
    counts_by_question: dict[int, int] = {}
    if rows:
        version_ids = [row.question_version_id for row in rows]
        attempt_rows = (
            await db.execute(
                select(
                    PracticeRecord.question_id,
                    PracticeRecord.question_version_id,
                    func.count(PracticeRecord.id),
                )
                .where(
                    PracticeRecord.user_id == user_id,
                    PracticeRecord.is_correct.is_(False),
                    PracticeRecord.question_id.in_([row.question_id for row in rows]),
                    PracticeRecord.question_version_id.in_(version_ids),
                )
                .group_by(
                    PracticeRecord.question_id,
                    PracticeRecord.question_version_id,
                )
            )
        ).all()
        counts_by_question = {
            (int(question_id), int(question_version_id)): int(count or 0)
            for question_id, question_version_id, count in attempt_rows
        }
    items = [
        WrongQuestionListItem(
            id=row.id,
            question_id=row.question_id,
            question_version_id=row.question_version_id,
            wrong_answer=row.wrong_answer,
            error_type=row.error_type,
            review_count=row.review_count,
            last_review_at=row.last_review_at,
            mastered=row.mastered,
            mastered_at=row.mastered_at,
            is_active=row.is_active,
            removed_at=row.removed_at,
            created_at=row.created_at,
            updated_at=row.updated_at,
            wrong_attempt_count=counts_by_question.get(
                (row.question_id, row.question_version_id), 0
            ),
            question=question_snapshot(
                row.question_id, row.question_version_id, revisions
            ),
        )
        for row in rows
    ]
    return items, total
