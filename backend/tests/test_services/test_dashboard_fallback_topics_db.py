"""Frozen-revision topic fallbacks must execute against a real database."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

import app.models  # noqa: F401 - register relationships before create_all
from app.api.v1 import wrong_questions as api
from app.core.database import Base
from app.models.admin import (
    QuestionVersion,
    QuestionVersionKnowledgePoint,
    Subject,
)
from app.models.knowledge_point import KnowledgePoint
from app.models.question import Question
from app.models.question_knowledge_point import QuestionKnowledgePoint
from app.models.syllabus import SyllabusKnowledgePoint, SyllabusVersion
from app.models.user import User
from app.models.user_knowledge_state import UserKnowledgeState
from app.models.wrong_question import WrongQuestion
from app.services import dashboard_insights_service as svc
from app.services import stats_service


async def _make_database(tmp_path):
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{tmp_path / 'fallback-topics.db'}",
        connect_args={"timeout": 30},
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    return engine, async_sessionmaker(engine, expire_on_commit=False)


def _question(question_id: int) -> list:
    return [
        Question(
            id=question_id,
            subject_id=2,
            question_type="single_choice",
            content={},
            answer="A",
            difficulty=3,
            is_active=True,
        ),
        QuestionVersion(
            id=question_id,
            question_id=question_id,
            version=1,
            subject_id=2,
            question_type="single_choice",
            content={},
            answer="A",
            difficulty=3,
            is_active=True,
        ),
    ]


def _wrong(user_id, question_id, *, review_count=0, mastered=False, active=True):
    return WrongQuestion(
        user_id=user_id,
        question_id=question_id,
        question_version_id=question_id,
        review_count=review_count,
        mastered=mastered,
        is_active=active,
    )


async def _seed(session_factory) -> None:
    async with session_factory() as db:
        db.add_all(
            [
                User(id=1, openid="fallback-user-1"),
                User(id=2, openid="fallback-user-2"),
                Subject(id=1, code="exam408", name="408", path="exam408", level=1),
                Subject(
                    id=2,
                    parent_id=1,
                    code="ds",
                    name="数据结构",
                    path="exam408/ds",
                    level=2,
                ),
            ]
        )
        await db.flush()
        db.add_all(
            [
                KnowledgePoint(id=1, subject_id=2, name="当前名", normalized_name="a"),
                KnowledgePoint(id=2, subject_id=2, name="B名", normalized_name="b"),
                KnowledgePoint(id=3, subject_id=2, name="C名", normalized_name="c"),
                SyllabusVersion(
                    id=1,
                    code="s2026",
                    name="2026",
                    root_subject_id=1,
                    effective_year=2026,
                    status="draft",
                ),
            ]
        )
        await db.flush()
        db.add(
            SyllabusKnowledgePoint(
                id=1,
                syllabus_version_id=1,
                knowledge_point_id=1,
                subject_id=2,
                name_snapshot="冻结名",
                normalized_name_snapshot="frozen",
            )
        )
        for question_id in range(10, 17):
            db.add_all(_question(question_id))
        await db.flush()
        db.add_all(
            [
                QuestionVersionKnowledgePoint(
                    question_version_id=10,
                    knowledge_point_id=1,
                    syllabus_knowledge_point_id=1,
                ),
                *[
                    QuestionVersionKnowledgePoint(
                        question_version_id=question_id, knowledge_point_id=2
                    )
                    for question_id in (11, 12, 13, 14, 15)
                ],
                QuestionVersionKnowledgePoint(
                    question_version_id=16, knowledge_point_id=3
                ),
                _wrong(1, 10, review_count=1),
                _wrong(1, 11, review_count=1),
                _wrong(1, 12, review_count=1),
                _wrong(1, 13, review_count=1, mastered=True),
                _wrong(2, 14, review_count=1),
                _wrong(1, 15, review_count=1, active=False),
                _wrong(1, 16, review_count=1),
            ]
        )
        await db.commit()


@pytest.mark.asyncio
async def test_weak_topic_fallback_runs_and_uses_frozen_names(tmp_path):
    engine, session_factory = await _make_database(tmp_path)
    try:
        await _seed(session_factory)
        async with session_factory() as db:
            result = await svc.compute_weak_topic_ranking(db, 1)
    finally:
        await engine.dispose()

    assert [(i["name"], i["wrong_count"]) for i in result["items"]] == [
        ("B名", 2),
        ("冻结名", 1),
        ("C名", 1),
    ]
    assert [i["knowledge_point_id"] for i in result["items"]] == [2, 1, 3]
    assert all(i["unmastered_only"] for i in result["items"])


@pytest.mark.asyncio
async def test_repeat_wrong_top_topics_runs_and_filters(tmp_path):
    engine, session_factory = await _make_database(tmp_path)
    try:
        await _seed(session_factory)
        async with session_factory() as db:
            result = await svc.compute_repeat_wrong_analysis(db, 1)
    finally:
        await engine.dispose()

    assert result["top_repeat_topics"] == [
        {"name": "B名", "count": 2},
        {"name": "冻结名", "count": 1},
        {"name": "C名", "count": 1},
    ]


@pytest.mark.asyncio
async def test_report_topics_open_matching_book_pages_and_navigation(tmp_path):
    engine, sessions = await _make_database(tmp_path)
    try:
        await _seed(sessions)
        async with sessions() as db:
            # The live question moved to a different point after the attempt.
            db.add(QuestionKnowledgePoint(question_id=10, knowledge_point_id=2))
            (await db.get(Question, 16)).review_status = "draft"
            db.add_all([
                UserKnowledgeState(user_id=1, subject_id=2, knowledge_point_id=kp,
                                   attempt_count=4, wrong_count=3, mastery_score=10)
                for kp in (1, 2, 3)
            ])
            await db.commit()
            memory = (await stats_service.get_forgetting_trends(db, 1))["top_forgotten_topics"]
            weak = (await svc.compute_weak_topic_ranking(db, 1))["items"]
            assert [(row["topic"], row["count"]) for row in memory] == [("B名", 2), ("冻结名", 1)]
            assert {row["knowledge_point_id"]: row["in_book"] for row in weak} == {1: True, 2: True, 3: False}
            app = FastAPI()
            app.include_router(api.router)
            app.dependency_overrides[api.get_db] = lambda: db
            app.dependency_overrides[api.get_current_user] = lambda: SimpleNamespace(id=1)
            base = api.API_V1_PREFIX + "/wrong-questions"
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                async def verify(params, expected):
                    async def get(path, **extra):
                        response = await client.get(base + path, params={**params, **extra})
                        assert response.status_code == 200, response.text
                        return response.json()

                    pages = [await get("", page=i + 1, page_size=1) for i in range(len(expected))]
                    assert all(page["total"] == len(expected) for page in pages)
                    assert {page["items"][0]["question_id"] for page in pages} == expected
                    ids = [page["items"][0]["id"] for page in pages]
                    assert (await get("/navigation"))["ids"] == ids
                    assert (await get("/task-flow"))["summary"]["total_count"] == len(expected)

                for row, expected in zip(memory, [{11, 12}, {10}], strict=True):
                    await verify({"topic": row["topic"], "knowledge_point_id": row["knowledge_point_id"],
                                  "unmastered_only": True}, expected)
                await verify({"topic": "当前名", "knowledge_point_id": 1, "subject_id": 2}, {10})
                await verify({"topic": "B名", "knowledge_point_id": 2}, {11, 12, 13})
                await verify({"topic": "冻结名"}, {10})
                # A legacy version has no mapping. Its current point shares a
                # name with another point and should be matched by ID only.
                db.add_all(_question(17))
                db.add(KnowledgePoint(id=4, subject_id=2, name="B名", normalized_name="legacy"))
                await db.flush()
                db.add(QuestionKnowledgePoint(question_id=17, knowledge_point_id=4))
                db.add(_wrong(1, 17))
                await db.commit()
                await verify({"topic": "B名", "knowledge_point_id": 4}, {17})
                await verify({"topic": "B名", "knowledge_point_id": 2, "unmastered_only": True}, {11, 12})
                assert (await client.get(base, params={"knowledge_point_id": 0})).status_code == 422
    finally:
        await engine.dispose()
