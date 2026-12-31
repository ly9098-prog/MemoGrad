from types import SimpleNamespace

import pytest

from app.services import review_variants


class _Rows:
    def __init__(self, rows):
        self._rows = rows

    def scalars(self):
        return self

    def all(self):
        return list(self._rows)


class _FakeDb:
    def __init__(self, results):
        self._results = list(results)
        self.statements = []

    async def execute(self, statement):
        self.statements.append(str(statement))
        return self._results.pop(0)


def _revision(version_id: int, question_id: int, stem: str):
    return SimpleNamespace(
        question_version_id=version_id,
        question_id=question_id,
        subject_id=4,
        question_type="single_choice",
        content={"text": stem},
        is_active=True,
    )


@pytest.mark.asyncio
async def test_variants_use_revision_view_version_id_and_exclude_original(monkeypatch):
    async def latest(_db, _ids):
        return {100: 1000, 101: 1001}

    async def views(_db, _ids):
        return {
            1000: _revision(1000, 100, "原题"),
            1001: _revision(1001, 101, "变式"),
        }

    async def names(_db, _ids):
        return {1000: ["线性表"], 1001: ["线性表"]}

    monkeypatch.setattr(review_variants, "load_latest_question_revision_ids", latest)
    monkeypatch.setattr(review_variants, "load_revision_views", views)
    monkeypatch.setattr(review_variants, "load_revision_kp_names", names)
    db = _FakeDb(
        [
            _Rows([(100,)]),  # knowledge points of the original revision
            _Rows(
                [SimpleNamespace(id=4, code="exam408", parent_id=None, is_active=True)]
            ),
            _Rows([(101,), (100,)]),  # candidate rows; original excluded below
        ]
    )

    result = await review_variants.get_review_variants(db, question_id=100, limit=3)

    assert result["success"] is True
    assert result["knowledge_points"] == ["线性表"]
    assert result["variants"] == [
        {
            "question_id": 101,
            "question_version_id": 1001,
            "subject_id": 4,
            "question_type": "single_choice",
            "stem": "变式",
            "knowledge_points": ["线性表"],
        }
    ]
    candidate_sql = " ".join(db.statements[-1].lower().split())
    assert "questions.subject_id in" in candidate_sql
    assert "question_versions.subject_id = questions.subject_id" in candidate_sql
    assert "question_versions.question_type = questions.question_type" in candidate_sql
    assert "question_versions.is_active is true" in candidate_sql
    assert (
        "count(distinct(question_version_knowledge_points.knowledge_point_id)) desc"
        in candidate_sql
    )
    assert "group by question_versions.question_id" in candidate_sql


@pytest.mark.asyncio
async def test_variants_explain_missing_original_or_knowledge_point(monkeypatch):
    async def latest(_db, _ids):
        return {}

    monkeypatch.setattr(review_variants, "load_latest_question_revision_ids", latest)
    original_missing = await review_variants.get_review_variants(
        _FakeDb([]), question_id=100
    )
    assert original_missing == {
        "success": False,
        "reason": "original_unavailable",
        "knowledge_points": [],
        "variants": [],
    }


@pytest.mark.asyncio
async def test_variants_return_safe_empty_when_no_candidates(monkeypatch):
    async def latest(_db, _ids):
        return {100: 1000}

    async def views(_db, _ids):
        return {1000: _revision(1000, 100, "原题")}

    async def names(_db, _ids):
        return {1000: ["线性表"]}

    monkeypatch.setattr(review_variants, "load_latest_question_revision_ids", latest)
    monkeypatch.setattr(review_variants, "load_revision_views", views)
    monkeypatch.setattr(review_variants, "load_revision_kp_names", names)
    db = _FakeDb(
        [
            _Rows([(100,)]),
            _Rows(
                [SimpleNamespace(id=4, code="exam408", parent_id=None, is_active=True)]
            ),
            _Rows([]),
        ]
    )

    result = await review_variants.get_review_variants(db, question_id=100)

    assert result == {
        "success": False,
        "reason": "no_candidates",
        "knowledge_points": [],
        "variants": [],
    }


@pytest.mark.asyncio
async def test_variants_skip_candidates_outside_permission_or_unsupported_type(
    monkeypatch,
):
    async def latest(_db, _ids):
        return {100: 1000, 101: 1001}

    async def views(_db, _ids):
        return {
            1000: _revision(1000, 100, "原题"),
            1001: SimpleNamespace(
                question_version_id=1001,
                question_id=101,
                subject_id=99,
                question_type="single_choice",
                content={"text": "越权题目"},
                is_active=True,
            ),
        }

    async def names(_db, _ids):
        return {1000: ["线性表"], 1001: ["线性表"]}

    monkeypatch.setattr(review_variants, "load_latest_question_revision_ids", latest)
    monkeypatch.setattr(review_variants, "load_revision_views", views)
    monkeypatch.setattr(review_variants, "load_revision_kp_names", names)
    db = _FakeDb(
        [
            _Rows([(100,)]),
            _Rows(
                [SimpleNamespace(id=4, code="exam408", parent_id=None, is_active=True)]
            ),
            _Rows([(101,)]),
        ]
    )

    result = await review_variants.get_review_variants(db, question_id=100, limit=3)

    assert result["success"] is False
    assert result["reason"] == "no_candidates"
    assert result["variants"] == []
