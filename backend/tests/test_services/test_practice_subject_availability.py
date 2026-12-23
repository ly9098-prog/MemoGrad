from copy import deepcopy
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.models.admin import QuestionVersion, Subject
from app.models.question import Question
from app.services import practice_service
from app.services.practice.subject_availability import load_available_subject_tree


@pytest_asyncio.fixture
async def database():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        for model in (Subject, Question, QuestionVersion):
            await connection.run_sync(model.__table__.create)
    async with AsyncSession(engine, expire_on_commit=False) as session:
        yield session
    await engine.dispose()


async def add_question(db, question_id, subject_id, *, revision=True, **overrides):
    fields = dict(
        subject_id=subject_id, question_type="single_choice", content={"text": "题干"},
        answer="A", is_active=True, review_status="approved",
    )
    fields.update(overrides)
    question = Question(id=question_id, **fields)
    db.add(question)
    if revision:
        db.add(QuestionVersion(
            question_id=question_id, version=1, subject_id=subject_id,
            question_type=fields["question_type"], content={"text": "题干"},
            answer="A", difficulty=3, is_active=True,
        ))
    await db.commit()
    return question


@pytest.mark.asyncio
async def test_counts_follow_issuable_pool_and_keep_only_nonempty_paths(database, monkeypatch):
    catalog = [{"subject_id": 1, "children": [
        {"subject_id": 2, "children": [{"subject_id": 3, "children": []}]},
        {"subject_id": 4, "children": []},
    ]}, {"subject_id": 5, "children": []}]
    original = deepcopy(catalog)
    monkeypatch.setattr(practice_service, "get_practice_subject_tree", AsyncMock(return_value=catalog))
    await add_question(database, 1, 1)
    await add_question(database, 2, 3)
    await add_question(database, 3, 3)
    await add_question(database, 4, 4, is_active=False)
    await add_question(database, 5, 4, review_status="pending")
    await add_question(database, 6, 4, revision=False)
    await add_question(database, 7, 4, question_type="short_answer")
    await add_question(database, 8, 99)  # Outside the enabled study catalog.
    result = await load_available_subject_tree(database)
    assert len(result) == 1
    assert result[0]["question_count"] == 3
    assert result[0]["has_children"] is True
    assert [child["subject_id"] for child in result[0]["children"]] == [2]
    assert result[0]["children"][0]["question_count"] == 2
    assert result[0]["children"][0]["children"][0]["question_count"] == 2
    assert catalog == original


@pytest.mark.asyncio
async def test_latest_revision_and_live_removal_change_availability(database, monkeypatch):
    monkeypatch.setattr(practice_service, "get_practice_subject_tree", AsyncMock(return_value=[
        {"subject_id": 1, "children": [{"subject_id": 2, "children": []}]},
    ]))
    parent = await add_question(database, 1, 1)
    await add_question(database, 2, 2)
    database.add(QuestionVersion(
        question_id=2, version=2, subject_id=2, question_type="single_choice",
        content={"text": "下架版本"}, answer="A", difficulty=3, is_active=False,
    ))
    await database.commit()
    tree = await load_available_subject_tree(database)
    assert tree[0]["children"] == []
    assert tree[0]["question_count"] == 1
    assert tree[0]["has_children"] is True
    parent.is_active = False
    await database.commit()
    assert await load_available_subject_tree(database) == []


@pytest.mark.asyncio
async def test_mismatched_newest_revision_does_not_keep_a_subject(database, monkeypatch):
    monkeypatch.setattr(practice_service, "get_practice_subject_tree", AsyncMock(return_value=[
        {"subject_id": 1, "children": []}, {"subject_id": 2, "children": []},
    ]))
    await add_question(database, 1, 1)
    database.add(QuestionVersion(
        question_id=1, version=2, subject_id=2, question_type="single_choice",
        content={"text": "科目不一致"}, answer="A", difficulty=3, is_active=True,
    ))
    await database.commit()
    assert await load_available_subject_tree(database) == []


@pytest.mark.asyncio
async def test_empty_catalog_skips_count_query(monkeypatch):
    monkeypatch.setattr(practice_service, "get_practice_subject_tree", AsyncMock(return_value=[]))
    database = AsyncMock()
    assert await load_available_subject_tree(database) == []
    database.execute.assert_not_awaited()


@pytest.mark.asyncio
async def test_route_keeps_default_catalog_and_opt_in_available_projection(monkeypatch):
    from app.api.v1 import practice

    catalog = AsyncMock(return_value=[{"subject_id": 1}])
    available = AsyncMock(return_value=[])
    monkeypatch.setattr(practice_service, "get_practice_subject_tree", catalog)
    monkeypatch.setattr(practice, "load_available_subject_tree", available)
    database = AsyncMock()
    assert await practice.get_practice_subjects(db=database, current_user=None) == [{"subject_id": 1}]
    available.assert_not_awaited()
    assert await practice.get_practice_subjects(db=database, current_user=None, available_only=True) == []
    available.assert_awaited_once_with(database)
