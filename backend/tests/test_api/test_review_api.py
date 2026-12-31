"""Current review grading API contract tests."""

from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock

from fastapi.testclient import TestClient

from app.api.v1 import review
from app.main import app
from app.models.user import User

client = TestClient(app)


def _override_auth_and_db():
    user = MagicMock(spec=User)
    user.id = 1
    db = MagicMock()
    app.dependency_overrides[review.get_current_user] = lambda: user
    app.dependency_overrides[review.get_db] = lambda: db
    return db


def _clear_overrides():
    app.dependency_overrides.clear()


def _review_item(**overrides):
    item = {
        "schedule_id": 7,
        "question_id": 11,
        "question_version_id": 23,
        "occurrence_seq": 2,
        "request_id": "review-request-123",
        "user_answer": "A",
    }
    item.update(overrides)
    return item


def _grade_result(**overrides):
    result = {
        **_review_item(),
        "success": True,
        "error": None,
        "error_code": None,
        "retryable": False,
        "refresh_required": False,
        "is_correct": True,
        "correct_answer": "A",
        "rating": 4,
        "algorithm_version": "retention_v2",
        "review_stage": "maintenance",
        "analysis": "栈是后进先出。",
        "interval_after": 6,
        "ease_factor_after": 2.5,
        "next_review_at": datetime.now(UTC),
        "mastery_percent": 65,
        "mastered": False,
    }
    result.update(overrides)
    return result


class TestGradeBatchAPI:
    def setup_method(self):
        self.db = _override_auth_and_db()

    def teardown_method(self):
        _clear_overrides()

    def test_success(self, monkeypatch):
        service = AsyncMock(
            return_value={
                "results": [_grade_result()],
                "total": 1,
                "correct_count": 1,
                "wrong_count": 0,
            }
        )
        cache_delete = AsyncMock()
        monkeypatch.setattr(review.review_scheduler, "grade_batch_review", service)
        monkeypatch.setattr(review.cache, "delete", cache_delete)
        response = client.post(
            "/api/v1/review/grade-batch", json={"reviews": [_review_item()]}
        )

        assert response.status_code == 200
        body = response.json()
        assert body["results"][0]["question_version_id"] == 23
        assert body["results"][0]["occurrence_seq"] == 2
        assert body["results"][0]["request_id"] == "review-request-123"
        assert body["results"][0]["review_stage"] == "maintenance"
        assert body["results"][0]["algorithm_version"] == "retention_v2"
        assert body["results"][0]["analysis"] == "栈是后进先出。"
        service.assert_awaited_once()
        assert service.await_args.kwargs["session_meta"] is None
        assert [call.args[0] for call in cache_delete.await_args_list] == [
            "review:*:1*",
            "stats:*:1*",
        ]

    def test_forwards_review_timing_session(self, monkeypatch):
        service = AsyncMock(
            return_value={
                "results": [_grade_result()],
                "total": 1,
                "correct_count": 1,
                "wrong_count": 0,
            }
        )
        monkeypatch.setattr(review.review_scheduler, "grade_batch_review", service)
        session = {
            "request_id": "req_segment_01",
            "started_at": "2026-08-08T02:00:00.000Z",
            "finished_at": "2026-08-08T02:05:00.000Z",
            "duration_sec": 280,
        }
        response = client.post(
            "/api/v1/review/grade-batch",
            json={"reviews": [_review_item()], "session": session},
        )

        assert response.status_code == 200
        assert service.await_args.kwargs["session_meta"] == session

    def test_wrong_result_preserves_wrong_question_id(self, monkeypatch):
        service = AsyncMock(
            return_value={
                "results": [
                    _grade_result(
                        is_correct=False,
                        correct_answer="B",
                        wrong_question_id=91,
                    )
                ],
                "total": 1,
                "correct_count": 0,
                "wrong_count": 1,
            }
        )
        monkeypatch.setattr(review.review_scheduler, "grade_batch_review", service)
        monkeypatch.setattr(review.cache, "delete", AsyncMock())

        response = client.post(
            "/api/v1/review/grade-batch",
            json={"reviews": [_review_item()]},
        )

        assert response.status_code == 200
        assert response.json()["results"][0]["wrong_question_id"] == 91

    def test_rejects_missing_immutable_identity(self):
        item = _review_item()
        item.pop("question_version_id")
        item.pop("occurrence_seq")
        item.pop("request_id")
        response = client.post("/api/v1/review/grade-batch", json={"reviews": [item]})
        assert response.status_code == 422

    def test_rejects_empty_batch(self):
        response = client.post("/api/v1/review/grade-batch", json={"reviews": []})
        assert response.status_code == 422

    def test_service_value_error_returns_400(self, monkeypatch):
        monkeypatch.setattr(
            review.review_scheduler,
            "grade_batch_review",
            AsyncMock(side_effect=ValueError("复习题版本已更新，请刷新后重试")),
        )
        response = client.post(
            "/api/v1/review/grade-batch", json={"reviews": [_review_item()]}
        )
        assert response.status_code == 400
        assert response.json()["error"]["message"] == "请求参数有误，请检查后重试"

    def test_missing_algorithm_version_does_not_default_to_sm2(self):
        from app.schemas.review_scheduler import BatchGradeResult

        payload = _grade_result()
        payload.pop("algorithm_version")
        result = BatchGradeResult(**payload)
        assert result.algorithm_version == "unknown"
        assert BatchGradeResult.model_fields["algorithm_version"].default == "unknown"


class TestReviewOverviewAPI:
    def setup_method(self):
        self.db = _override_auth_and_db()

    def teardown_method(self):
        _clear_overrides()

    def test_overview_exposes_exam_budget_and_priority_contract(self, monkeypatch):
        payload = {
            "date": "2026-12-31",
            "today_due_count": 12,
            "today_completed_count": 2,
            "today_remaining_count": 10,
            "today_overdue_count": 3,
            "today_new_due_count": 7,
            "estimated_minutes": 5,
            "recommended_today_count": 8,
            "beyond_recommended_count": 2,
            "budget_source": "study_plan",
            "days_to_exam": 10,
            "exam_phase": "sprint",
            "priority_note": "距目标日 10 天，先完成逾期和薄弱题。",
            "plan_target_date": "2027-01-10",
            "plan_expired": False,
            "batch_size": 10,
            "current_batch_no": 1,
            "total_batch_count": 2,
            "remaining_batch_count": 1,
            "all_question_ids": [1, 2, 3],
            "completed_question_ids": [1],
            "remaining_question_ids": [3, 2],
            "has_due_review": True,
            "is_completed": False,
        }
        monkeypatch.setattr(
            review.review_scheduler,
            "get_today_review_overview",
            AsyncMock(return_value=payload),
        )
        cache_get = AsyncMock(return_value=None)
        cache_set = AsyncMock()
        monkeypatch.setattr(review.cache, "get", cache_get)
        monkeypatch.setattr(review.cache, "set", cache_set)

        response = client.get("/api/v1/review/today/overview")

        assert response.status_code == 200
        body = response.json()
        assert body["budget_source"] == "study_plan"
        assert body["exam_phase"] == "sprint"
        assert body["recommended_today_count"] == 8
        assert body["beyond_recommended_count"] == 2
        assert body["plan_expired"] is False
        assert body["remaining_question_ids"] == [3, 2]
        assert cache_get.await_args.args[0].startswith("review:today_overview:1:")
        assert len(cache_get.await_args.args[0].split(":")) == 4
        assert cache_set.await_args.args[0] == cache_get.await_args.args[0]


class TestReviewVariantsAPI:
    def setup_method(self):
        _override_auth_and_db()

    def teardown_method(self):
        _clear_overrides()

    def test_variants_return_safe_empty_without_candidates(self, monkeypatch):
        from app.services import review_variants

        service = AsyncMock(
            return_value={
                "success": False,
                "reason": "no_candidates",
                "knowledge_points": ["线性表"],
                "variants": [],
            }
        )
        monkeypatch.setattr(review_variants, "get_review_variants", service)

        response = client.get("/api/v1/review/questions/11/variants?limit=3")

        assert response.status_code == 200
        assert response.json() == {
            "success": False,
            "reason": "no_candidates",
            "knowledge_points": ["线性表"],
            "variants": [],
        }
        assert service.await_args.kwargs == {"question_id": 11, "limit": 3}

    def test_variants_validate_limit_bounds(self):
        response = client.get("/api/v1/review/questions/11/variants?limit=9")
        assert response.status_code == 422
