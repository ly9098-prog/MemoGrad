"""Per-subject error-cause matrix contract for ``error_diagnosis_service.get_stats``.

The dashboard "错因 × 科目" matrix needs a per-subject breakdown of error
causes. The backend already aggregates it internally; this test locks in that
the ``by_subject[].type_counts`` projection stays truthful so the client never
has to fabricate cross-tab data.
"""

from __future__ import annotations

from datetime import datetime

import pytest

from app.services import error_diagnosis_service as service

NOW = datetime(2026, 12, 3, 12)


class FakeResult:
    def __init__(self, rows):
        self._rows = rows

    def all(self):
        return list(self._rows)

    def scalars(self):
        return FakeScalars(self._rows)


class FakeScalars:
    def __init__(self, rows):
        self._rows = rows

    def all(self):
        return list(self._rows)


class FakeSubject:
    def __init__(self, id, code, name):
        self.id = id
        self.code = code
        self.name = name


class FakeDB:
    """Deterministic async stand-in for event aggregates and the pending question count."""

    def __init__(self, responses):
        self._responses = list(responses)
        self.calls = 0

    async def scalar(self, _stmt):
        return 0

    async def execute(self, _stmt):
        result = self._responses[self.calls]
        self.calls += 1
        return result


@pytest.mark.asyncio
async def test_by_subject_exposes_per_cause_type_counts(monkeypatch):
    monkeypatch.setattr(service, "utcnow", lambda: NOW)
    rows = [
        # (id, question_version_id, confirmed_at, subject_id, effective_type)
        (1, 101, NOW, 1, "knowledge_gap"),
        (2, 102, NOW, 1, "knowledge_gap"),
        (3, 103, None, 1, "memory_error"),
        (4, 104, NOW, 2, "careless"),
        (5, 105, None, 2, "misread"),
        (6, 106, None, 1, None),
    ]
    subjects = [
        FakeSubject(1, "data_structure", "数据结构"),
        FakeSubject(2, "operating_system", "操作系统"),
    ]
    db = FakeDB([
        FakeResult(rows),
        FakeResult(subjects),
        FakeResult([]),  # knowledge-point rows
        FakeResult([]),  # previous window counts
    ])

    result = await service.get_stats(db, user_id=7, window_days=7)

    assert result["total_errors"] == 6
    assert result["unknown_count"] == 1
    assert result["pending_question_count"] == 0
    by_subject = {row["subject_id"]: row for row in result["by_subject"]}
    assert by_subject[1]["type_counts"] == {
        "knowledge_gap": 2,
        "memory_error": 1,
        "unknown": 1,
    }
    assert by_subject[1]["count"] == 4
    assert by_subject[2]["type_counts"] == {"careless": 1, "misread": 1}

    # Unclassified rows stay explicit and every per-subject total remains derivable
    # from its breakdown; the client can omit "unknown" from the classified matrix.
    assert sum(by_subject[1]["type_counts"].values()) == by_subject[1]["count"]
