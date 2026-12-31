"""Versioned interval policies for scheduled review."""

from __future__ import annotations

import math
from datetime import date, timedelta

SM2_V1 = "sm2_v1"
RETENTION_V2 = "retention_v2"
SUPPORTED_REVIEW_POLICIES = frozenset({SM2_V1, RETENTION_V2})
RETENTION_V2_MAX_INTERVAL_DAYS = 90
_REPETITIONS_BY_MASTERY = {20: 0, 45: 1, 65: 2, 80: 3, 90: 4}


def normalize_review_policy(value: str | None) -> str:
    policy = str(value or SM2_V1).strip().lower()
    if policy not in SUPPORTED_REVIEW_POLICIES:
        raise ValueError(f"不支持的复习策略版本: {policy}")
    return policy


def review_stage_label(algorithm_version: str, repetitions: int | None) -> str:
    reps = max(0, int(repetitions or 0))
    if algorithm_version == RETENTION_V2:
        if reps < 1:
            return "early_1_day"
        if reps < 2:
            return "early_2_day"
        if reps < 3:
            return "early_4_day"
        return "maintenance"
    return "sm2_initial" if reps == 0 else "sm2_interval"


def review_stage_from_mastery(
    algorithm_version: str, mastery_percent: int | None
) -> str:
    """Reconstruct the post-review stage stored by the compatibility mapping."""
    mastery = int(mastery_percent or 20)
    if mastery >= 100:
        repetitions = 5
    else:
        repetitions = _REPETITIONS_BY_MASTERY.get(mastery, 0)
    return review_stage_label(algorithm_version, repetitions)


def calc_retention_interval(
    *,
    is_correct: bool,
    repetitions: int,
    interval: int,
    actual_gap_days: int,
    efactor: float,
    review_date: date,
) -> dict:
    """Schedule 1/2/4-day consolidation, then low-frequency maintenance.

    The policy uses answer correctness and elapsed calendar days only. It does
    not treat a heuristic score as a probability of remembering.
    """
    if is_correct:
        next_repetitions = max(0, int(repetitions)) + 1
        if next_repetitions <= 3:
            next_interval = (1, 2, 4)[next_repetitions - 1]
        else:
            observed_gap = max(1, int(actual_gap_days))
            baseline = max(4, int(interval), observed_gap)
            next_interval = min(
                RETENTION_V2_MAX_INTERVAL_DAYS,
                max(5, math.ceil(baseline * 2.3)),
            )
    else:
        next_repetitions = 0
        next_interval = 1

    return {
        "efactor": float(efactor),
        "interval": next_interval,
        "repetitions": next_repetitions,
        "next_review_date": review_date + timedelta(days=next_interval),
    }
