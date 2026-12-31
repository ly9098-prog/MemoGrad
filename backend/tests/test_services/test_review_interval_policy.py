from datetime import date, datetime, timedelta
from types import SimpleNamespace

import pytest

from app.services.review_interval_policy import (
    RETENTION_V2,
    SM2_V1,
    calc_retention_interval,
    normalize_review_policy,
    review_stage_from_mastery,
    review_stage_label,
)
from app.services.review_scheduler import _apply_sm2_update, _new_wrong_review_schedule
from app.services.review_utils import review_auto_mastered
from app.services.sm2_service import calc_sm2


def test_retention_v2_uses_early_1_2_4_day_intervals():
    expected = [(1, 1), (2, 2), (3, 4)]
    interval = 1
    repetitions = 0
    review_date = date(2026, 1, 1)

    for expected_repetitions, expected_interval in expected:
        result = calc_retention_interval(
            is_correct=True,
            repetitions=repetitions,
            interval=interval,
            actual_gap_days=interval,
            efactor=2.5,
            review_date=review_date,
        )
        assert (result["repetitions"], result["interval"]) == (
            expected_repetitions,
            expected_interval,
        )
        review_date = result["next_review_date"]
        repetitions = result["repetitions"]
        interval = result["interval"]


def test_retention_v2_adapts_to_late_answers_and_caps_maintenance():
    result = calc_retention_interval(
        is_correct=True,
        repetitions=4,
        interval=8,
        actual_gap_days=20,
        efactor=2.5,
        review_date=date(2026, 1, 30),
    )
    assert result["interval"] == 46
    assert result["next_review_date"] == date(2026, 3, 17)

    result = calc_retention_interval(
        is_correct=True,
        repetitions=8,
        interval=90,
        actual_gap_days=120,
        efactor=2.5,
        review_date=date(2026, 1, 30),
    )
    assert result["interval"] == 90


def test_retention_v2_failure_resets_stage_and_never_auto_mastered():
    result = calc_retention_interval(
        is_correct=False,
        repetitions=8,
        interval=90,
        actual_gap_days=120,
        efactor=2.5,
        review_date=date(2026, 1, 30),
    )
    assert result["repetitions"] == 0
    assert result["interval"] == 1
    assert not review_auto_mastered(8, RETENTION_V2)
    assert review_auto_mastered(3, SM2_V1)


def test_policy_names_and_stage_labels_are_explicit():
    assert normalize_review_policy("RETENTION_V2") == RETENTION_V2
    assert review_stage_label(RETENTION_V2, 2) == "early_4_day"
    assert review_stage_label(RETENTION_V2, 3) == "maintenance"
    assert review_stage_label(SM2_V1, 0) == "sm2_initial"
    assert review_stage_from_mastery(RETENTION_V2, 65) == "early_4_day"
    assert review_stage_from_mastery(RETENTION_V2, 80) == "maintenance"
    assert review_stage_from_mastery(SM2_V1, 45) == "sm2_interval"
    assert review_stage_from_mastery(SM2_V1, 20) == "sm2_initial"
    with pytest.raises(ValueError, match="不支持的复习策略版本"):
        normalize_review_policy("unknown")


def test_legacy_sm2_remains_unchanged_for_compatibility():
    result = calc_sm2(
        quality=4,
        efactor=2.5,
        interval=1,
        repetitions=1,
        review_date=date(2026, 1, 1),
    )
    assert result["interval"] == 6
    assert result["repetitions"] == 2
    assert result["next_review_date"] == date(2026, 1, 7)


def test_thirty_day_all_correct_load_simulation_matches_soft_budget_assumption():
    due_items = []
    processed_count = 0
    for day in range(30):
        due_items.extend([(day + 1, 0, 1, 2.5) for _ in range(10)])
        next_items = []
        for due_day, repetitions, interval, efactor in due_items:
            if due_day > day:
                next_items.append((due_day, repetitions, interval, efactor))
                continue
            processed_count += 1
            outcome = calc_retention_interval(
                is_correct=True,
                repetitions=repetitions,
                interval=interval,
                actual_gap_days=interval,
                efactor=efactor,
                review_date=date(2026, 1, 1) + timedelta(days=day),
            )
            next_items.append(
                (
                    day + outcome["interval"],
                    outcome["repetitions"],
                    outcome["interval"],
                    outcome["efactor"],
                )
            )
        due_items = next_items

    assert processed_count == 1170
    assert len(due_items) == 300


def test_scheduler_uses_schedule_version_and_config_only_for_new_schedules(monkeypatch):
    import app.services.review_scheduler as scheduler

    monkeypatch.setattr(scheduler.settings, "REVIEW_SCHEDULE_POLICY", RETENTION_V2)
    new_schedule = _new_wrong_review_schedule(
        4,
        12,
        120,
        SimpleNamespace(subject_id=2),
        date(2026, 1, 2),
    )
    assert new_schedule.algorithm_version == RETENTION_V2

    new_schedule.interval = 1
    new_schedule.repetitions = 1
    new_schedule.last_reviewed_at = None
    outcome, _, _, _ = _apply_sm2_update(new_schedule, 4)
    assert outcome["interval"] == 2
    assert new_schedule.interval == 2

    monkeypatch.setattr(scheduler.settings, "REVIEW_SCHEDULE_POLICY", SM2_V1)
    legacy_schedule = _new_wrong_review_schedule(
        4,
        13,
        130,
        SimpleNamespace(subject_id=2),
        date(2026, 1, 2),
    )
    assert legacy_schedule.algorithm_version == SM2_V1


def test_scheduler_spreads_exam_clamped_maintenance_interval(monkeypatch):
    import app.services.review_scheduler as scheduler

    monkeypatch.setattr(scheduler, "shanghai_today", lambda: date(2026, 12, 31))
    schedule = _new_wrong_review_schedule(
        4,
        12,
        120,
        SimpleNamespace(subject_id=2),
        datetime(2026, 12, 30, 16, 0, 0),
    )
    schedule.id = 42
    schedule.interval = 30
    schedule.repetitions = 4
    schedule.last_reviewed_at = datetime(2026, 12, 27, 16, 0, 0)

    outcome, _, _, _ = _apply_sm2_update(schedule, 4, review_deadline=date(2027, 1, 10))

    assert 3 <= outcome["interval"] <= 9
    assert outcome["next_review_date"] < date(2027, 1, 10)


def _simulate_30_day_review_load(
    *,
    capacity: int,
    fail_every: int | None = None,
    skip_first: int = 0,
) -> tuple[int, int, int, int]:
    """Return processed reviews, max backlog, final backlog, and future due."""
    today = date(2026, 1, 1)
    items: dict[int, tuple[int, int, int, float, int]] = {}
    next_id = 0
    processed = 0
    max_backlog = 0
    for day in range(30):
        for _ in range(10):
            items[next_id] = (day + 1, 0, 1, 2.5, 0)
            next_id += 1
        if day < skip_first:
            backlog = sum(1 for due_day, *_ in items.values() if due_day <= day)
            max_backlog = max(max_backlog, backlog)
            continue
        due = sorted(
            (key for key, value in items.items() if value[0] <= day),
            key=lambda key: (items[key][0], key),
        )
        for key in due[:capacity]:
            due_day, repetitions, interval, efactor, review_count = items[key]
            review_count += 1
            failed = bool(fail_every and review_count % fail_every == 0)
            outcome = calc_retention_interval(
                is_correct=not failed,
                repetitions=repetitions,
                interval=interval,
                actual_gap_days=max(1, day - (due_day - interval)),
                efactor=efactor,
                review_date=today + timedelta(days=day),
            )
            items[key] = (
                day + outcome["interval"],
                outcome["repetitions"],
                outcome["interval"],
                outcome["efactor"],
                review_count,
            )
            processed += 1
        backlog = sum(1 for due_day, *_ in items.values() if due_day <= day)
        max_backlog = max(max_backlog, backlog)
    final_due = sum(1 for due_day, *_ in items.values() if due_day <= 29)
    future = len(items) - final_due
    return processed, max_backlog, final_due, future


def test_thirty_day_review_load_simulation_keeps_every_task_and_exposes_backlog():
    # 10 new wrong questions/day; 90-minute plan maps to a 45-question soft
    # budget. The all-correct path leaves only a small month-end tail, while
    # repeated failures correctly expose a larger backlog without dropping
    # tasks. These are scheduling-load checks, not learning-outcome claims.
    all_correct = _simulate_30_day_review_load(capacity=45)
    assert all_correct == (1110, 25, 25, 275)
    assert sum(all_correct[2:]) == 300

    repeated_failures = _simulate_30_day_review_load(capacity=45, fail_every=4)
    assert repeated_failures == (1155, 205, 205, 95)
    assert sum(repeated_failures[2:]) == 300

    missed_ten_days = _simulate_30_day_review_load(capacity=45, skip_first=10)
    assert missed_ten_days == (900, 90, 60, 240)
    assert sum(missed_ten_days[2:]) == 300
