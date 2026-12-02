"""Build bounded evidence without sending account identifiers to a model."""

import json
from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.answer_grounding import build_answer_grounding
from app.models.practice_record import PracticeRecord
from app.models.review_scheduler import ReviewRecord
from app.services import stats_diagnosis_queries as queries
from app.services.stats_diagnosis_history import load_histories, load_sample_topics

TOPIC_LIMIT = 24
EVIDENCE_CHAR_LIMIT = 32000


def bounded_text(value: object, limit: int) -> str:
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return text[:limit]


def _question_evidence(
    row: Any,
    index: int,
    topic_ids: dict,
    practice: dict,
    reviews: dict,
) -> dict:
    wrong, version, failures, due, practice_count, review_count = row
    grounding = build_answer_grounding(
        question_type=version.question_type,
        content=version.content,
        options=version.options,
        correct_answer=version.answer,
        user_answer=wrong.wrong_answer,
    )
    return {
        "evidence_id": f"e{index + 1}",
        "wrong_question_id": wrong.id,
        "question_id": wrong.question_id,
        "question_version_id": version.id,
        "topic_ids": topic_ids.get(version.id, [f"subject:{version.subject_id}"])[:8],
        "question_type": version.question_type,
        "stem": bounded_text(version.content, 1200),
        "options": bounded_text(version.options, 900),
        "correct_answer": bounded_text(version.answer, 500),
        "wrong_answer": bounded_text(wrong.wrong_answer or "", 500),
        "answer_comparison": bounded_text(grounding, 1800),
        "reference_analysis": bounded_text(version.analysis or "", 800),
        "mastered": wrong.mastered,
        "due": bool(due),
        "recorded_failures": int(failures),
        "practice_attempts": int(practice_count),
        "review_attempts": int(review_count),
        "practice_history": practice.get(version.id, []),
        "review_history": reviews.get(version.id, []),
        "text_truncated": any(
            len(bounded_text(value, 100000)) > limit
            for value, limit in [
                (version.content, 1200),
                (version.options, 900),
                (version.answer, 500),
                (wrong.wrong_answer or "", 500),
                (version.analysis or "", 800),
                (grounding, 1800),
            ]
        ),
    }


async def load_diagnosis_evidence(
    db: AsyncSession,
    user_id: int,
    since: datetime,
    now: datetime,
) -> dict:
    scope = queries.diagnosis_scope(user_id, since)
    counts = await queries.load_scope_counts(db, scope)
    topics = await queries.load_topic_totals(db, scope)
    rows = await queries.load_sample(db, scope, user_id, since, now)
    version_ids = [row[1].id for row in rows]
    topic_ids = await load_sample_topics(db, version_ids)
    practice = await load_histories(
        db, PracticeRecord, PracticeRecord.answered_at, user_id, version_ids, since, now
    )
    reviews = await load_histories(
        db, ReviewRecord, ReviewRecord.reviewed_at, user_id, version_ids, since, now
    )
    evidence = [
        _question_evidence(row, index, topic_ids, practice, reviews)
        for index, row in enumerate(rows)
    ]
    evidence = _bounded_evidence(evidence)
    sampled_topics = {key for item in evidence for key in item["topic_ids"]}
    topics.sort(
        key=lambda topic: (
            topic["topic_id"] not in sampled_topics,
            topic["mastered"] / topic["total_wrong"],
            -topic["total_wrong"],
        )
    )
    return {
        **counts,
        "period_days": 60,
        "sample_limit": queries.SAMPLE_LIMIT,
        "topic_count": len(topics),
        "topics": topics[:TOPIC_LIMIT],
        "evidence": evidence,
    }


def _bounded_evidence(evidence: list[dict]) -> list[dict]:
    bounded = []
    chars = 0
    for item in evidence:
        size = len(json.dumps(item, ensure_ascii=False))
        if chars + size > EVIDENCE_CHAR_LIMIT:
            continue
        bounded.append(item)
        chars += size
    return bounded


def provider_payload(payload: dict) -> dict:
    return {
        **payload,
        "evidence": [
            {
                key: value
                for key, value in item.items()
                if key
                not in {"wrong_question_id", "question_id", "question_version_id"}
            }
            for item in payload["evidence"]
        ],
    }
