"""Disposable SQLite/PostgreSQL review fixtures with independent connections."""

from __future__ import annotations

import os
import uuid
from datetime import timedelta

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.orm_base import Base
from app.core.time_utils import utcnow
from app.models.admin import QuestionVersion, Subject
from app.models.question import Question
from app.models.review_scheduler import ReviewSchedule
from app.models.user import User
from app.services import review_scheduler as service


def _review_tables():
    names = {
        "users",
        "subjects",
        "questions",
        "question_versions",
        "question_version_knowledge_points",
        "review_schedules",
        "review_records",
        "review_sessions",
        "study_plans",
        "user_knowledge_states",
        "user_question_state",
        "wrong_questions",
        "review_session_occurrences",
    } & Base.metadata.tables.keys()
    pending = list(names)
    while pending:
        for foreign_key in Base.metadata.tables[pending.pop()].foreign_keys:
            name = foreign_key.column.table.name
            if name not in names:
                names.add(name)
                pending.append(name)
    return [Base.metadata.tables[name] for name in sorted(names)]


_REQUIRED_VALUES = {"1", "true", "yes", "on"}


def postgres_test_url() -> str:
    """Return the disposable PostgreSQL URL, or skip/fail by explicit policy.

    Local development may run the review suite on SQLite only. CI must exercise
    the PostgreSQL advisory-lock and upsert paths, so a missing configuration is
    a hard failure there instead of a silent skip.
    """
    url = (os.environ.get("REVIEW_TEST_POSTGRES_URL") or "").strip()
    if url:
        return url
    required = (
        os.environ.get("REVIEW_TEST_REQUIRE_POSTGRES") or ""
    ).strip().lower() in _REQUIRED_VALUES
    if required:
        pytest.fail(
            "REVIEW_TEST_POSTGRES_URL is required because "
            "REVIEW_TEST_REQUIRE_POSTGRES is set; provision PostgreSQL 15 and "
            "export the disposable test database before running the review suite"
        )
    pytest.skip(
        "REVIEW_TEST_POSTGRES_URL not set; requires disposable local PostgreSQL"
    )


@pytest_asyncio.fixture(params=["sqlite", "postgresql"])
async def review_db_factory(request, tmp_path, monkeypatch):
    schema = None
    if request.param == "postgresql":
        url = postgres_test_url()
        parsed = make_url(url)
        assert parsed.host in ("127.0.0.1", "localhost", "::1")
        assert parsed.database.startswith("test_review_")
        schema = "review_" + uuid.uuid4().hex
        admin_engine = create_async_engine(url)
        async with admin_engine.begin() as connection:
            await connection.execute(text(f'CREATE SCHEMA "{schema}"'))
        engine = create_async_engine(
            url,
            connect_args={
                "server_settings": {
                    "search_path": schema,
                    "lock_timeout": "3000",
                    "statement_timeout": "6000",
                }
            },
        )
    else:
        engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'review.db'}")
    try:
        async with engine.begin() as connection:
            await connection.run_sync(
                lambda conn: Base.metadata.create_all(conn, tables=_review_tables())
            )
        factory = async_sessionmaker(engine, expire_on_commit=False)
        async with factory() as db:
            db.add_all(
                [
                    User(id=1, openid="isolated-review-user"),
                    User(id=2, openid="isolated-other-user"),
                    Subject(id=10, name="408", code="exam408", path="/10"),
                    Subject(
                        id=1,
                        name="数据结构",
                        code="data_structure",
                        path="/10/1",
                        parent_id=10,
                    ),
                    Subject(
                        id=2,
                        name="操作系统",
                        code="operating_system",
                        path="/10/2",
                        parent_id=10,
                    ),
                ]
            )
            await db.flush()
            for question_id in range(1, 5):
                subject_id = 1 if question_id % 2 else 2
                db.add(
                    Question(
                        id=question_id,
                        subject_id=subject_id,
                        content={"text": "isolated question"},
                        answer="A",
                        question_type="single_choice",
                        is_active=True,
                        review_status="approved",
                    )
                )
                await db.flush()
                db.add(
                    QuestionVersion(
                        id=100 + question_id,
                        question_id=question_id,
                        version=1,
                        subject_id=subject_id,
                        question_type="single_choice",
                        content={"text": "isolated"},
                        answer="A",
                        difficulty=3,
                        is_active=True,
                    )
                )
                await db.flush()
                db.add(
                    ReviewSchedule(
                        id=question_id,
                        user_id=1,
                        question_id=question_id,
                        question_version_id=100 + question_id,
                        subject_id=subject_id,
                        algorithm_version="retention_v2",
                        next_review_at=utcnow() - timedelta(days=1),
                    )
                )
            await db.commit()

        async def no_prewarm(*args):
            return None

        monkeypatch.setattr(service, "_prewarm_review_wrong_answers", no_prewarm)
        yield factory
    finally:
        await engine.dispose()
        if schema:
            async with admin_engine.begin() as connection:
                await connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
            await admin_engine.dispose()
