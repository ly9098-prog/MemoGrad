"""Keyword scope must agree across pages, task groups and navigation."""

from datetime import date, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql

from app.api.v1.wrong_questions import router
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.admin import Subject
from app.models.knowledge_point import KnowledgePoint
from app.models.question import Question
from app.models.question_knowledge_point import QuestionKnowledgePoint
from app.services import wrong_question_service as svc
from tests.test_features.test_wrong_question_batch import (
    _add_user,
    _add_wq,
    _close_db,
    _make_db,
)


@pytest_asyncio.fixture
async def searchable_book():
    engine, db, path = await _make_db()
    try:
        await _add_user(db, 1)
        await _add_user(db, 2)
        db.add_all([
            Subject(id=1, name="408", code="exam408", path="1", level=0),
            Subject(id=2, name="数据结构", code="data_structure", path="1/2", parent_id=1, level=1),
            Subject(id=3, name="操作系统", code="operating_system", path="1/3", parent_id=1, level=1),
            Subject(id=4, name="其他", code="other", path="4", level=0),
        ])
        await db.commit()
        rows = []
        contents = [
            {"text": "二叉树 中序遍历"}, {"stem": "二叉树的中序序列"},
            "Cache 100% 命中 a_b C:\\book", {"text": "二叉树 后序遍历"},
            {"text": "虚拟地址变换"}, {"text": "与搜索词无关的题目"},
        ]
        for index, content in enumerate(contents):
            row = await _add_wq(db, 1, 100 + index, created_at=datetime(2026, 10, 14))
            question = await db.get(Question, row.question_id)
            question.content = content
            question.subject_id = 2 if index < 4 else 3
            rows.append(row)
        db.add(KnowledgePoint(id=1, name="页式存储管理", normalized_name="页式存储管理", subject_id=3))
        db.add(QuestionKnowledgePoint(question_id=104, knowledge_point_id=1))
        await db.commit()
        for user, question_id, active, subject in [(2, 201, True, 2), (1, 202, False, 2), (1, 203, True, 4)]:
            row = await _add_wq(db, user, question_id, is_active=active)
            question = await db.get(Question, row.question_id)
            question.content = {"text": "二叉树 中序遍历"}
            question.subject_id = subject
        await db.commit()
        yield db, rows
    finally:
        await _close_db(engine, db, path)


@pytest.mark.asyncio
@pytest.mark.parametrize(("keyword", "indices"), [
    ("二叉树 中序", [0, 1]), ("  二叉树   中序  ", [0, 1]),
    ("CACHE", [2]), ("100%", [2]), ("a_b", [2]), ("C:\\book", [2]),
    ("页式存储", [4]), ("找不到", []), ("   ", list(range(6))),
])
async def test_search_scope_and_literal_wildcards(searchable_book, keyword, indices):
    db, rows = searchable_book
    params = {"keyword": keyword, "allowed_subject_ids": {1, 2, 3}}
    pages = []
    # page_size=1 verifies that matches beyond the first page remain accessible.
    for page in range(1, max(1, len(indices)) + 1):
        items, total = await svc.list_wrong_enriched(db, 1, page=page, page_size=1, **params)
        assert total == len(indices)
        pages.extend(item["id"] for item in items)
    expected = {rows[index].id for index in indices}
    assert set(pages) == expected
    queue = await svc.get_navigation_ids(db, 1, **params)
    assert queue["total"] == len(indices)
    assert set(queue["ids"]) == expected
    flow = await svc.get_task_flow(db, 1, preview_size=10, **params)
    assert flow["summary"]["total_count"] == len(indices)
    assert {item["id"] for group in flow["groups"] for item in group["items"]} == expected


@pytest.mark.asyncio
async def test_search_composes_with_parent_subject_dates_and_cause(searchable_book):
    db, rows = searchable_book
    rows[1].error_type = "careless"
    await db.commit()
    params = {"subject_id": 1, "keyword": "二叉树 中序", "error_type": "careless",
              "date_from": date(2026, 10, 14), "date_to": date(2026, 10, 14)}
    items, total = await svc.list_wrong_enriched(db, 1, **params)
    assert total == 1 and items[0]["id"] == rows[1].id
    assert (await svc.get_navigation_ids(db, 1, **params))["ids"] == [rows[1].id]
    assert (await svc.get_task_flow(db, 1, **params))["summary"]["total_count"] == 1


@pytest.mark.parametrize("endpoint", ["", "/task-flow", "/navigation"])
def test_api_forwards_search_and_rejects_oversize_keyword(monkeypatch, endpoint):
    db = AsyncMock()
    operation = {"": "list_wrong_enriched", "/task-flow": "get_task_flow", "/navigation": "get_navigation_ids"}[endpoint]
    result = {"": ([], 0), "/task-flow": {"summary": {"total_count": 0, "mastered_count": 0, "high_frequency_count": 0, "today_due_count": 0}, "groups": []}, "/navigation": {"ids": [], "total": 0}}[endpoint]
    mocked = AsyncMock(return_value=result)
    monkeypatch.setattr(svc, operation, mocked)
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=1)
    with TestClient(app) as client:
        url = "/api/v1/wrong-questions" + endpoint
        assert client.get(url, params={"keyword": "二叉树"}).status_code == 200
        assert mocked.call_args.kwargs["keyword"] == "二叉树"
        assert mocked.call_args.args[1] == 1
        mocked.reset_mock()
        assert client.get(url, params={"keyword": "树" * 101}).status_code == 422
        mocked.assert_not_awaited()


def test_keyword_predicate_compiles_to_bound_postgres_query():
    conditions = svc._wrong_list_optional_conditions(None, None, None, user_id=1, pending_days=None, keyword="' OR 1=1 --")
    compiled = svc._wrong_list_base_query(conditions).compile(dialect=postgresql.dialect())
    assert " OR 1=1 --" not in str(compiled)
    assert any("1=1" in str(value) for value in compiled.params.values())
