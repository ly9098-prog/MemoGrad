"""Bounded task retry scheduling; callers retain failure classification and fencing."""

from __future__ import annotations

import random

from app.core.config import settings


def task_retry_delay(base_delay: float, retry_count: int) -> float:
    maximum = settings.TASK_RETRY_MAX_DELAY_SEC
    nominal = min(
        maximum, max(0.0, base_delay) * (2 ** min(30, max(0, retry_count - 1)))
    )
    return random.uniform(nominal * (1 - settings.TASK_RETRY_JITTER_RATIO), nominal)


def merge_retry_delay(plan_delay: float, requested_delay: float) -> float:
    """Clamp a caller-requested delay and merge it into the plan delay."""
    bounded = min(settings.TASK_RETRY_MAX_DELAY_SEC, max(0, requested_delay))
    return max(plan_delay, bounded)
