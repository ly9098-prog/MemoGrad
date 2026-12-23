"""Search stays consistent across wrong-book lists, groups, navigation and export."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from app.api.v1.wrong_questions import router
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.question import Question
from app.models.wrong_question import WrongQuestion
from app.schemas.export_task import ExportRangeType
from app.services import wrong_question_service as svc
from app.services.export.range_resolver import resolve_range
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.dialects import postgresql
from tests.test_features.test_wrong_question_batch import (
    _add_user,
    _add_wq,
    _close_db,
    _make_db,
)


@pytest_asyncio.fixture
async def searchable_book():
    engine, session, path = await _make_db()
    try:
        await _add_user(session, 1)
        await _add_user(session, 2)
        rows = []
        for index, field in enumerate(("stem", "text", "question", "title", "content_text")):
            row = await _add_wq(session, 1, 101 + index)
            question = await session.get(Question, row.question_id)
            question.content = {field: f"二叉树 TCP 100% data_value {index}"}
            rows.append(row)
        for question_id, user_id, active in ((201, 2, True), (202, 1, False)):
            row = await _add_wq(session, user_id, question_id, is_active=active)
            question = await session.get(Question, row.question_id)
            question.content = {"stem": "二叉树 TCP 100% data_value"}
        unrelated = await _add_wq(session, 1, 301)
        question = await session.get(Question, unrelated.question_id)
        question.content = {"stem": "进程 1000 dataXvalue"}
        question.analysis = "二叉树 TCP"
        question.options = {"A": "二叉树"}
        await session.commit()
        yield session, rows, unrelated
    finally:
        await _close_db(engine, session, path)


@pytest.mark.asyncio
@pytest.mark.parametrize("keyword", [" 二叉树 ", "tcp", "100%", "data_value"])
async def test_search_matches_visible_stem_fields_and_literal_wildcards(searchable_book, keyword):
    session, rows, _ = searchable_book
    items, total = await svc.list_wrong_enriched(session, 1, keyword=keyword, page_size=2)
    assert total == len(rows)
    assert len(items) == 2
    expected = {row.id for row in rows}
    flow = await svc.get_task_flow(session, 1, keyword=keyword, preview_size=10)
    assert flow["summary"]["total_count"] == len(rows)
    assert {item["id"] for group in flow["groups"] for item in group["items"]} == expected
    navigation = await svc.get_navigation_ids(session, 1, keyword=keyword)
    assert set(navigation["ids"]) == expected
    exported = await resolve_range(session, 1, ExportRangeType.FILTERED, {"keyword": keyword})
    assert set(exported) == expected


@pytest.mark.asyncio
@pytest.mark.parametrize("keyword, expected_count", [("不存在的关键词", 0), ("   ", 6)])
async def test_empty_and_unmatched_keywords_have_consistent_counts(searchable_book, keyword, expected_count):
    session, _, _ = searchable_book
    items, total = await svc.list_wrong_enriched(session, 1, keyword=keyword)
    assert total == len(items) == expected_count
    flow = await svc.get_task_flow(session, 1, keyword=keyword)
    assert flow["summary"]["total_count"] == expected_count
    exported = await resolve_range(session, 1, ExportRangeType.FILTERED, {"keyword": keyword})
    assert len(exported) == expected_count


@pytest.mark.asyncio
@pytest.mark.parametrize("content", [
    {"segments": [{"type": "text", "text": "二叉树遍历"}]},
    {"segments": [{"type": "code", "code": "print('二叉树')"}]},
    {"segments": [{"type": "table", "markdown": "| 二叉树 |"}]},
    {"segments": [{"type": "image", "alt": "二叉树结构图"}]},
])
async def test_segment_only_stems_are_searchable(searchable_book, content):
    session, _, unrelated = searchable_book
    question = await session.get(Question, unrelated.question_id)
    question.content = content
    await session.commit()
    items, total = await svc.list_wrong_enriched(session, 1, keyword="二叉树")
    assert total == 6
    assert unrelated.id in {item["id"] for item in items}
    exported = await resolve_range(session, 1, ExportRangeType.FILTERED, {"keyword": "二叉树"})
    assert unrelated.id in exported


@pytest.mark.asyncio
@pytest.mark.parametrize("segments", [
    None,
    {},
    "二叉树",
    ["二叉树", None, 123],
    [{"type": "text", "text": "二叉树", "option_key": "A"}],
])
async def test_malformed_or_option_segments_are_not_stem_matches(searchable_book, segments):
    session, _, unrelated = searchable_book
    question = await session.get(Question, unrelated.question_id)
    question.content = {"segments": segments}
    await session.commit()
    _, total = await svc.list_wrong_enriched(session, 1, keyword="二叉树")
    assert total == 5


def test_postgresql_search_uses_json_arrays_and_bound_keywords():
    db = SimpleNamespace(get_bind=lambda: SimpleNamespace(dialect=postgresql.dialect()))
    query = svc.apply_wrong_question_keyword_filter(db, select(WrongQuestion.id), "二叉树%")
    compiled = query.compile(dialect=postgresql.dialect())
    sql = str(compiled)
    assert "json_array_elements" in sql
    assert "json_typeof" in sql
    assert "json_each" not in sql
    assert "二叉树" not in sql
    assert "二叉树/%" in compiled.params.values()


@pytest.mark.asyncio
async def test_search_combines_with_error_type(searchable_book):
    session, rows, _ = searchable_book
    rows[0].error_type = "careless"
    await session.commit()
    filters = {"keyword": "二叉树", "error_type": "careless"}
    items, total = await svc.list_wrong_enriched(session, 1, **filters)
    assert total == 1
    assert items[0]["id"] == rows[0].id
    flow = await svc.get_task_flow(session, 1, **filters)
    assert flow["summary"]["total_count"] == 1
    assert await resolve_range(session, 1, ExportRangeType.FILTERED, filters) == [rows[0].id]


@pytest.mark.parametrize("endpoint, service_name", [
    ("", "list_wrong_enriched"),
    ("/task-flow", "get_task_flow"),
    ("/navigation", "get_navigation_ids"),
])
def test_api_forwards_keyword_and_rejects_overlong_search(monkeypatch, endpoint, service_name):
    result = {
        "list_wrong_enriched": ([], 0),
        "get_task_flow": {
            "summary": {
                "total_count": 0,
                "mastered_count": 0,
                "high_frequency_count": 0,
                "today_due_count": 0,
            },
            "groups": [],
        },
        "get_navigation_ids": {"ids": [], "total": 0},
    }[service_name]
    service = AsyncMock(return_value=result)
    monkeypatch.setattr(svc, service_name, service)
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_db] = lambda: AsyncMock()
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=1)
    with TestClient(app) as client:
        path = f"/api/v1/wrong-questions{endpoint}"
        response = client.get(path, params={"keyword": "二叉树"})
        assert response.status_code == 200
        assert service.call_args.kwargs["keyword"] == "二叉树"
        service.reset_mock()
        assert client.get(path, params={"keyword": "树" * 201}).status_code == 422
        service.assert_not_awaited()
