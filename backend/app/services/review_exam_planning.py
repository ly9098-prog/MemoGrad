"""Exam-aware review budget and starvation-safe queue ordering."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta

DEFAULT_REVIEW_CAPACITY = 40
MIN_REVIEW_CAPACITY = 10
MAX_REVIEW_CAPACITY = 60
EXAM_REVIEW_SPREAD_DAYS = 7


@dataclass(frozen=True)
class ReviewBudget:
    recommended_today_count: int
    beyond_recommended_count: int
    capacity: int
    budget_source: str
    days_to_exam: int | None
    exam_phase: str
    priority_note: str
    plan_target_date: date | None
    plan_expired: bool


def _valid_target_date(target_date: date | datetime | None) -> date | None:
    if isinstance(target_date, datetime):
        target_date = target_date.date()
    return target_date if isinstance(target_date, date) else None


def _plan_capacity(daily_minutes: int | float | None) -> tuple[int, str, str | None]:
    planned_minutes = (
        int(daily_minutes)
        if isinstance(daily_minutes, (int, float))
        and not isinstance(daily_minutes, bool)
        else None
    )
    if planned_minutes is not None and 15 <= planned_minutes <= 720:
        capacity = max(
            MIN_REVIEW_CAPACITY,
            min(MAX_REVIEW_CAPACITY, round(planned_minutes / 2)),
        )
        return (
            capacity,
            "study_plan",
            (
                f"按每日学习计划 {planned_minutes} 分钟、约 2 分钟/题折算复习软预算，"
                "建议外题目仍可继续。"
            ),
        )
    return DEFAULT_REVIEW_CAPACITY, "default", None


def _exam_window_plan(
    capacity: int, source: str, days_to_exam: int
) -> tuple[int, str, str, str]:
    if days_to_exam <= 14:
        reduced = max(MIN_REVIEW_CAPACITY, (capacity * 3 + 3) // 4)
        note = (
            f"距目标日 {days_to_exam} 天，先完成逾期和薄弱题，"
            f"软预算降为每日 {reduced} 道；积压仍可继续。"
        )
        return reduced, source, "sprint", note
    if days_to_exam <= 45:
        return (
            capacity,
            source,
            "sprint",
            (
                f"距目标日 {days_to_exam} 天，优先完成逾期和薄弱题，"
                f"建议预算保持每日 {capacity} 道；积压仍可继续。"
            ),
        )
    if days_to_exam <= 180:
        return (
            capacity,
            source,
            "steady",
            (
                f"距目标日 {days_to_exam} 天，按稳定节奏完成到期复习，"
                f"建议每日 {capacity} 道；积压仍可继续。"
            ),
        )
    return (
        capacity,
        source,
        "foundation",
        (
            f"距目标日 {days_to_exam} 天，先打牢基础，"
            f"建议每日 {capacity} 道；积压仍可继续。"
        ),
    )


def _resolve_exam_window(
    *,
    capacity: int,
    source: str,
    note: str | None,
    target_date: date | None,
    today: date,
) -> tuple[int, str, str, int | None, bool, str]:
    if target_date is None:
        default_note = (
            note or "未设置学习计划，按每日 40 道软建议分批；建议外题目仍可继续。"
        )
        return capacity, source, "unconfigured", None, False, default_note
    days_to_exam = (target_date - today).days
    if days_to_exam < 0:
        return (
            DEFAULT_REVIEW_CAPACITY,
            "default_expired",
            "expired",
            days_to_exam,
            True,
            "目标考试日期已过，已安全回退为每日 40 道软建议；请更新学习计划。",
        )
    capacity, source, phase, note = _exam_window_plan(capacity, source, days_to_exam)
    return capacity, source, phase, days_to_exam, False, note


def resolve_review_budget(
    *,
    remaining: int,
    daily_minutes: int | None,
    target_date: date | None,
    today: date,
    completed_today: int = 0,
) -> ReviewBudget:
    """Resolve a soft daily budget; it never truncates the due task set.

    Today's already completed count (reviewed plus manually mastered, deduped
    by question) consumes the day's capacity before recommending what is left.
    """
    remaining = max(0, int(remaining or 0))
    completed_today = max(0, int(completed_today or 0))
    target = _valid_target_date(target_date)
    capacity, source, note = _plan_capacity(daily_minutes)
    capacity, source, phase, days_to_exam, plan_expired, note = _resolve_exam_window(
        capacity=capacity,
        source=source,
        note=note,
        target_date=target,
        today=today,
    )

    remaining_capacity = max(0, capacity - completed_today)
    recommended = min(remaining, remaining_capacity)
    return ReviewBudget(
        recommended_today_count=recommended,
        beyond_recommended_count=max(0, remaining - recommended),
        capacity=max(0, capacity),
        budget_source=source,
        days_to_exam=days_to_exam,
        exam_phase=phase,
        priority_note=note,
        plan_target_date=target,
        plan_expired=plan_expired,
    )


def _schedule_time(schedule) -> datetime:
    value = getattr(schedule, "next_review_at", None)
    return value if isinstance(value, datetime) else datetime.max


def _schedule_id(schedule) -> int:
    return int(getattr(schedule, "id", 0) or 0)


def order_review_schedules(
    schedules: list,
    *,
    weak_question_ids: set[int],
    today_start: datetime,
    rotation: int = 0,
    interleave: bool = True,
) -> list:
    """Interleave overdue, weak and normal tasks to avoid starvation.

    Every task remains in the returned list exactly once. Each six-slot cycle
    carries three overdue, two weak and one normal task; ``rotation`` shifts
    the starting slot across independently fetched batches so small batches
    cannot repeatedly land on the same priority bucket. When ``interleave``
    is false (the queue fits today's soft budget) strict overdue -> weak ->
    normal order is kept so a newly due task never jumps ahead of overdue ones.
    """
    overdue: list = []
    weak: list = []
    normal: list = []
    for schedule in schedules:
        if _schedule_time(schedule) < today_start:
            overdue.append(schedule)
        elif int(getattr(schedule, "question_id", 0) or 0) in weak_question_ids:
            weak.append(schedule)
        else:
            normal.append(schedule)
    for bucket in (overdue, weak, normal):
        bucket.sort(key=lambda item: (_schedule_time(item), _schedule_id(item)))
    if not interleave:
        return overdue + weak + normal

    slots = ("overdue", "weak", "normal", "overdue", "weak", "overdue")
    buckets = {"overdue": overdue, "weak": weak, "normal": normal}
    positions = {"overdue": 0, "weak": 0, "normal": 0}
    ordered: list = []
    slot_index = int(rotation or 0) % len(slots)
    total = len(schedules)
    while len(ordered) < total:
        bucket_name = slots[slot_index % len(slots)]
        bucket = buckets[bucket_name]
        position = positions[bucket_name]
        if position < len(bucket):
            ordered.append(bucket[position])
            positions[bucket_name] = position + 1
        slot_index += 1
    return ordered


def review_priority_reason(
    schedule,
    *,
    weak_question_ids: set[int],
    today_start: datetime,
) -> str:
    if _schedule_time(schedule) < today_start:
        return "逾期优先"
    if int(getattr(schedule, "question_id", 0) or 0) in weak_question_ids:
        return "薄弱知识点优先"
    return "按到期顺序"


def clamp_interval_for_exam(
    *,
    interval: int,
    today: date,
    target_date: date | None,
    spread_key: int | None = None,
) -> int:
    """Keep overdue maintenance ahead of an exam without crowding one day."""
    if isinstance(target_date, datetime):
        target_date = target_date.date()
    if not isinstance(target_date, date):
        return max(1, int(interval))
    days_to_exam = (target_date - today).days
    if days_to_exam <= 2 or days_to_exam > 60:
        return max(1, int(interval))
    latest_interval = max(1, days_to_exam - 1)
    interval = max(1, int(interval))
    if interval <= latest_interval or spread_key is None:
        return min(interval, latest_interval)
    window = min(EXAM_REVIEW_SPREAD_DAYS, latest_interval)
    start = max(1, latest_interval - window + 1)
    mixed = (abs(int(spread_key)) * 2654435761) & 0xFFFFFFFF
    return start + (mixed % window)


def clamped_next_review_date(
    *,
    interval: int,
    today: date,
    target_date: date | None,
    spread_key: int | None = None,
) -> tuple[int, date]:
    capped = clamp_interval_for_exam(
        interval=interval,
        today=today,
        target_date=target_date,
        spread_key=spread_key,
    )
    return capped, today + timedelta(days=capped)
