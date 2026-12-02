"""Bounded revision histories and knowledge-point links for sampled questions."""

from datetime import datetime
from typing import Any

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.admin import QuestionVersion, QuestionVersionKnowledgePoint

HISTORY_LIMIT = 3


async def load_histories(
    db: AsyncSession,
    model: Any,
    time_column: Any,
    user_id: int,
    version_ids: list[int],
    since: datetime,
    until: datetime,
) -> dict[int, list[dict]]:
    if not version_ids:
        return {}
    ranked = (
        select(
            model.question_version_id.label("version_id"),
            model.user_answer,
            model.is_correct,
            time_column.label("answered_at"),
            func.row_number()
            .over(
                partition_by=model.question_version_id,
                order_by=(time_column.desc(), model.id.desc()),
            )
            .label("recent_rank"),
        )
        .join(
            QuestionVersion,
            and_(
                QuestionVersion.id == model.question_version_id,
                QuestionVersion.question_id == model.question_id,
            ),
        )
        .where(
            model.user_id == user_id,
            model.question_version_id.in_(version_ids),
            time_column >= since,
            time_column <= until,
        )
        .subquery()
    )
    rows = await db.execute(
        select(ranked)
        .where(ranked.c.recent_rank <= HISTORY_LIMIT)
        .order_by(ranked.c.version_id, ranked.c.recent_rank)
    )
    return _project_history(rows.mappings())


def _project_history(rows: Any) -> dict[int, list[dict]]:
    history = {}
    for row in rows:
        history.setdefault(row["version_id"], []).append(
            {
                "user_answer": str(row["user_answer"] or "")[:240],
                "is_correct": row["is_correct"],
                "answered_at": row["answered_at"].isoformat(),
            }
        )
    return history


async def load_sample_topics(
    db: AsyncSession, version_ids: list[int]
) -> dict[int, list[str]]:
    rows = await db.execute(
        select(
            QuestionVersionKnowledgePoint.question_version_id,
            QuestionVersionKnowledgePoint.knowledge_point_id,
        )
        .where(QuestionVersionKnowledgePoint.question_version_id.in_(version_ids))
        .order_by(
            QuestionVersionKnowledgePoint.position, QuestionVersionKnowledgePoint.id
        )
    )
    topics = {}
    for version_id, topic_id in rows.all():
        topics.setdefault(version_id, []).append(f"kp:{topic_id}")
    return topics
