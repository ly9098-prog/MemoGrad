"""Task types consumed by the standalone worker role.

Both reapers cover all dispatcher task types plus AI prewarm. Prewarm has its
own execution loop, but its durable lease still needs reaping if that worker
crashes; therefore it is included only in the reaper list.
"""

from __future__ import annotations

from app.services.ai.prewarm_transition import dead_retry_budget

_DEAD_RETRY_BUDGET_POLICIES = {
    "prewarm_analysis": dead_retry_budget,
}


def dead_retry_budget_for_task(task_type: str, task_data: dict) -> int | None:
    policy = _DEAD_RETRY_BUDGET_POLICIES.get(task_type)
    return policy(task_data) if policy else None


DISPATCHER_TASK_TYPES = [
    "import_pipeline",
    "image_pipeline",
    "excel_pipeline",
    "resume_pipeline",
    "admin_resume",
    "batch_image",
    "formula_batch",
    "answer_projection",
    "error_diagnosis",
]

REAPER_TASK_TYPES = [
    *DISPATCHER_TASK_TYPES,
    "prewarm_analysis",
]

# Producer whitelist. Deliberately identical to REAPER_TASK_TYPES: a task type
# with no consuming loop would leave a ready key and a task hash nobody drains.
# ``export_mistakes`` / ``ocr_pipeline`` stay visible to admin inspection but are
# not producible until a worker loop owns them.
ENQUEUE_TASK_TYPES = frozenset(REAPER_TASK_TYPES)


def enqueue_task_types() -> frozenset[str]:
    """Return the producer whitelist as of *this* call.

    Application code never reassigns ``ENQUEUE_TASK_TYPES``, so production
    always gets the strict constant above and an unknown type stays a
    ``ValueError``. The accessor exists so a test that drives the real queue with
    a synthetic namespace (``owned_recovery``, ``v2_fence``, ...) can extend the
    attribute for its own process only; validation must therefore ask here
    instead of importing the value once at module load.
    """
    return ENQUEUE_TASK_TYPES
