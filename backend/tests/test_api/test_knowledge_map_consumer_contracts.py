"""HTTP/schema wiring for the current knowledge-map consumers."""

from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.api.v1.knowledge_map import router
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.knowledge_point import KnowledgePoint
from tests.test_services.test_knowledge_map_compatibility import _make_database, _seed


@pytest.mark.asyncio
@pytest.mark.parametrize("resource", ["overview", "subjects", "points"])
async def test_current_consumer_get_serializes_real_isolated_service(
    tmp_path, resource
):
    engine, factory = await _make_database(tmp_path)
    try:
        ids = await _seed(factory)
        app = FastAPI()
        app.include_router(router)

        async def database():
            async with factory() as db:
                yield db
                assert not db.new and not db.dirty and not db.deleted

        app.dependency_overrides[get_db] = database
        app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=9)
        point_id = ids["ds"] if resource == "subjects" else 1
        path = (
            "/api/v1/knowledge-map/overview"
            if resource == "overview"
            else f"/api/v1/knowledge-map/{resource}/{point_id}"
        )
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            response = await client.get(path)
        assert response.status_code == 200
        data = response.json()
        assert data["scope"] == "exam408"
        assert data["syllabus_version"]["code"] == "active-2026"
        if resource == "overview":
            summary = data["subjects"][0]
            assert summary["subject_id"] == ids["ds"]
            assert summary["trainable_question_count"] == 1
            assert {
                "subject_code",
                "subject_name",
                "status",
                "mastery_score",
                "confidence",
                "total_knowledge_points",
                "trainable_knowledge_points",
                "observed_knowledge_points",
                "reliable_knowledge_points",
                "weak_knowledge_points",
                "attempt_count",
                "correct_count",
                "accuracy",
                "coverage_ratio",
            }.issubset(summary)
        elif resource == "subjects":
            assert data["subject"]["subject_id"] == ids["ds"]
            assert data["subject"]["trainable_question_count"] == 1
            assert [node["knowledge_point_id"] for node in data["nodes"]] == [1, 2]
            assert data["nodes"][0]["direct_child_count"] == 1
            assert data["nodes"][0]["subtree_trainable_question_count"] == 1
            assert data["nodes"][1]["trainable_question_count"] == 1
            assert data["nodes"][1]["subtree_trainable_question_count"] == 1
            assert {
                "knowledge_point_id",
                "name",
                "parent_id",
                "depth",
                "direct_child_count",
                "has_children",
                "is_leaf",
                "descendant_count",
                "ancestor_ids",
                "subtree_trainable_knowledge_points",
                "subtree_status",
                "status",
                "mastery_score",
                "confidence",
                "attempt_count",
                "correct_count",
                "wrong_count",
                "subtree_attempt_count",
                "subtree_correct_count",
                "subtree_wrong_count",
                "accuracy",
            }.issubset(data["nodes"][1])
        else:
            assert data["knowledge_point_id"] == 1
            assert data["direct_children"][0]["knowledge_point_id"] == 2
            assert data["practice_route_params"]["include_descendants"] == 1
            assert data["practice_route_params"]["subject_id"] == ids["ds"]
            assert data["subtree_attempt_count"] == 0
            assert data["subtree_correct_count"] == 0
            assert data["subtree_wrong_count"] == 0
            assert data["recent_answers"] == []
    finally:
        await engine.dispose()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/knowledge-map/overview",
        "/api/v1/knowledge-map/subjects/10",
    ],
)
async def test_learner_routes_require_authenticated_user(path):
    app = FastAPI()
    app.include_router(router)

    async def database():
        yield None

    app.dependency_overrides[get_db] = database
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.get(path)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("resource", "message"),
    [
        ("subjects", "408 科目不存在、已停用或不在当前产品范围"),
        ("points", "知识点不存在、已停用或不属于当前 408 范围"),
    ],
)
async def test_missing_or_invalid_consumer_id_keeps_http_contract(
    tmp_path, resource, message
):
    engine, factory = await _make_database(tmp_path)
    try:
        await _seed(factory)
        app = FastAPI()
        app.include_router(router)

        async def database():
            async with factory() as db:
                yield db

        app.dependency_overrides[get_db] = database
        app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=9)
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            missing = await client.get(f"/api/v1/knowledge-map/{resource}/99999")
            invalid = await client.get(
                f"/api/v1/knowledge-map/{resource}/not-an-integer"
            )
        assert missing.status_code == 404
        assert missing.json() == {"detail": message}
        assert invalid.status_code == 422
        assert invalid.json()["detail"][0]["loc"][0] == "path"
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_inactive_point_returns_404_and_other_users_see_empty_personal_state(
    tmp_path,
):
    from app.models.user_knowledge_state import UserKnowledgeState

    engine, factory = await _make_database(tmp_path)
    try:
        ids = await _seed(factory)
        async with factory() as db:
            db.add(
                UserKnowledgeState(
                    user_id=9,
                    knowledge_point_id=2,
                    subject_id=ids["ds"],
                    attempt_count=4,
                    correct_count=1,
                    wrong_count=3,
                    mastery_score=20,
                    confidence=0.9,
                )
            )
            point = await db.get(KnowledgePoint, 1)
            point.is_active = False
            await db.commit()
        app = FastAPI()
        app.include_router(router)

        async def database():
            async with factory() as db:
                yield db

        app.dependency_overrides[get_db] = database
        app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=19)
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            inactive = await client.get("/api/v1/knowledge-map/points/1")
            mapped = await client.get(f"/api/v1/knowledge-map/subjects/{ids['ds']}")
        assert inactive.status_code == 404
        assert mapped.status_code == 200
        node = mapped.json()["nodes"][0]
        assert node["knowledge_point_id"] == 2
        assert node["trainable_question_count"] == 1
        assert (
            node["attempt_count"] == node["correct_count"] == node["wrong_count"] == 0
        )
        assert (
            node["subtree_attempt_count"]
            == node["subtree_correct_count"]
            == node["subtree_wrong_count"]
            == 0
        )
        assert node["status"] == "no_data"
    finally:
        await engine.dispose()
