from datetime import date, datetime, timedelta
from types import SimpleNamespace

from app.services.review_exam_planning import (
    clamp_interval_for_exam,
    order_review_schedules,
    resolve_review_budget,
    review_priority_reason,
)

TODAY = date(2026, 12, 31)


def _schedule(schedule_id: int, next_review_at: datetime, question_id: int = 1):
    return SimpleNamespace(
        id=schedule_id, question_id=question_id, next_review_at=next_review_at
    )


def test_budget_uses_plan_and_reduces_near_exam_without_truncating():
    budget = resolve_review_budget(
        remaining=80,
        daily_minutes=90,
        target_date=TODAY + timedelta(days=10),
        today=TODAY,
    )
    assert budget.budget_source == "study_plan"
    assert budget.exam_phase == "sprint"
    assert budget.capacity == 34
    assert budget.recommended_today_count == 34
    assert budget.beyond_recommended_count == 46


def test_budget_uses_two_minutes_per_review_question_and_default_40():
    planned = resolve_review_budget(
        remaining=80, daily_minutes=90, target_date=None, today=TODAY
    )
    assert planned.capacity == 45
    assert planned.recommended_today_count == 45
    assert planned.beyond_recommended_count == 35

    unconfigured = resolve_review_budget(
        remaining=80, daily_minutes=None, target_date=None, today=TODAY
    )
    assert unconfigured.capacity == 40


def test_budget_falls_back_for_missing_and_expired_plan():
    missing = resolve_review_budget(
        remaining=12, daily_minutes=None, target_date=None, today=TODAY
    )
    assert (missing.budget_source, missing.recommended_today_count) == (
        "default",
        12,
    )

    expired = resolve_review_budget(
        remaining=40,
        daily_minutes=200,
        target_date=TODAY - timedelta(days=3),
        today=TODAY,
    )
    assert expired.plan_expired is True
    assert expired.budget_source == "default_expired"
    assert expired.recommended_today_count == 40
    assert expired.beyond_recommended_count == 0


def test_budget_ignores_non_numeric_plan_values_and_accepts_datetime_targets():
    weird = resolve_review_budget(
        remaining=50,
        daily_minutes=object(),
        target_date=datetime(2027, 1, 10, 8, 0),
        today=TODAY,
    )
    assert weird.budget_source == "default"
    assert weird.exam_phase == "sprint"
    assert weird.capacity == 30
    assert weird.recommended_today_count == 30
    assert weird.days_to_exam == 10


def test_budget_subtracts_today_completed_from_soft_budget():
    budget = resolve_review_budget(
        remaining=40,
        completed_today=10,
        daily_minutes=90,
        target_date=None,
        today=TODAY,
    )
    assert budget.capacity == 45
    assert budget.recommended_today_count == 35
    assert budget.beyond_recommended_count == 5

    just_used = resolve_review_budget(
        remaining=5,
        completed_today=45,
        daily_minutes=90,
        target_date=None,
        today=TODAY,
    )
    assert just_used.capacity == 45
    assert just_used.recommended_today_count == 0
    assert just_used.beyond_recommended_count == 5

    over = resolve_review_budget(
        remaining=8,
        completed_today=50,
        daily_minutes=90,
        target_date=None,
        today=TODAY,
    )
    assert over.recommended_today_count == 0
    assert over.beyond_recommended_count == 8


def test_budget_subtracts_completed_after_exam_reduction_and_default():
    sprint = resolve_review_budget(
        remaining=60,
        completed_today=10,
        daily_minutes=90,
        target_date=TODAY + timedelta(days=10),
        today=TODAY,
    )
    assert sprint.capacity == 34
    assert sprint.exam_phase == "sprint"
    assert sprint.recommended_today_count == 24
    assert sprint.beyond_recommended_count == 36

    default = resolve_review_budget(
        remaining=50,
        completed_today=10,
        daily_minutes=None,
        target_date=None,
        today=TODAY,
    )
    assert default.capacity == 40
    assert default.recommended_today_count == 30
    assert default.beyond_recommended_count == 20

    expired = resolve_review_budget(
        remaining=50,
        completed_today=10,
        daily_minutes=200,
        target_date=TODAY - timedelta(days=1),
        today=TODAY,
    )
    assert expired.plan_expired is True
    assert expired.recommended_today_count == 30
    assert expired.beyond_recommended_count == 20

    cleared = resolve_review_budget(
        remaining=50,
        completed_today=None,
        daily_minutes=90,
        target_date=None,
        today=TODAY,
    )
    assert cleared.recommended_today_count == 45


def test_order_interleaves_overdue_weak_and_normal_without_dropping():
    today_start = datetime(2026, 12, 30, 16, 0, 0)
    schedules = [
        _schedule(1, today_start - timedelta(days=3), 1),
        _schedule(2, today_start - timedelta(days=2), 2),
        _schedule(3, today_start - timedelta(days=1), 3),
        _schedule(4, today_start + timedelta(hours=1), 4),
        _schedule(5, today_start + timedelta(hours=2), 5),
        _schedule(6, today_start + timedelta(hours=3), 6),
    ]
    ordered = order_review_schedules(
        schedules, weak_question_ids={4}, today_start=today_start
    )

    assert {item.id for item in ordered} == set(range(1, 7))
    assert [item.id for item in ordered[:3]] == [1, 4, 5]
    assert [item.id for item in ordered] == [1, 4, 5, 2, 3, 6]
    assert 4 in [item.id for item in ordered[:6]]
    assert (
        review_priority_reason(
            schedules[0], weak_question_ids=set(), today_start=today_start
        )
        == "逾期优先"
    )
    assert (
        review_priority_reason(
            schedules[3], weak_question_ids={4}, today_start=today_start
        )
        == "薄弱知识点优先"
    )


def test_order_review_schedules_rotates_small_batches_without_starvation():
    today_start = datetime(2026, 12, 30, 16, 0, 0)
    schedules = [
        _schedule(index, today_start - timedelta(days=5), 1) for index in range(1, 21)
    ]
    schedules.extend(
        [
            _schedule(21, today_start + timedelta(hours=1), 2),
            _schedule(22, today_start + timedelta(hours=2), 3),
            _schedule(23, today_start + timedelta(hours=3), 4),
            _schedule(24, today_start + timedelta(hours=4), 5),
        ]
    )
    weak = {21, 22}
    remaining = list(schedules)
    seen: set[int] = set()
    rotation = 0
    for _ in range(6):
        ordered = order_review_schedules(
            remaining,
            weak_question_ids=weak,
            today_start=today_start,
            rotation=rotation,
        )
        batch = ordered[:5]
        ids = {item.id for item in batch}
        seen.update(ids)
        remaining = [item for item in remaining if item.id not in ids]
        rotation += len(batch)
        if not remaining:
            break
    assert {21, 22, 23, 24} <= seen
    assert seen == set(range(1, 25))


def test_order_keeps_strict_priority_when_queue_fits_budget():
    today_start = datetime(2026, 12, 30, 16, 0, 0)
    schedules = [
        _schedule(1, today_start + timedelta(hours=3), 11),
        _schedule(2, today_start - timedelta(days=1), 12),
        _schedule(3, today_start + timedelta(hours=1), 13),
        _schedule(4, today_start - timedelta(days=2), 14),
    ]
    ordered = order_review_schedules(
        schedules,
        weak_question_ids={13},
        today_start=today_start,
        interleave=False,
    )
    assert [item.id for item in ordered] == [4, 2, 3, 1]


def test_exam_cap_keeps_maintenance_reviews_before_the_target_date():
    assert (
        clamp_interval_for_exam(
            interval=30, today=TODAY, target_date=TODAY + timedelta(days=10)
        )
        == 9
    )
    spread = {
        clamp_interval_for_exam(
            interval=30,
            today=TODAY,
            target_date=TODAY + timedelta(days=10),
            spread_key=key,
        )
        for key in range(1, 25)
    }
    assert len(spread) > 1
    assert min(spread) >= 3
    assert max(spread) <= 9
    assert (
        clamp_interval_for_exam(
            interval=30,
            today=TODAY,
            target_date=TODAY + timedelta(days=2),
            spread_key=1,
        )
        == 30
    )
    assert (
        clamp_interval_for_exam(
            interval=4,
            today=TODAY,
            target_date=TODAY + timedelta(days=10),
            spread_key=1,
        )
        == 4
    )
    assert (
        clamp_interval_for_exam(
            interval=30, today=TODAY, target_date=TODAY + timedelta(days=90)
        )
        == 30
    )
    assert clamp_interval_for_exam(interval=30, today=TODAY, target_date=None) == 30
