from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.v1 import stats as stats_api
from app.api.v1.stats import router
from app.core.database import get_db
from app.core.security import get_current_user


@pytest.fixture(autouse=True)
def allow_diagnosis_outside_exam(monkeypatch):
    monkeypatch.setattr(
        stats_api, "diagnosis_access_blocked", AsyncMock(return_value=False)
    )


def test_background_diagnosis_returns_pending_data_without_waiting_for_provider(
    monkeypatch,
):
    app = FastAPI()
    app.include_router(router)
    db = object()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=17)
    job = AsyncMock(
        return_value={"summary": "即时洞察", "generated": False, "status": "pending"}
    )
    monkeypatch.setattr(stats_api, "get_diagnosis", job)

    with TestClient(app) as client:
        response = client.get("/api/v1/stats/ai-diagnosis?background=true&refresh=true")

    assert response.status_code == 200
    assert response.json()["status"] == "pending"
    assert response.json()["summary"] == "即时洞察"
    job.assert_awaited_once_with(db, 17, refresh=True, poll_only=False)


def test_poll_only_reads_the_existing_job_without_starting_a_second_one(monkeypatch):
    app = FastAPI()
    app.include_router(router)
    db = object()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=17)
    job = AsyncMock(return_value={"summary": "完整洞察", "generated": True})
    monkeypatch.setattr(stats_api, "get_diagnosis", job)

    with TestClient(app) as client:
        response = client.get("/api/v1/stats/ai-diagnosis?poll_only=true")

    assert response.status_code == 200
    assert response.json()["status"] == "ready"
    assert response.json()["generated"] is True
    job.assert_awaited_once_with(db, 17, refresh=False, poll_only=True)


def test_representative_endpoint_validates_revision_and_preserves_exam_gate(
    monkeypatch,
):
    from app.services.ai_teacher_408_service import AIExamInProgressError

    app = FastAPI()
    app.include_router(router)
    db = object()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=17)
    load = AsyncMock(
        return_value={
            "id": 9,
            "question_id": 10,
            "question_version_id": 3,
            "question_type": "single_choice",
            "content": {},
            "answer": "A",
        }
    )
    access = AsyncMock()
    monkeypatch.setattr(
        "app.services.stats_diagnosis_question.load_representative_question", load
    )
    monkeypatch.setattr(
        "app.services.ai_teacher_408_service.assert_ai_answer_access_allowed", access
    )
    with TestClient(app) as client:
        assert (
            client.get(
                "/api/v1/stats/ai-diagnosis/evidence/9?question_version_id=0"
            ).status_code
            == 422
        )
        load.assert_not_awaited()
        response = client.get(
            "/api/v1/stats/ai-diagnosis/evidence/9?question_version_id=3"
        )
        assert (
            response.status_code == 200 and response.json()["question_version_id"] == 3
        )
        load.assert_awaited_once_with(db, 17, 9, 3)
        access.assert_awaited_once_with(db, user_id=17, question_id=10)
        access.side_effect = AIExamInProgressError("考试中不能查看答案")
        response = client.get(
            "/api/v1/stats/ai-diagnosis/evidence/9?question_version_id=3"
        )
        assert response.status_code == 409
        assert "answer" not in response.json()


def test_active_exam_never_returns_cached_or_pending_answer_bearing_insights(
    monkeypatch,
):
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_db] = lambda: object()
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=17)
    monkeypatch.setattr(
        stats_api, "diagnosis_access_blocked", AsyncMock(return_value=True)
    )
    cache_read, job = AsyncMock(), AsyncMock()
    monkeypatch.setattr(stats_api.cache, "get", cache_read)
    monkeypatch.setattr(stats_api, "get_diagnosis", job)
    with TestClient(app) as client:
        for suffix in ("", "?background=true", "?poll_only=true"):
            response = client.get("/api/v1/stats/ai-diagnosis" + suffix)
            assert response.status_code == 200
            assert response.json()["reason"] == "exam_in_progress"
            assert response.json()["weak_points"] == []
        assert client.get("/api/v1/stats/ai-diagnosis/access").json() == {
            "allowed": False
        }
    cache_read.assert_not_awaited()
    job.assert_not_awaited()
