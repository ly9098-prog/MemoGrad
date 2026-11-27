"""Client observations, legacy hashes and canonical replay; synthetic data only."""

import hashlib
import json
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.schemas.answer_timing import AnswerTiming, normalize_answer_timing
from app.schemas.practice import AnswerSubmit
from app.services.practice.merge_utils import practice_submission_fingerprint
from app.services.practice_service import (
    PracticeSubmissionConflictError,
    _replay_committed_submission,
)


def timing(**overrides):
    return (
        dict(
            version=1,
            first_answered_at="2026-11-27T08:00:00+08:00",
            last_answered_at="2026-11-27T00:00:01Z",
            first_answer_seq=1,
            last_answer_seq=2,
            clock_status="client_reported",
        )
        | overrides
    )


def fingerprint(metadata=None):
    answer = dict(question_id=1, user_answer="A", used_time=2)
    if metadata is not None:
        answer["answer_timing"] = metadata
    return practice_submission_fingerprint(
        answers=[answer],
        skipped_question_ids=[],
        batch_token="synthetic-token",
        session_meta=dict(request_id="request", subject_id=1),
    )


@pytest.mark.parametrize(
    "invalid",
    [
        {"version": True},
        {"version": 1.0},
        {"version": "1"},
        {"first_answered_at": "2026-11-27T00:00:00"},
        {"first_answered_at": 1795737600},
        {"first_answered_at": "1795737600"},
        {"last_answered_at": "bad"},
        {"first_answer_seq": True},
        {"first_answer_seq": "1"},
        {"first_answer_seq": 0},
        {"last_answer_seq": 1.5},
        {"last_answer_seq": 9_007_199_254_740_992},
        {"first_answer_seq": 3},
        {"clock_status": "trusted"},
        {"last_answered_at": "2026-11-26T23:59:59Z"},
        {"extra": "history"},
    ],
)
def test_invalid_observations_rejected_at_both_boundaries(invalid):
    with pytest.raises(ValidationError):
        AnswerSubmit(question_id=1, user_answer="A", answer_timing=timing(**invalid))
    with pytest.raises(ValueError):
        fingerprint(timing(**invalid))


def test_normalization_precision_and_clock_anomaly():
    canonical = normalize_answer_timing(timing())
    assert canonical["first_answered_at"] == "2026-11-27T00:00:00.000000Z"
    assert fingerprint(timing()) == fingerprint(canonical)
    assert fingerprint(
        timing(last_answered_at="2026-11-27T00:00:01.000001Z")
    ) != fingerprint(timing())
    assert (
        AnswerTiming.model_validate(
            timing(
                last_answered_at="2026-11-26T00:00:00Z", clock_status="clock_anomaly"
            )
        ).last_answer_seq
        == 2
    )


def test_exact_legacy_v3_hash_and_null_omission():
    payload = dict(
        v=3,
        answers=[dict(question_id=1, user_answer="A", used_time=2, request_id=None)],
        skipped_question_ids=[],
        batch_token="synthetic-token",
        session=dict(
            request_id="request",
            subject_id=1,
            mode="random",
            started_at="",
            finished_at="",
            duration_sec=0,
            question_count=0,
            answered_count=0,
        ),
    )
    expected = hashlib.sha256(
        json.dumps(
            payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")
        ).encode()
    ).hexdigest()
    assert fingerprint() == expected
    assert fingerprint(timing()) != expected
    answer = AnswerSubmit(question_id=1, user_answer="A", used_time=2).model_dump()
    assert (
        practice_submission_fingerprint(
            answers=[answer],
            skipped_question_ids=[],
            session_meta=dict(request_id="request", subject_id=1),
            batch_token="synthetic-token",
        )
        == expected
    )


def test_metadata_bound_to_replay():
    existing = SimpleNamespace(
        submission_payload_hash=fingerprint(timing()),
        submission_response={"results": []},
    )
    assert _replay_committed_submission(
        existing, fingerprint(normalize_answer_timing(timing()))
    ) == {"results": []}
    with pytest.raises(PracticeSubmissionConflictError):
        _replay_committed_submission(existing, fingerprint(timing(last_answer_seq=3)))
