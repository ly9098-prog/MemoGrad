from datetime import timedelta

import pytest
from fastapi import Request, Response
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import app.models  # noqa: F401 - register the complete metadata before create_all
from app.core import admin_security
from app.core.admin_security import AdminPrincipal, get_current_admin
from app.core.database import Base, get_db
from app.core.time_utils import utcnow
from app.main import app
from app.models.admin import AdminUser, QuestionVersion, Subject
from app.models.practice_record import PracticeRecord
from app.models.practice_session import PracticeSession
from app.models.question import Question
from app.models.refresh_token import RefreshToken
from app.models.review_scheduler import ReviewRecord, ReviewSchedule
from app.models.user import User
from app.models.wrong_question import WrongQuestion
from app.services import token_service

client = TestClient(app)
_PERMISSIONS = {
    "audit:read",
    "user-security:read",
    "learning:read",
    "learning:detail",
}


@pytest.fixture
def learning_api(tmp_path, monkeypatch):
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{tmp_path / 'learning-security.db'}",
        poolclass=NullPool,
    )
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async def prepare():
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        async with sessions() as db:
            admin = AdminUser(
                id=1,
                username="auditor",
                password_hash="unused",
                is_active=True,
                role_id=1,
            )
            db.add(admin)
            db.add(
                Subject(
                    id=1,
                    code="data_structure",
                    name="数据结构",
                    level=1,
                    path="data_structure",
                    sort_order=1,
                )
            )
            db.add(
                User(
                    id=1,
                    nickname="学习者",
                    is_banned=False,
                    lifecycle_status="active",
                )
            )
            db.add(
                User(
                    id=2,
                    nickname="其他用户",
                    is_banned=False,
                    lifecycle_status="active",
                )
            )
            await db.flush()
            db.add(
                Question(
                    id=1,
                    subject_id=1,
                    question_type="single_choice",
                    content={"stem": "栈的特点是？"},
                    options={"A": "先进后出", "B": "先进先出"},
                    answer="A",
                )
            )
            db.add(
                Question(
                    id=2,
                    subject_id=1,
                    question_type="single_choice",
                    content={"stem": "队列的特点是？"},
                    options={"A": "先进先出", "B": "先进后出"},
                    answer="A",
                )
            )
            await db.flush()
            db.add(
                QuestionVersion(
                    id=101,
                    question_id=1,
                    version=1,
                    subject_id=1,
                    question_type="single_choice",
                    is_active=True,
                    content={"stem": "栈的特点是？"},
                    options={"A": "先进后出", "B": "先进先出"},
                    answer="A",
                    analysis="栈遵循后进先出。",
                    difficulty=2,
                    change_source="test",
                )
            )
            db.add(
                QuestionVersion(
                    id=102,
                    question_id=2,
                    version=1,
                    subject_id=1,
                    question_type="single_choice",
                    is_active=True,
                    content={"stem": "队列的特点是？"},
                    options={"A": "先进先出", "B": "先进后出"},
                    answer="A",
                    difficulty=2,
                    change_source="test",
                )
            )
            await db.flush()
            answered_at = utcnow() - timedelta(days=1)
            db.add(
                PracticeRecord(
                    id=1,
                    user_id=1,
                    question_id=1,
                    question_version_id=101,
                    subject_id=1,
                    question_type="single_choice",
                    user_answer="B",
                    is_correct=False,
                    used_time=42,
                    answered_at=answered_at,
                    created_at=answered_at,
                    projection_state="completed",
                    mode="random",
                    answer_timing={"source": "test"},
                )
            )
            db.add(
                PracticeRecord(
                    id=2,
                    user_id=2,
                    question_id=1,
                    question_version_id=101,
                    subject_id=1,
                    question_type="single_choice",
                    user_answer="A",
                    is_correct=True,
                    used_time=None,
                    answered_at=answered_at,
                    created_at=answered_at,
                    projection_state="completed",
                    mode="random",
                )
            )
            db.add(
                WrongQuestion(
                    id=1,
                    user_id=1,
                    question_id=1,
                    question_version_id=101,
                    wrong_answer="B",
                    error_type="concept",
                    review_count=2,
                    mastered=False,
                    is_active=True,
                )
            )
            db.add(
                ReviewSchedule(
                    id=1,
                    user_id=1,
                    question_id=1,
                    question_version_id=101,
                    subject_id=1,
                    interval=2,
                    ease_factor=2.5,
                    repetitions=2,
                    next_review_at=utcnow() - timedelta(hours=2),
                    last_reviewed_at=utcnow() - timedelta(days=1),
                    mastered=False,
                    is_active=True,
                    occurrence_seq=2,
                )
            )
            db.add(
                ReviewSchedule(
                    id=2,
                    user_id=1,
                    question_id=2,
                    question_version_id=102,
                    subject_id=1,
                    interval=2,
                    ease_factor=2.5,
                    repetitions=0,
                    next_review_at=None,
                    mastered=False,
                    is_active=True,
                    occurrence_seq=0,
                )
            )
            await db.flush()
            db.add(
                ReviewRecord(
                    id=1,
                    user_id=1,
                    question_id=1,
                    question_version_id=101,
                    request_id="review-request-1",
                    occurrence_seq=1,
                    user_answer="A",
                    is_correct=True,
                    rating=4,
                    mastered=False,
                    schedule_id=1,
                    reviewed_at=utcnow() - timedelta(days=1),
                )
            )
            await db.commit()

    import asyncio

    asyncio.run(prepare())

    async def override_db():
        async with sessions() as session:
            yield session

    async def principal():
        return AdminPrincipal(
            AdminUser(
                id=1,
                username="auditor",
                password_hash="unused",
                is_active=True,
                role_id=1,
            ),
            {},
        )

    monkeypatch.setattr(
        admin_security,
        "_get_permission_names",
        lambda _db, _role_id: _permission_names(),
    )
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_admin] = principal
    yield sessions
    app.dependency_overrides.clear()
    asyncio.run(engine.dispose())


async def _permission_names():
    return _PERMISSIONS


def test_learning_routes_keep_metrics_and_historical_question_version(
    learning_api,
):
    users = client.get("/api/admin/v1/learning-analytics/users")
    assert users.status_code == 200
    item = next(row for row in users.json()["items"] if row["user_id"] == 1)
    assert item["user_id"] == 1
    assert item["practice_count"] == 1
    assert item["unique_question_count"] == 1
    assert item["accuracy"] == 0.0
    assert item["valid_duration_samples"] == 1
    assert item["current_unmastered_wrong_count"] == 1
    assert item["current_due_review_count"] == 1

    subjects = client.get("/api/admin/v1/learning-analytics/subjects")
    assert subjects.status_code == 200
    assert subjects.json() == [{"id": 1, "name": "数据结构"}]

    overview = client.get("/api/admin/v1/learning-analytics/users/1/overview")
    assert overview.status_code == 200
    body = overview.json()
    assert body["practice_count"] == 1
    assert body["valid_duration_samples"] == 1
    assert body["valid_duration_sec"] == 42
    assert body["subjects"][0]["subject_name"] == "数据结构"

    records = client.get("/api/admin/v1/learning-analytics/users/1/practice-records")
    assert records.status_code == 200
    record = records.json()["items"][0]
    assert record["user_answer"] == "B"
    assert record["question"]["question_version_id"] == 101
    assert record["question"]["content"]["stem"] == "栈的特点是？"
    assert record["question"]["answer"] is None
    assert record["question"]["analysis"] is None

    record_detail = client.get(
        "/api/admin/v1/learning-analytics/users/1/practice-records/1"
    )
    assert record_detail.status_code == 200
    assert record_detail.json()["question"]["question_version_id"] == 101
    assert record_detail.json()["question"]["answer"] == "A"
    assert record_detail.json()["question"]["analysis"] == "栈遵循后进先出。"
    assert record_detail.json()["answer_timing"] == {"source": "test"}

    wrong = client.get("/api/admin/v1/learning-analytics/users/1/wrong-questions")
    assert wrong.status_code == 200
    assert wrong.json()["items"][0]["wrong_attempt_count"] == 1
    assert wrong.json()["items"][0]["question"]["question_version_id"] == 101

    reviews = client.get("/api/admin/v1/learning-analytics/users/1/reviews")
    assert reviews.status_code == 200
    assert reviews.json()["schedule_total"] == 2
    assert reviews.json()["due_count"] == 1
    assert {
        item["question"]["question_version_id"] for item in reviews.json()["schedules"]
    } == {101, 102}
    assert any(item["next_review_at"] is None for item in reviews.json()["schedules"])
    assert reviews.json()["history"][0]["rating"] == 4


def test_learning_filters_are_applied_server_side(learning_api):
    practice_url = "/api/admin/v1/learning-analytics/users/1/practice-records"
    assert client.get(practice_url, params={"mode": "random"}).json()["total"] == 1
    assert client.get(practice_url, params={"mode": "smart"}).json()["total"] == 0
    assert client.get(practice_url, params={"subject_id": 1}).json()["total"] == 1
    assert client.get(practice_url, params={"subject_id": 99}).json()["total"] == 0

    wrong_url = "/api/admin/v1/learning-analytics/users/1/wrong-questions"
    assert client.get(wrong_url, params={"wrong_status": "all"}).json()["total"] == 1
    assert (
        client.get(wrong_url, params={"wrong_status": "removed"}).json()["total"] == 0
    )
    assert client.get(wrong_url, params={"subject_id": 1}).json()["total"] == 1
    assert client.get(wrong_url, params={"subject_id": 99}).json()["total"] == 0


def test_practice_groups_use_sessions_and_drill_down_to_answers(learning_api):
    import asyncio

    async def link_session():
        async with learning_api() as db:
            record = await db.get(PracticeRecord, 1)
            session = PracticeSession(
                user_id=1,
                subject_id=1,
                request_id="practice-group-test",
                mode="random",
                started_at=record.answered_at - timedelta(minutes=2),
                finished_at=record.answered_at,
                duration_sec=120,
                question_count=10,
                answered_count=1,
                correct_count=0,
                wrong_count=1,
                status="completed",
            )
            db.add(session)
            await db.flush()
            record.practice_session_id = session.id
            await db.commit()
            return session.id

    session_id = asyncio.run(link_session())
    groups = client.get("/api/admin/v1/learning-analytics/users/1/practice-groups")
    assert groups.status_code == 200
    assert groups.json()["total"] == 1
    group = groups.json()["items"][0]
    assert group["practice_session_id"] == session_id
    assert group["question_count"] == 10
    assert group["answered_count"] == 1
    assert group["wrong_count"] == 1
    assert group["group_key"] == f"session:{session_id}"

    records = client.get(
        "/api/admin/v1/learning-analytics/users/1/practice-records",
        params={"group_key": group["group_key"]},
    )
    assert records.status_code == 200
    assert records.json()["total"] == 1
    assert records.json()["items"][0]["practice_session_id"] == session_id

    wrong_only = client.get(
        "/api/admin/v1/learning-analytics/users/1/practice-groups",
        params={"is_correct": "false"},
    )
    assert wrong_only.status_code == 200
    assert wrong_only.json()["total"] == 1


def test_legacy_practice_rows_are_grouped_by_submission(learning_api):
    groups = client.get(
        "/api/admin/v1/learning-analytics/users/1/practice-groups"
    )
    assert groups.status_code == 200
    group = groups.json()["items"][0]
    assert group["practice_session_id"] is None
    assert group["group_key"].startswith("legacy:")
    assert group["question_count"] == 1

    records = client.get(
        "/api/admin/v1/learning-analytics/users/1/practice-records",
        params={"group_key": group["group_key"]},
    )
    assert records.status_code == 200
    assert records.json()["total"] == 1
    assert records.json()["items"][0]["id"] == 1


def test_learning_date_window_is_semi_open(learning_api):
    import asyncio

    async def answered_at():
        async with learning_api() as db:
            row = await db.get(PracticeRecord, 1)
            return row.answered_at

    start = asyncio.run(answered_at())
    end = start + timedelta(seconds=1)
    url = "/api/admin/v1/learning-analytics/users/1/practice-records"
    included = client.get(
        url,
        params={"from": start.isoformat(), "to": end.isoformat()},
    )
    excluded = client.get(
        url,
        params={
            "from": end.isoformat(),
            "to": (end + timedelta(seconds=1)).isoformat(),
        },
    )
    assert included.status_code == 200 and included.json()["total"] == 1
    assert excluded.status_code == 200 and excluded.json()["total"] == 0


def test_practice_detail_is_scoped_to_the_requested_user(learning_api):
    denied = client.get("/api/admin/v1/learning-analytics/users/2/practice-records/1")
    assert denied.status_code == 404


def test_wrong_question_frequency_and_date_filters(learning_api):
    url = "/api/admin/v1/learning-analytics/users/1/wrong-questions"
    assert client.get(url, params={"frequency": "low"}).json()["total"] == 1
    assert client.get(url, params={"frequency": "high"}).json()["total"] == 0
    assert client.get(url, params={"date_from": "2099-01-01"}).json()["total"] == 0
    reversed_dates = client.get(
        url,
        params={"date_from": "2026-11-29", "date_to": "2026-11-28"},
    )
    assert reversed_dates.status_code == 422
    invalid = client.get(
        url,
        params={"frequency": "unexpected"},
    )
    assert invalid.status_code == 422


def test_security_events_and_sensitive_detail_read_are_audited(
    learning_api, monkeypatch
):
    from app.models.admin import AuditLog

    async def seed_event():
        async with learning_api() as db:
            from app.services.user_security_event_service import (
                record_user_security_event,
            )

            await record_user_security_event(
                db,
                action="user.auth.failed",
                actor_type="anonymous",
                status="failed",
                severity="normal",
                target_user_id=1,
                client_source="web",
                auth_provider="password",
                reason_code="invalid_credentials",
                detail={"password": "must-not-leak"},
                request=_request_with_id("req-security-1"),
            )
            await record_user_security_event(
                db,
                action="user.session.logout",
                actor_type="user",
                actor_user_id=1,
                target_user_id=1,
                status="success",
                client_source="miniprogram",
                auth_provider="session",
                request=_request_with_id("req-security-2"),
            )

    def _request_with_id(request_id: str) -> Request:
        request = Request(
            {
                "type": "http",
                "client": ("198.51.100.23", 1234),
                "headers": [],
            }
        )
        request.state.request_id = request_id
        return request

    import asyncio

    asyncio.run(seed_event())
    response = client.get(
        "/api/admin/v1/user-security-events",
        params={"action": "user.auth.failed"},
    )
    assert response.status_code == 200
    event = response.json()["items"][0]
    assert event["actor_type"] == "anonymous"
    assert event["target_user_id"] == 1
    assert event["ip"] == "198.51.*.*"
    exact_request = client.get(
        "/api/admin/v1/user-security-events",
        params={"request_id": "req-security-1"},
    )
    assert exact_request.status_code == 200
    assert exact_request.json()["total"] == 1
    assert exact_request.json()["items"][0]["action"] == "user.auth.failed"
    assert (
        client.get(
            "/api/admin/v1/user-security-events",
            params={"actor_user_id": 1, "client_source": "miniprogram"},
        ).json()["total"]
        == 1
    )
    literal_wildcard = client.get(
        "/api/admin/v1/user-security-events", params={"keyword": "%"}
    )
    assert literal_wildcard.status_code == 200
    assert literal_wildcard.json()["total"] == 0

    detail = client.get(f"/api/admin/v1/user-security-events/{event['id']}")
    assert detail.status_code == 200
    assert detail.json()["detail"]["password"] == "[REDACTED]"
    assert detail.json()["ip"] == "198.51.100.23"

    async def read_audit():
        async with learning_api() as db:
            from sqlalchemy import select

            return list(
                (
                    await db.execute(
                        select(AuditLog).where(
                            AuditLog.action == "user_security.detail_view"
                        )
                    )
                )
                .scalars()
                .all()
            )

    assert len(asyncio.run(read_audit())) == 1


def test_learning_and_security_permissions_are_separate(learning_api, monkeypatch):
    async def learning_only(_db, _role_id):
        return {"learning:read"}

    monkeypatch.setattr(admin_security, "_get_permission_names", learning_only)
    assert (
        client.get("/api/admin/v1/learning-analytics/users/1/overview").status_code
        == 200
    )
    assert (
        client.get(
            "/api/admin/v1/learning-analytics/users/1/practice-records"
        ).status_code
        == 403
    )
    assert client.get("/api/admin/v1/user-security-events").status_code == 403

    async def security_only(_db, _role_id):
        return {"user-security:read"}

    monkeypatch.setattr(admin_security, "_get_permission_names", security_only)
    assert client.get("/api/admin/v1/user-security-events").status_code == 200
    assert client.get("/api/admin/v1/audit-logs").status_code == 403
    assert client.get("/api/admin/v1/learning-analytics/users").status_code == 403


def test_sensitive_detail_fails_closed_when_read_audit_write_fails(
    learning_api, monkeypatch
):
    from app.api.v1 import admin_learning_analytics

    async def fail_audit(*_args, **_kwargs):
        raise RuntimeError("audit store unavailable")

    monkeypatch.setattr(admin_learning_analytics, "write_admin_audit", fail_audit)
    failing_client = TestClient(app, raise_server_exceptions=False)
    response = failing_client.get(
        "/api/admin/v1/learning-analytics/users/1/practice-records/1"
    )
    assert response.status_code == 500
    assert "栈的特点是" not in response.text
    assert "栈遵循后进先出" not in response.text


def test_safe_security_event_write_never_masks_original_failure(monkeypatch):
    from app.core import database
    from app.services import user_security_event_service

    class FailingSession:
        async def __aenter__(self):
            raise RuntimeError("event store unavailable")

        async def __aexit__(self, *_args):
            return False

    monkeypatch.setattr(database, "async_session", FailingSession)
    import asyncio

    asyncio.run(
        user_security_event_service.record_user_security_event_safely(
            action="user.auth.failed",
            actor_type="anonymous",
            status="failed",
        )
    )


def test_session_issue_rolls_back_refresh_token_when_event_write_fails(
    learning_api, monkeypatch
):
    import asyncio

    from app.services import user_auth_service

    async def fail_event(*_args, **_kwargs):
        raise RuntimeError("event store unavailable")

    monkeypatch.setattr(user_auth_service, "record_user_security_event", fail_event)

    async def run():
        async with learning_api() as db:
            user = await db.get(User, 1)
            with pytest.raises(RuntimeError):
                await user_auth_service.issue_miniprogram_session(
                    db,
                    user,
                    auth_provider="wechat",
                )
        async with learning_api() as db:
            return await db.scalar(
                select(func.count())
                .select_from(RefreshToken)
                .where(RefreshToken.user_id == 1)
            )

    assert asyncio.run(run()) == 0


def test_web_refresh_rolls_back_rotation_when_event_write_fails(
    learning_api, monkeypatch
):
    import asyncio

    from app.api.v1 import auth_oauth

    raw_token = "web-refresh-event-failure"

    async def fail_event(*_args, **_kwargs):
        raise RuntimeError("event store unavailable")

    monkeypatch.setattr(auth_oauth, "record_user_security_event", fail_event)

    async def run():
        async with learning_api() as db:
            db.add(
                RefreshToken(
                    user_id=1,
                    token_hash=token_service._hash_token(raw_token),
                    expires_at=utcnow() + timedelta(days=1),
                )
            )
            await db.commit()
            request = Request(
                {
                    "type": "http",
                    "asgi": {"version": "3.0"},
                    "http_version": "1.1",
                    "method": "POST",
                    "scheme": "http",
                    "path": "/api/v1/auth/web/refresh",
                    "raw_path": b"/api/v1/auth/web/refresh",
                    "query_string": b"",
                    "headers": [
                        (
                            b"cookie",
                            f"user_refresh_token={raw_token}".encode(),
                        )
                    ],
                    "client": ("127.0.0.1", 12345),
                    "server": ("testserver", 80),
                    "state": {},
                }
            )
            response = Response()
            with pytest.raises(RuntimeError, match="event store unavailable"):
                await auth_oauth.refresh_web_session(request, response, db)

        async with learning_api() as db:
            tokens = list(
                (
                    await db.execute(
                        select(RefreshToken).where(RefreshToken.user_id == 1)
                    )
                ).scalars()
            )
            return tokens

    tokens = asyncio.run(run())
    assert len(tokens) == 1
    assert tokens[0].token_hash == token_service._hash_token(raw_token)
    assert tokens[0].revoked_at is None


def test_throttled_security_event_is_written_at_most_once(monkeypatch):
    import asyncio
    from unittest.mock import AsyncMock

    from app.services import user_security_event_service

    writes = AsyncMock()
    acquired = iter([True, False])

    async def acquire(*_args, **_kwargs):
        return next(acquired)

    monkeypatch.setattr(
        user_security_event_service.cache,
        "acquire_lock_strict",
        acquire,
    )
    monkeypatch.setattr(
        user_security_event_service,
        "record_user_security_event_safely",
        writes,
    )

    async def run():
        for _ in range(2):
            await user_security_event_service.record_user_security_event_once(
                throttle_key="login-ip",
                ttl_sec=60,
                action="user.auth.blocked",
                actor_type="anonymous",
                status="blocked",
            )

    asyncio.run(run())
    assert writes.await_count == 1
