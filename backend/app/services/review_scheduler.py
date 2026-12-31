import hashlib
import logging
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.subject_scope import selected_408_subject_ids
from app.core.time_utils import (
    normalize_to_naive_utc,
    shanghai_date_utc_range,
    shanghai_today,
    shanghai_today_boundaries,
    utcnow,
)
from app.models.admin import QuestionVersion, QuestionVersionKnowledgePoint, Subject
from app.models.question import Question
from app.models.review_scheduler import ReviewRecord, ReviewSchedule
from app.models.study_plan import StudyPlan
from app.models.user_knowledge_state import UserKnowledgeState
from app.models.wrong_question import WrongQuestion
from app.services.question_revision_service import (
    load_latest_question_revision_ids,
    load_revision_kp_names,
    load_revision_views,
)
from app.services.review_exam_planning import (
    clamped_next_review_date,
    order_review_schedules,
    resolve_review_budget,
    review_priority_reason,
)
from app.services.review_interval_policy import (
    RETENTION_V2,
    SM2_V1,
    calc_retention_interval,
    normalize_review_policy,
    review_stage_from_mastery,
    review_stage_label,
)
from app.services.review_local_locks import acquire_sqlite_review_lock
from app.services.review_text_utils import (
    sanitize_review_content as _sanitize_review_content,
)
from app.services.review_text_utils import (
    sanitize_review_option_value as _sanitize_review_option_value,  # noqa: F401
)
from app.services.review_text_utils import (
    sanitize_review_options as _sanitize_review_options,
)
from app.services.review_text_utils import (
    sanitize_review_text as _sanitize_review_text,  # noqa: F401
)
from app.services.review_utils import (
    review_auto_mastered,
    review_mastery_percent,
)
from app.services.review_utils import (
    review_item_error_meta as _review_item_error_meta,
)
from app.services.sm2_service import calc_sm2
from app.utils.answer_normalizer import (
    extract_multi_blank_slot_ids,
    is_answer_correct,
)

# Asia/Shanghai = UTC+8, no DST
_SHANGHAI_TZ = timezone(timedelta(hours=8))
logger = logging.getLogger(__name__)


def _schedule_algorithm_version(schedule: ReviewSchedule) -> str:
    version = getattr(schedule, "algorithm_version", SM2_V1)
    return normalize_review_policy(version if isinstance(version, str) else SM2_V1)


async def _load_active_review_plan(db: AsyncSession, user_id: int) -> StudyPlan | None:
    return await db.scalar(
        select(StudyPlan).where(
            StudyPlan.user_id == user_id,
            StudyPlan.is_active.is_(True),
        )
    )


async def _weak_review_question_ids(
    db: AsyncSession, user_id: int, schedules: list[ReviewSchedule]
) -> set[int]:
    version_ids = [
        int(schedule.question_version_id)
        for schedule in schedules
        if schedule.question_version_id
    ]
    if not version_ids:
        return set()
    weak_kp_ids = set(
        (
            await db.scalars(
                select(UserKnowledgeState.knowledge_point_id).where(
                    UserKnowledgeState.user_id == user_id,
                    or_(
                        UserKnowledgeState.weakness_level == "weak",
                        and_(
                            UserKnowledgeState.confidence >= 0.3,
                            UserKnowledgeState.mastery_score < 60,
                        ),
                    ),
                )
            )
        ).all()
    )
    if not weak_kp_ids:
        return set()
    rows = await db.execute(
        select(func.distinct(QuestionVersion.question_id))
        .join(
            QuestionVersionKnowledgePoint,
            QuestionVersionKnowledgePoint.question_version_id == QuestionVersion.id,
        )
        .where(
            QuestionVersion.id.in_(version_ids),
            QuestionVersionKnowledgePoint.knowledge_point_id.in_(weak_kp_ids),
        )
    )
    return {int(row[0]) for row in rows.all()}


async def _active_review_deadline(db: AsyncSession, user_id: int) -> date | None:
    cache = getattr(db, "_review_deadline_cache", None)
    if cache is None:
        cache = {}
        setattr(db, "_review_deadline_cache", cache)
    if user_id not in cache:
        plan = await _load_active_review_plan(db, user_id)
        today = shanghai_today()
        target_date = getattr(plan, "target_date", None)
        if isinstance(target_date, datetime):
            target_date = target_date.date()
        cache[user_id] = (
            target_date
            if isinstance(target_date, date) and target_date > today
            else None
        )
    return cache[user_id]


async def _active_408_subject_ids(db: AsyncSession) -> set[int]:
    result = await db.execute(select(Subject))
    return selected_408_subject_ids(result.scalars().all())


def _review_408_scope_condition(subject_ids: set[int]):
    # Prefer immutable revision subject identity; legacy revisions may have a
    # null subject_id, so fall back to the schedule snapshot in that case.
    return or_(
        QuestionVersion.subject_id.in_(subject_ids),
        and_(
            QuestionVersion.subject_id.is_(None),
            ReviewSchedule.subject_id.in_(subject_ids),
        ),
    )


# Keep review payload rendering consistent with the practice/wrong-book APIs.
# Review used to return raw immutable revision content, which meant OCR line
# breaks/admin-only fields could reappear only in the review flow.


def _review_question_payload(
    schedule: ReviewSchedule,
    revision,
    knowledge_points: list[str] | None = None,
    priority_reason: str = "",
) -> dict:
    content = _sanitize_review_content(revision.content)
    algorithm_version = _schedule_algorithm_version(schedule)
    return {
        "schedule_id": schedule.id,
        "question_id": schedule.question_id,
        "question_version_id": schedule.question_version_id,
        "occurrence_seq": schedule.occurrence_seq,
        "subject_id": schedule.subject_id,
        "subject_code": revision.subject_ref.code if revision.subject_ref else "",
        "subject_name": revision.subject_ref.name if revision.subject_ref else "",
        "question_type": revision.question_type,
        "stem": content.get("text") or content.get("stem") or "",
        "options": _sanitize_review_options(revision.options),
        "content": content,
        "knowledge_points": list(knowledge_points or []),
        "image_url": revision.image_url,
        "interval": schedule.interval,
        "repetitions": schedule.repetitions,
        "ease_factor": schedule.ease_factor,
        "algorithm_version": algorithm_version,
        "review_stage": review_stage_label(algorithm_version, schedule.repetitions),
        "priority_reason": priority_reason,
    }


# Review mastery belongs to the immutable scheduled revision.  It must not be
# inferred from UserQuestionState because that table represents the mutable
# current-question adaptive state.  Successful SM-2 repetitions map onto the
# same visible mastery percentages used elsewhere in the product.
async def lock_review_request(
    db: AsyncSession,
    *,
    user_id: int,
    request_id: str,
) -> None:
    """Serialize one user's idempotency key before any review mutation."""
    await _lock_review_user(db, user_id)
    bind = db.get_bind()
    dialect = getattr(bind.dialect, "name", "")
    if dialect == "sqlite":
        await acquire_sqlite_review_lock(db, (0, int(user_id), str(request_id)))
        return
    if dialect != "postgresql":
        return
    digest = hashlib.sha256(str(request_id).encode("utf-8")).digest()
    request_lock = int.from_bytes(digest[:4], "big") & 0x7FFFFFFF
    await db.execute(
        select(func.pg_advisory_xact_lock(int(user_id) & 0x7FFFFFFF, request_lock))
    )


async def lock_question_review_state(
    db: AsyncSession,
    *,
    user_id: int,
    question_id: int,
) -> None:
    """Serialize one user's review/wrong-book state transitions on PostgreSQL.

    The database owns uniqueness, while this transaction-scoped lock prevents two
    concurrent requests from advancing the same schedule occurrence out of order.
    SQLite is a development fallback and relies on its writer serialization plus
    the database unique constraints.
    """
    await _lock_review_user(db, user_id)
    bind = db.get_bind()
    dialect = getattr(bind.dialect, "name", "")
    if dialect == "sqlite":
        await acquire_sqlite_review_lock(db, (1, int(user_id), int(question_id)))
        return
    if dialect != "postgresql":
        return

    # Use PostgreSQL's two-int advisory-lock form so asyncpg never has to infer a
    # 64-bit bind parameter from a Python int.  Masking only affects unrealistically
    # large IDs; any collision merely serializes unrelated work and cannot corrupt
    # state.
    lock_user = int(user_id) & 0x7FFFFFFF
    lock_question = int(question_id) & 0x7FFFFFFF
    await db.execute(select(func.pg_advisory_xact_lock(lock_user, lock_question)))


async def _lock_review_user(db: AsyncSession, user_id: int) -> None:
    """Acquire the outermost transaction mutex before request/question/row locks.

    All multi-question paths (including wrong-book batches) enter through these
    locks. Serializing each user's mutations prevents cycles even when callers
    already hold a different request key or a rotated queue order. The negative
    PostgreSQL namespace cannot collide with the existing positive lock keys.
    """
    dialect = db.get_bind().dialect.name
    if dialect == "sqlite":
        await acquire_sqlite_review_lock(db, (-1, int(user_id)))
    elif dialect == "postgresql":
        await db.execute(
            select(func.pg_advisory_xact_lock(-(int(user_id) & 0x7FFFFFFF) - 1, -1))
        )


async def lock_review_user(db: AsyncSession, user_id: int) -> None:
    """Public entry for callers that must lock before loading owned rows."""
    await _lock_review_user(db, user_id)


async def _sync_schedule_to_wq(
    db: AsyncSession,
    schedule: ReviewSchedule,
    latest_wrong_answer: str | None = None,
) -> WrongQuestion | None:
    """Persist schedule state back to the single wrong-book row for this question."""
    wq = await db.scalar(
        select(WrongQuestion).where(
            WrongQuestion.user_id == schedule.user_id,
            WrongQuestion.question_id == schedule.question_id,
        ).execution_options(populate_existing=True)
    )
    if wq is None:
        return None

    # ReviewSchedule is always rebound when a newer wrong revision is produced.
    # Keep the wrong-book row and schedule on exactly the same immutable revision.
    version_changed = int(wq.question_version_id or 0) != int(
        schedule.question_version_id
    )
    wq.question_version_id = int(schedule.question_version_id)
    if version_changed:
        # AI analysis is revision-specific.  Once review moves to a newer
        # immutable question version, never keep advice generated for the old
        # stem/options/answer snapshot.
        wq.ai_analysis = None
    # ``WrongQuestion.last_review_at`` is the legacy storage backing the public
    # ``last_wrong_at`` field. A correct review must not make the UI claim the
    # learner was wrong again just now; true review time lives on ReviewSchedule.
    wq.mastered = bool(schedule.mastered)
    if schedule.mastered:
        if wq.mastered_at is None:
            # Mirror the schedule's own event timestamp so the wrong-book view
            # and the review queue agree on when mastery happened.
            wq.mastered_at = (
                getattr(schedule, "mastered_at", None)
                or schedule.last_reviewed_at
                or utcnow()
            )
    else:
        wq.mastered_at = None

    if latest_wrong_answer is not None:
        # A wrong review attempt changes the exact AI-analysis input just like a
        # wrong practice attempt. Drop the old embedded analysis immediately so
        # wrong-detail can never show advice for the previous answer while a new
        # prewarm is being generated.
        wq.ai_analysis = None
        wq.wrong_answer = latest_wrong_answer
        wq.last_review_at = schedule.last_reviewed_at or utcnow()
        wq.review_count = (wq.review_count or 0) + 1
        wq.mastered = False
        wq.mastered_at = None

    return wq


def _latest_revision_view(latest_views: dict, latest_version_id, schedule):
    """Return the current approved revision view, or ``None`` if withdrawn."""
    if latest_version_id is None:
        return None
    view = latest_views.get(int(latest_version_id or int(schedule.question_version_id)))
    if view is None:
        return None
    if "is_active" in vars(view) and view.is_active is not True:
        return None
    return view


def _log_missing_review_revision(
    user_id: int, schedule: ReviewSchedule, question_id: int
) -> None:
    logger.warning(
        "review.latest_revision_missing uid=%s schedule_id=%s question_id=%s",
        user_id,
        schedule.id,
        question_id,
    )


async def _lock_and_rebind_latest_revision(
    db: AsyncSession,
    *,
    user_id: int,
    schedule: ReviewSchedule,
    latest_version_id: int,
    revision,
) -> tuple[ReviewSchedule | None, bool]:
    """Lock one stale schedule and rebind it; ``(None, False)`` means skip it."""
    question_id = int(schedule.question_id)
    await lock_question_review_state(db, user_id=user_id, question_id=question_id)
    locked = await db.scalar(
        select(ReviewSchedule)
        .where(
            ReviewSchedule.id == schedule.id,
            ReviewSchedule.user_id == user_id,
            ReviewSchedule.question_id == question_id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if locked is None or not locked.is_active or locked.mastered:
        return None, False

    # Another request may have completed the same rebind while this one waited
    # for the row/advisory lock. Only the request that actually changes the
    # revision consumes a new occurrence sequence.
    if int(locked.question_version_id) != int(latest_version_id):
        locked.question_version_id = int(latest_version_id)
        locked.subject_id = revision.subject_id
        locked.occurrence_seq = int(locked.occurrence_seq or 0) + 1
        await _sync_schedule_to_wq(db, locked)
        await db.flush()
        return locked, True
    return locked, False


async def _rebind_if_stale(
    db: AsyncSession,
    *,
    user_id: int,
    schedule: ReviewSchedule,
    latest_version_id: int | None,
    revision,
) -> tuple[ReviewSchedule | None, bool]:
    # ``schedule`` is always the row re-read under the question lock by
    # ``_reload_locked_review_schedules``; the unchanged-version branch must
    # return that locked entity instead of a pre-lock snapshot.
    if latest_version_id is None or int(schedule.question_version_id) == int(
        latest_version_id
    ):
        return schedule, False
    return await _lock_and_rebind_latest_revision(
        db,
        user_id=user_id,
        schedule=schedule,
        latest_version_id=int(latest_version_id),
        revision=revision,
    )


async def _reload_locked_review_schedules(
    db: AsyncSession, *, user_id: int, schedule_ids: list[int]
) -> dict[int, ReviewSchedule]:
    """Lock every candidate row and force-refresh snapshots in one statement."""
    ids = sorted({int(schedule_id) for schedule_id in schedule_ids})
    if not ids:
        return {}
    rows = await db.scalars(
        select(ReviewSchedule)
        .where(ReviewSchedule.user_id == user_id, ReviewSchedule.id.in_(ids))
        .order_by(ReviewSchedule.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return {int(row.id): row for row in rows.all()}


def _issuable_review_schedule(schedule: ReviewSchedule, today_end: datetime) -> bool:
    """Only rows still owned by today's open workflow may reach a client."""
    if not schedule.is_active or schedule.mastered:
        return False
    if schedule.next_review_at is None:
        return False
    # Rows can arrive naive (SQLite/test fixtures) or aware (PostgreSQL).
    # ``normalize_to_naive_utc`` keeps the comparison total and mirrors the
    # storage contract used by every other review window.
    return normalize_to_naive_utc(schedule.next_review_at) <= normalize_to_naive_utc(
        today_end
    )


async def _locked_issuable_review_schedules(
    db: AsyncSession, *, user_id: int, schedules: list[ReviewSchedule]
) -> tuple[list[ReviewSchedule], set[int], set[int]]:
    """Batch-refresh candidates under lock and report rows another request closed.

    Today's list is read before the locks are taken, so a concurrent
    remove-from-book, mastery, grading or deferral can close a candidate while
    this request waits. Re-reading every candidate in one statement keeps the
    canonical presentation order without an N+1 query, and dropping closed rows
    here stops the API from issuing a task the submit path must reject.

    ``completed`` rows left today's open workflow because they were graded or
    mastered, so they still belong to the denominator; ``removed`` rows were
    deleted, deactivated or deferred out of today and leave both counters.
    """
    locked = await _reload_locked_review_schedules(
        db, user_id=user_id, schedule_ids=[schedule.id for schedule in schedules]
    )
    _, today_end = shanghai_today_boundaries()
    issuable: list[ReviewSchedule] = []
    completed: set[int] = set()
    removed: set[int] = set()
    for schedule in schedules:
        row = locked.get(int(schedule.id))
        if row is not None and _issuable_review_schedule(row, today_end):
            issuable.append(row)
        elif row is not None and (
            row.mastered or _reviewed_on_shanghai_today(row.last_reviewed_at)
        ):
            # Grading moves ``next_review_at`` beyond today, so a graded row is
            # indistinguishable from a deferred one by the window alone. The
            # event timestamp proves it was completed today and must keep
            # counting toward the denominator's completed side.
            completed.add(int(schedule.id))
        else:
            removed.add(int(schedule.id))
    return issuable, completed, removed


async def _prepare_review_candidates(
    db: AsyncSession, *, user_id: int, schedules: list[ReviewSchedule]
) -> tuple[list[tuple[ReviewSchedule, object]], set[int], set[int]]:
    """Lock, refresh and rebind one candidate window; report closed schedule ids."""
    if not schedules:
        return [], set(), set()
    await _lock_questions(db, user_id, (schedule.question_id for schedule in schedules))
    current, completed, removed = await _locked_issuable_review_schedules(
        db, user_id=user_id, schedules=schedules
    )
    prepared = await _rebind_prepared_revisions(
        db, user_id=user_id, schedules=current
    )
    return prepared, completed, removed


async def _prepare_latest_review_revisions(
    db: AsyncSession,
    *,
    user_id: int,
    schedules: list[ReviewSchedule],
) -> list[tuple[ReviewSchedule, object]]:
    """Lock canonically, refresh stale snapshots, then keep presentation order."""
    prepared, _completed, _removed = await _prepare_review_candidates(
        db, user_id=user_id, schedules=schedules
    )
    return prepared


async def _issue_review_batch(
    db: AsyncSession,
    *,
    user_id: int,
    pending: list[ReviewSchedule],
    batch_size: int,
) -> tuple[list[tuple[ReviewSchedule, object]], set[int], set[int]]:
    """Issue up to ``batch_size`` still-valid tasks, backfilling closed gaps.

    Candidates closed by a concurrent request are replaced from the remaining
    ordered queue so one stale row cannot shorten the batch. The loops are
    bounded by ``pending``; each window locks its own questions under the
    per-user review mutex, which keeps the global lock order.
    """
    prepared: list[tuple[ReviewSchedule, object]] = []
    completed: set[int] = set()
    removed: set[int] = set()
    cursor = 0
    while cursor < len(pending) and len(prepared) < batch_size:
        window = pending[cursor : cursor + batch_size]
        cursor += len(window)
        chunk, completed_ids, removed_ids = await _prepare_review_candidates(
            db, user_id=user_id, schedules=window
        )
        completed |= completed_ids
        removed |= removed_ids
        prepared.extend(chunk[: batch_size - len(prepared)])
    return prepared, completed, removed


async def _rebind_prepared_revisions(
    db: AsyncSession, *, user_id: int, schedules: list[ReviewSchedule]
) -> list[tuple[ReviewSchedule, object]]:
    """Bind each locked schedule to the newest approved revision payload."""
    if not schedules:
        return []

    latest_ids = await load_latest_question_revision_ids(
        db, [int(schedule.question_id) for schedule in schedules]
    )
    latest_views = await load_revision_views(db, latest_ids.values())
    prepared: list[tuple[ReviewSchedule, object]] = []
    changed = False

    for schedule in schedules:
        question_id = int(schedule.question_id)
        latest_version_id = latest_ids.get(question_id)
        revision = _latest_revision_view(latest_views, latest_version_id, schedule)
        if revision is None or int(revision.question_id) != question_id:
            _log_missing_review_revision(user_id, schedule, question_id)
            continue

        schedule, rebind_changed = await _rebind_if_stale(
            db,
            user_id=user_id,
            schedule=schedule,
            latest_version_id=latest_version_id,
            revision=revision,
        )
        if schedule is None:
            continue
        changed = rebind_changed or changed

        prepared.append((schedule, revision))

    if changed:
        # Issuance must persist the exact version/occurrence tuple returned to the
        # client; otherwise a later grading request would see the old schedule.
        await db.commit()
    return prepared


def _apply_manual_mastery_to_wrong_question(wq: WrongQuestion, mastered: bool) -> bool:
    # `changed` is the semantic mastery transition, not metadata repair. A stale
    # client must not gain an Undo right merely because this request touched a row
    # that was already mastered by another page/device.
    changed = False
    if bool(wq.mastered) != bool(mastered):
        wq.mastered = bool(mastered)
        changed = True
    if not mastered and wq.mastered_at is not None:
        # Repair legacy/inconsistent rows even when the boolean state was already
        # unmastered; this metadata cleanup is intentionally not a user-visible
        # state transition.
        wq.mastered_at = None
    return changed


def _toggle_schedule_mastery(
    schedule: ReviewSchedule, mastered: bool, now: datetime
) -> bool:
    if bool(schedule.mastered) == bool(mastered):
        return False
    schedule.mastered = bool(mastered)
    # The schedule owns its mastery event. Today's completion accounting reads
    # this timestamp, so a legitimate schedule without a wrong-book row still
    # counts the completion instead of shrinking the denominator silently.
    schedule.mastered_at = now if mastered else None
    # Any manual eligibility transition invalidates review tasks already issued
    # to clients for the previous schedule occurrence.
    schedule.occurrence_seq = int(schedule.occurrence_seq or 0) + 1
    return True


async def _restore_review_schedule(
    db: AsyncSession,
    *,
    user_id: int,
    question_id: int,
    wq: WrongQuestion,
    now: datetime,
) -> ReviewSchedule:
    views = await load_revision_views(db, [int(wq.question_version_id)])
    revision = views.get(int(wq.question_version_id))
    if revision is None:
        raise ValueError("错题版本不存在，无法恢复复习计划")
    schedule = ReviewSchedule(
        user_id=user_id,
        question_id=question_id,
        question_version_id=int(wq.question_version_id),
        subject_id=revision.subject_id,
        interval=1,
        ease_factor=2.5,
        repetitions=0,
        algorithm_version=normalize_review_policy(settings.REVIEW_SCHEDULE_POLICY),
        next_review_at=now,
        mastered=False,
        is_active=True,
        occurrence_seq=0,
    )
    db.add(schedule)
    return schedule


async def _apply_manual_mastery_to_schedule(
    db: AsyncSession,
    *,
    user_id: int,
    question_id: int,
    wq: WrongQuestion | None,
    schedule: ReviewSchedule | None,
    mastered: bool,
    now: datetime,
) -> tuple[bool, ReviewSchedule | None]:
    if schedule is not None:
        return _toggle_schedule_mastery(schedule, mastered, now), schedule
    if not mastered and wq is not None and wq.is_active and wq.question_version_id:
        restored = await _restore_review_schedule(
            db, user_id=user_id, question_id=question_id, wq=wq, now=now
        )
        return True, restored
    return False, schedule


def _mastery_target_is_active(wq, schedule) -> bool:
    """Mastery actions are no-ops for rows removed from the active workflow."""
    if wq is not None and not wq.is_active:
        return False
    if schedule is not None and not schedule.is_active:
        return False
    return True


def _mastery_transition_allowed(wq, schedule, mastered: bool) -> bool:
    """Refuse mastery/unmastery on rows another surface already closed."""
    if not _mastery_target_is_active(wq, schedule):
        return False
    # A review schedule is a legitimate task even when its wrong-book row is
    # gone (historical data). The schedule stamps its own mastery event, so the
    # completion is countable and the task can never stall in today's window.
    return schedule is not None or wq is not None


async def set_mastered_state(
    db: AsyncSession,
    *,
    user_id: int,
    question_id: int,
    mastered: bool,
) -> bool:
    """Set manual mastery on the canonical wrong-book/schedule state."""
    await lock_question_review_state(db, user_id=user_id, question_id=question_id)
    now = utcnow()
    wq = await db.scalar(
        select(WrongQuestion)
        .where(
            WrongQuestion.user_id == user_id, WrongQuestion.question_id == question_id
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    schedule = await db.scalar(
        select(ReviewSchedule)
        .where(
            ReviewSchedule.user_id == user_id, ReviewSchedule.question_id == question_id
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not _mastery_transition_allowed(wq, schedule, mastered):
        # A stale mastery request racing "remove from wrong book", or an orphan
        # schedule, must be a no-op: no state, event timestamp or occurrence
        # write. The sanctioned recovery/delete paths own those rows instead.
        return False
    changed = _apply_manual_mastery_to_wrong_question(wq, mastered) if wq is not None else False
    schedule_changed, schedule = await _apply_manual_mastery_to_schedule(
        db,
        user_id=user_id,
        question_id=question_id,
        wq=wq,
        schedule=schedule,
        mastered=mastered,
        now=now,
    )
    changed = schedule_changed or changed
    # mastered_at is an event timestamp; only stamp a real mastery transition.
    if mastered and changed and wq is not None and wq.mastered_at is None:
        wq.mastered_at = now
    await db.flush()
    return changed


def _today_review_conditions(
    user_id: int, allowed_subject_ids: set[int], today_end: datetime
) -> list:
    return [
        ReviewSchedule.user_id == user_id,
        ReviewSchedule.is_active,
        ReviewSchedule.next_review_at <= today_end,
        ~ReviewSchedule.mastered,
        _review_408_scope_condition(allowed_subject_ids),
    ]


def _valid_revision_schedule_filters(conditions: list) -> tuple:
    return (
        *conditions,
        QuestionVersion.question_id == ReviewSchedule.question_id,
    )


async def _count_today_review_schedules(db: AsyncSession, conditions: list) -> int:
    return int(
        (
            await db.scalar(
                select(func.count(ReviewSchedule.id))
                .select_from(ReviewSchedule)
                .join(
                    QuestionVersion,
                    QuestionVersion.id == ReviewSchedule.question_version_id,
                )
                .where(and_(*_valid_revision_schedule_filters(conditions)))
            )
        )
        or 0
    )


async def _load_today_review_schedules(
    db: AsyncSession, conditions: list, limit: int
) -> list[ReviewSchedule]:
    stmt = (
        select(ReviewSchedule)
        .join(QuestionVersion, QuestionVersion.id == ReviewSchedule.question_version_id)
        .where(and_(*_valid_revision_schedule_filters(conditions)))
    )
    result = await db.scalars(
        stmt.order_by(
            ReviewSchedule.next_review_at.asc(), ReviewSchedule.id.asc()
        ).limit(limit)
    )
    return list(result.all())


async def get_today_review(
    db: AsyncSession,
    user_id: int,
    subject_id: int | None = None,
    limit: int = 20,
) -> dict:
    _, today_end = shanghai_today_boundaries()
    allowed_subject_ids = await _active_408_subject_ids(db)
    conditions = _today_review_conditions(user_id, allowed_subject_ids, today_end)
    if subject_id:
        if subject_id not in allowed_subject_ids:
            return {"total_today": 0, "questions": []}
        conditions.append(ReviewSchedule.subject_id == subject_id)

    total = await _count_today_review_schedules(db, conditions)
    schedules = await _load_today_review_schedules(db, conditions, limit)
    prepared, completed, removed = await _prepare_review_candidates(
        db, user_id=user_id, schedules=schedules
    )
    kp_names = await load_revision_kp_names(
        db, [schedule.question_version_id for schedule, _revision in prepared]
    )
    questions = [
        _review_question_payload(
            schedule, revision, kp_names.get(int(schedule.question_version_id), [])
        )
        for schedule, revision in prepared
    ]
    # Rows completed or removed while this request waited are no longer part of
    # today's open window; the pre-lock total must follow them.
    return {
        "total_today": max(0, total - len(completed) - len(removed)),
        "questions": questions,
    }


async def _get_review_record_by_request(
    db: AsyncSession,
    *,
    user_id: int,
    request_id: str,
) -> ReviewRecord | None:
    return await db.scalar(
        select(ReviewRecord).where(
            ReviewRecord.user_id == user_id,
            ReviewRecord.request_id == request_id,
        )
    )


async def _get_review_replay_wrong_question_id(
    db: AsyncSession, *, user_id: int, existing: ReviewRecord
) -> int | None:
    if existing.is_correct is not False:
        return None
    wrong_question_id = await db.scalar(
        select(WrongQuestion.id).where(
            WrongQuestion.user_id == user_id,
            WrongQuestion.question_id == existing.question_id,
            WrongQuestion.is_active.is_(True),
        )
    )
    return int(wrong_question_id) if wrong_question_id is not None else None


def _validate_review_replay(
    existing: ReviewRecord,
    *,
    schedule_id: int,
    question_id: int,
    question_version_id: int,
    occurrence_seq: int,
    rating: int,
    user_answer: str | None,
) -> None:
    if (
        int(existing.question_id) != int(question_id)
        or int(existing.question_version_id) != int(question_version_id)
        or int(existing.schedule_id or 0) != int(schedule_id)
        or int(existing.occurrence_seq) != int(occurrence_seq)
        or int(existing.rating) != int(rating)
        or (existing.user_answer or "") != (user_answer or "")
    ):
        raise ValueError("复习 request_id 已用于不同提交")


def _review_replay_payload(
    existing: ReviewRecord,
    *,
    schedule_id: int,
    question_id: int,
    question_version_id: int,
    request_id: str,
    wrong_question_id: int | None,
) -> dict:
    algorithm_version = normalize_review_policy(
        getattr(existing, "algorithm_version", SM2_V1)
    )
    return {
        "schedule_id": existing.schedule_id or schedule_id,
        "question_id": question_id,
        "question_version_id": question_version_id,
        "wrong_question_id": wrong_question_id,
        "occurrence_seq": int(existing.occurrence_seq),
        "request_id": request_id,
        "rating": existing.rating,
        "algorithm_version": algorithm_version,
        "review_stage": review_stage_from_mastery(
            algorithm_version,
            getattr(existing, "mastery_percent", None),
        ),
        "analysis": None,
        "interval_after": existing.interval_after or 0,
        "ease_factor_after": existing.ease_factor_after or 2.5,
        "next_review_at": existing.next_review_at,
        "is_correct": bool(existing.is_correct),
        "mastery_percent": int(existing.mastery_percent or 20),
        "mastered": bool(existing.mastered),
        "already_submitted": True,
    }


async def _resolve_review_replay(
    db: AsyncSession, user_id: int, request: dict
) -> dict | None:
    """Return the idempotent replay payload, or ``None`` for a fresh submission."""
    existing = await _get_review_record_by_request(
        db,
        user_id=user_id,
        request_id=request["request_id"],
    )
    if existing is None:
        return None
    _validate_review_replay(
        existing,
        schedule_id=request["schedule_id"],
        question_id=request["question_id"],
        question_version_id=request["question_version_id"],
        occurrence_seq=request["occurrence_seq"],
        rating=request["rating"],
        user_answer=request["user_answer"],
    )
    wrong_question_id = await _get_review_replay_wrong_question_id(
        db, user_id=user_id, existing=existing
    )
    return _review_replay_payload(
        existing,
        schedule_id=request["schedule_id"],
        question_id=request["question_id"],
        question_version_id=request["question_version_id"],
        request_id=request["request_id"],
        wrong_question_id=wrong_question_id,
    )


def _retention_actual_gap_days(schedule: ReviewSchedule) -> int:
    last_reviewed_at = schedule.last_reviewed_at
    if last_reviewed_at is None:
        return max(1, int(schedule.interval or 1))
    if last_reviewed_at.tzinfo is None:
        last_reviewed_at = last_reviewed_at.replace(tzinfo=timezone.utc)
    last_review_date = last_reviewed_at.astimezone(_SHANGHAI_TZ).date()
    return max(1, (shanghai_today() - last_review_date).days)


def _reviewed_on_shanghai_today(value) -> bool:
    if not isinstance(value, datetime):
        return False
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(_SHANGHAI_TZ).date() == shanghai_today()


async def _load_locked_review_schedule(
    db: AsyncSession, user_id: int, request: dict
) -> ReviewSchedule:
    schedule = await db.scalar(
        select(ReviewSchedule)
        .where(
            ReviewSchedule.id == request["schedule_id"],
            ReviewSchedule.user_id == user_id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if schedule is None:
        raise ValueError(f"复习记录不存在: {request['schedule_id']}")
    if int(schedule.question_id) != int(request["question_id"]):
        raise ValueError("题目与复习记录不匹配")
    if not schedule.is_active:
        raise ValueError("该复习任务已从复习队列移除，请刷新任务")
    if schedule.mastered:
        raise ValueError("该题已标记掌握，本次复习任务已失效")
    if int(schedule.question_version_id) != int(request["question_version_id"]):
        raise ValueError("复习题版本已更新，请刷新后重试")
    if int(schedule.occurrence_seq) != int(request["occurrence_seq"]):
        raise ValueError("本次复习任务已经提交或已失效，请刷新任务")
    visible_revision_id = await db.scalar(
        select(QuestionVersion.id)
        .join(Question, Question.id == QuestionVersion.question_id)
        .where(
            QuestionVersion.id == schedule.question_version_id,
            QuestionVersion.question_id == schedule.question_id,
            QuestionVersion.is_active.is_(True),
            Question.is_active.is_(True),
            Question.review_status == "approved",
        )
    )
    if visible_revision_id is None:
        raise ValueError("该复习任务已下线，请刷新任务")
    if _reviewed_on_shanghai_today(schedule.last_reviewed_at):
        raise ValueError("该题今日已复习，请刷新任务")
    return schedule


def _apply_sm2_update(
    schedule: ReviewSchedule, rating: int, *, review_deadline: date | None = None
) -> tuple:
    algorithm_version = _schedule_algorithm_version(schedule)
    if algorithm_version == RETENTION_V2:
        actual_gap_days = _retention_actual_gap_days(schedule)
        sm2_result = calc_retention_interval(
            is_correct=rating >= 3,
            repetitions=schedule.repetitions,
            interval=schedule.interval,
            actual_gap_days=actual_gap_days,
            efactor=schedule.ease_factor,
            review_date=shanghai_today(),
        )
    else:
        sm2_result = calc_sm2(
            quality=rating,
            efactor=schedule.ease_factor,
            interval=schedule.interval,
            repetitions=schedule.repetitions,
            review_date=shanghai_today(),
        )
    today = shanghai_today()
    capped_interval, capped_date = clamped_next_review_date(
        interval=int(sm2_result["interval"]),
        today=today,
        target_date=review_deadline,
        spread_key=int(
            getattr(schedule, "id", 0) or getattr(schedule, "question_id", 0) or 0
        ),
    )
    if capped_interval != int(sm2_result["interval"]):
        sm2_result = {
            **sm2_result,
            "interval": capped_interval,
            "next_review_date": capped_date,
        }
    interval_before = schedule.interval
    ef_before = schedule.ease_factor
    now = utcnow()

    schedule.ease_factor = sm2_result["efactor"]
    schedule.interval = sm2_result["interval"]
    schedule.repetitions = sm2_result["repetitions"]
    schedule.next_review_at = shanghai_date_utc_range(sm2_result["next_review_date"])[0]
    schedule.last_reviewed_at = now
    return sm2_result, interval_before, ef_before, now


async def _maybe_update_user_question_state(
    db: AsyncSession,
    user_id: int,
    question_id: int,
    question_version_id: int,
    is_correct: bool,
    now: datetime,
) -> None:
    latest_version_id = await db.scalar(
        select(QuestionVersion.id)
        .where(QuestionVersion.question_id == int(question_id))
        .order_by(QuestionVersion.version.desc(), QuestionVersion.id.desc())
        .limit(1)
    )
    if latest_version_id is None or int(latest_version_id) != int(question_version_id):
        return

    from app.services import question_review_service

    await question_review_service.update_user_question_state_after_answer(
        db, user_id, question_id, is_correct, answered_at=now
    )


def _build_review_record(
    request: dict,
    *,
    user_id: int,
    is_correct: bool,
    schedule: ReviewSchedule,
    interval_before: int,
    ef_before: float,
    mastery_percent: int,
    sm2_result: dict,
    now: datetime,
) -> ReviewRecord:
    return ReviewRecord(
        user_id=user_id,
        question_id=request["question_id"],
        question_version_id=request["question_version_id"],
        request_id=request["request_id"],
        occurrence_seq=int(request["occurrence_seq"]),
        user_answer=request["user_answer"],
        is_correct=is_correct,
        next_review_at=schedule.next_review_at,
        mastery_percent=mastery_percent,
        mastered=bool(schedule.mastered),
        schedule_id=request["schedule_id"],
        rating=request["rating"],
        algorithm_version=_schedule_algorithm_version(schedule),
        interval_before=interval_before,
        interval_after=sm2_result["interval"],
        ease_factor_before=ef_before,
        ease_factor_after=sm2_result["efactor"],
        reviewed_at=now,
    )


def _review_submit_payload(
    request: dict,
    schedule: ReviewSchedule,
    sm2_result: dict,
    is_correct: bool,
    mastery_percent: int,
    synced_wq: WrongQuestion | None,
) -> dict:
    algorithm_version = _schedule_algorithm_version(schedule)
    return {
        "schedule_id": schedule.id,
        "question_id": request["question_id"],
        "question_version_id": request["question_version_id"],
        "occurrence_seq": int(request["occurrence_seq"]),
        "request_id": request["request_id"],
        "rating": request["rating"],
        "algorithm_version": algorithm_version,
        "review_stage": review_stage_label(algorithm_version, schedule.repetitions),
        "interval_after": sm2_result["interval"],
        "ease_factor_after": sm2_result["efactor"],
        "next_review_at": schedule.next_review_at,
        "is_correct": is_correct,
        "mastery_percent": mastery_percent,
        "mastered": bool(schedule.mastered),
        "already_submitted": False,
        # Internal fields used by grade_batch_review after the transaction commits.
        # They are intentionally not copied into the public batch response.
        "wrong_question_id": int(synced_wq.id)
        if synced_wq is not None and not is_correct
        else None,
        "wrong_review_count": int(synced_wq.review_count or 0)
        if synced_wq is not None and not is_correct
        else None,
        "wrong_answer": synced_wq.wrong_answer
        if synced_wq is not None and not is_correct
        else None,
    }


async def _apply_review_grade(
    db: AsyncSession, user_id: int, schedule: ReviewSchedule, request: dict
) -> dict:
    """Apply SM-2 to a locked schedule and persist the immutable review record."""
    review_deadline = await _active_review_deadline(db, user_id)
    sm2_result, interval_before, ef_before, now = _apply_sm2_update(
        schedule, request["rating"], review_deadline=review_deadline
    )
    is_correct = request["rating"] >= 3
    algorithm_version = _schedule_algorithm_version(schedule)
    schedule.mastered = bool(
        is_correct and review_auto_mastered(schedule.repetitions, algorithm_version)
    )
    # The schedule owns the mastery event. Grading can master a task even when
    # no wrong-book row exists, and today's completion must still see it.
    schedule.mastered_at = now if schedule.mastered else None
    mastery_percent = review_mastery_percent(schedule.repetitions)

    await _maybe_update_user_question_state(
        db,
        user_id,
        request["question_id"],
        request["question_version_id"],
        is_correct,
        now,
    )
    synced_wq = await _sync_schedule_to_wq(
        db,
        schedule,
        latest_wrong_answer=request["latest_wrong_answer"] if not is_correct else None,
    )
    db.add(
        _build_review_record(
            request,
            user_id=user_id,
            is_correct=is_correct,
            schedule=schedule,
            interval_before=interval_before,
            ef_before=ef_before,
            mastery_percent=mastery_percent,
            sm2_result=sm2_result,
            now=now,
        )
    )
    schedule.occurrence_seq = int(schedule.occurrence_seq) + 1
    return _review_submit_payload(
        request, schedule, sm2_result, is_correct, mastery_percent, synced_wq
    )


async def submit_review(
    db: AsyncSession,
    user_id: int,
    schedule_id: int,
    question_id: int,
    question_version_id: int,
    occurrence_seq: int,
    rating: int,
    *,
    request_id: str,
    auto_commit: bool = True,
    user_answer: str | None = None,
    latest_wrong_answer: str | None = None,
) -> dict:
    if rating < 0 or rating > 5:
        raise ValueError(f"评分必须在 0-5 之间，收到: {rating}")

    await lock_review_request(db, user_id=user_id, request_id=request_id)
    await lock_question_review_state(db, user_id=user_id, question_id=question_id)

    request = {
        "schedule_id": schedule_id,
        "question_id": question_id,
        "question_version_id": question_version_id,
        "occurrence_seq": occurrence_seq,
        "rating": rating,
        "request_id": request_id,
        "user_answer": user_answer,
        "latest_wrong_answer": latest_wrong_answer,
    }
    # Exact network replay is resolved before mutable schedule state.
    replay = await _resolve_review_replay(db, user_id, request)
    if replay is not None:
        return replay

    schedule = await _load_locked_review_schedule(db, user_id, request)
    payload = await _apply_review_grade(db, user_id, schedule, request)
    if auto_commit:
        await db.commit()
        await db.refresh(schedule)
    return payload


# 单组复习计时上限（与刷题会话一致），异常大的值按上限截断。
REVIEW_SESSION_MAX_DURATION_SEC = 6 * 60 * 60
# 客户端校准时钟与服务端的允许误差；超出的 finished_at 按服务端当前时间截断。
_REVIEW_SESSION_CLOCK_TOLERANCE_SEC = 5


def _parse_review_session_datetime(value) -> datetime | None:
    text_val = str(value or "").strip()
    if not text_val:
        return None
    try:
        parsed = datetime.fromisoformat(text_val.replace("Z", "+00:00"))
    except ValueError:
        return None
    return normalize_to_naive_utc(parsed)


def _normalize_review_session(session_meta: dict | None) -> dict | None:
    """Return a sanitized timing window, or ``None`` when nothing should be recorded.

    Review timing only feeds learning-time statistics, so malformed metadata is
    dropped/clamped instead of rejecting the graded batch.
    """
    if not session_meta:
        return None
    request_id = str(session_meta.get("request_id") or "").strip()
    if not request_id:
        return None
    try:
        duration_sec = int(session_meta.get("duration_sec"))
    except (TypeError, ValueError):
        return None
    duration_sec = min(duration_sec, REVIEW_SESSION_MAX_DURATION_SEC)
    if duration_sec <= 0:
        return None

    now = utcnow()
    finished_at = _parse_review_session_datetime(session_meta.get("finished_at"))
    if finished_at is None or finished_at > now + timedelta(
        seconds=_REVIEW_SESSION_CLOCK_TOLERANCE_SEC
    ):
        finished_at = now
    started_at = _parse_review_session_datetime(session_meta.get("started_at"))
    earliest = finished_at - timedelta(seconds=REVIEW_SESSION_MAX_DURATION_SEC)
    if started_at is None or started_at > finished_at or started_at < earliest:
        started_at = finished_at - timedelta(seconds=duration_sec)
    wall_sec = int((finished_at - started_at).total_seconds())
    if duration_sec > wall_sec:
        # 前台时长不可能超过墙钟窗口：扩展起点而非丢弃时长（时钟校准漂移）。
        started_at = finished_at - timedelta(seconds=duration_sec)
    return {
        "request_id": request_id,
        "started_at": started_at,
        "finished_at": finished_at,
        "duration_sec": duration_sec,
    }


async def _record_review_session(
    db: AsyncSession,
    user_id: int,
    session_meta: dict | None,
    results: list[dict],
) -> None:
    """Persist timing in the same transaction as grading; never lose valid time."""
    window = _normalize_review_session(session_meta)
    if window is None:
        return
    succeeded = [item for item in results if item.get("success")]
    if not succeeded:
        return
    from app.services.review_session_persistence import persist_review_session

    await _lock_review_user(db, user_id)
    await persist_review_session(db, user_id, window, succeeded)


def _batch_review_missing_payload(
    item: dict, version_id: int, occurrence_seq: int, request_id: str
) -> dict:
    return {
        "schedule_id": item["schedule_id"],
        "question_id": item["question_id"],
        "question_version_id": version_id,
        "occurrence_seq": occurrence_seq,
        "request_id": request_id,
        "success": False,
        "error": "复习题版本不存在",
        "error_code": "REVIEW_VERSION_MISSING",
        "retryable": False,
        "refresh_required": True,
        "is_correct": False,
        "correct_answer": "",
        "rating": 0,
        "algorithm_version": item.get("_algorithm_version", "unknown"),
        "analysis": None,
        "review_stage": "",
        "interval_after": 0,
        "ease_factor_after": 0.0,
        "next_review_at": None,
        "mastery_percent": 20,
        "mastered": False,
    }


def _batch_review_question_answer(revision, item: dict) -> tuple[str, bool, int]:
    answer = str(item.get("user_answer") or "")
    slot_ids = extract_multi_blank_slot_ids(
        getattr(revision, "content", None),
        getattr(revision, "options", None),
    )
    is_correct = is_answer_correct(
        answer,
        revision.answer or "",
        revision.question_type or "",
        slot_ids=slot_ids,
    )
    return answer, is_correct, (4 if is_correct else 1)


def _batch_review_success_payload(
    item: dict,
    revision,
    version_id: int,
    occurrence_seq: int,
    request_id: str,
    result: dict,
) -> dict:
    return {
        "schedule_id": result["schedule_id"],
        "question_id": item["question_id"],
        "question_version_id": version_id,
        "wrong_question_id": (
            result.get("wrong_question_id") if not bool(result["is_correct"]) else None
        ),
        "occurrence_seq": occurrence_seq,
        "request_id": request_id,
        "success": True,
        "error": None,
        "error_code": None,
        "retryable": False,
        "refresh_required": False,
        "is_correct": bool(result["is_correct"]),
        "correct_answer": revision.answer or "",
        "rating": result["rating"],
        "algorithm_version": result.get("algorithm_version", SM2_V1),
        "review_stage": result.get("review_stage", ""),
        "analysis": getattr(revision, "analysis", None),
        "interval_after": result["interval_after"],
        "ease_factor_after": result["ease_factor_after"],
        "next_review_at": result["next_review_at"],
        "mastery_percent": result["mastery_percent"],
        "mastered": result["mastered"],
    }


def _batch_review_error_payload(
    item: dict,
    revision,
    version_id: int,
    occurrence_seq: int,
    request_id: str,
    rating: int,
    error_text: str,
) -> dict:
    error_code, retryable, refresh_required = _review_item_error_meta(error_text)
    return {
        "schedule_id": item["schedule_id"],
        "question_id": item["question_id"],
        "question_version_id": version_id,
        "occurrence_seq": occurrence_seq,
        "request_id": request_id,
        "success": False,
        "error": error_text,
        "error_code": error_code,
        "retryable": retryable,
        "refresh_required": refresh_required,
        "is_correct": False,
        # A failed ownership/state/version check must not turn a caller-supplied
        # revision tuple into an answer oracle.
        "correct_answer": "",
        "rating": rating,
        "algorithm_version": item.get("_algorithm_version", "unknown"),
        "analysis": None,
        "review_stage": "",
        "interval_after": 0,
        "ease_factor_after": 0.0,
        "next_review_at": None,
        "mastery_percent": 20,
        "mastered": False,
    }


def _batch_review_prewarm_candidate(result: dict) -> tuple[int, int, str] | None:
    if result["is_correct"] or not result.get("wrong_question_id"):
        return None
    return (
        int(result["wrong_question_id"]),
        int(result.get("wrong_review_count") or 0),
        str(result.get("wrong_answer") or ""),
    )


def _preflight_error_payload(item: dict, message: str) -> dict:
    return _batch_review_error_payload(
        item,
        None,
        int(item["question_version_id"]),
        int(item["occurrence_seq"]),
        str(item["request_id"]),
        0,
        message,
    )


def _review_replay_identity_matches(existing: ReviewRecord, item: dict) -> bool:
    return (
        int(existing.schedule_id or 0) == int(item["schedule_id"])
        and int(existing.question_id) == int(item["question_id"])
        and int(existing.question_version_id) == int(item["question_version_id"])
        and int(existing.occurrence_seq) == int(item["occurrence_seq"])
        and (existing.user_answer or "") == (item.get("user_answer") or "")
    )


async def _preflight_review_item(
    db: AsyncSession,
    user_id: int,
    item: dict,
    expected: tuple[int, int] | None,
) -> tuple[bool, dict | None]:
    question_id = int(item["question_id"])
    version_id = int(item["question_version_id"])
    if expected == (question_id, version_id):
        return True, None
    if expected is None or expected[0] != question_id:
        failure = _batch_review_missing_payload(
            item, version_id, int(item["occurrence_seq"]), str(item["request_id"])
        )
        failure["error"] = "复习记录不存在或题目版本不匹配"
        failure["error_code"] = "REVIEW_TASK_NOT_AUTHORIZED"
        return False, failure

    # The question revision moved on, but an exact committed request must still
    # replay idempotently without loading caller-selected answer content first.
    existing = await _get_review_record_by_request(
        db, user_id=user_id, request_id=str(item["request_id"])
    )
    if existing is not None:
        if _review_replay_identity_matches(existing, item):
            return True, None
        return False, _preflight_error_payload(item, "复习 request_id 已用于不同提交")
    return False, _preflight_error_payload(item, "复习题版本已更新，请刷新后重试")


async def _authorized_review_schedules(
    db: AsyncSession,
    user_id: int,
    reviews: list[dict],
) -> tuple[list[dict], dict[int, dict]]:
    """Preflight ownership without loading caller-selected answer revisions."""
    schedule_ids = {int(item["schedule_id"]) for item in reviews}
    owned_rows = await db.execute(
        select(
            ReviewSchedule.id,
            ReviewSchedule.question_id,
            ReviewSchedule.question_version_id,
            ReviewSchedule.algorithm_version,
        ).where(
            ReviewSchedule.user_id == user_id,
            ReviewSchedule.id.in_(schedule_ids),
        )
    )
    owned = {
        int(schedule_id): (int(question_id), int(version_id), str(algorithm_version))
        for schedule_id, question_id, version_id, algorithm_version in owned_rows.all()
    }
    authorized_items: list[dict] = []
    failures: dict[int, dict] = {}
    for index, item in enumerate(reviews):
        expected = owned.get(int(item["schedule_id"]))
        item["_algorithm_version"] = expected[2] if expected else "unknown"
        allowed, failure = await _preflight_review_item(
            db, user_id, item, expected[:2] if expected else None
        )
        if allowed:
            authorized_items.append(item)
        elif failure is not None:
            failures[index] = failure
    return authorized_items, failures


def _reject_duplicate_review_items(
    reviews: list[dict], failures: dict[int, dict]
) -> list[tuple[int, dict]]:
    requests: set[str] = set()
    occurrences: set[tuple[int, int]] = set()
    accepted = []
    for index, item in enumerate(reviews):
        if index in failures:
            continue
        request_id = str(item["request_id"])
        occurrence = (int(item["schedule_id"]), int(item["occurrence_seq"]))
        if request_id in requests or occurrence in occurrences:
            failure = _preflight_error_payload(
                item, "批次中存在重复复习任务或 request_id"
            )
            failure.update(error_code="REVIEW_BATCH_DUPLICATE", refresh_required=False)
            failures[index] = failure
            continue
        requests.add(request_id)
        occurrences.add(occurrence)
        accepted.append((index, item))
    return accepted


async def _grade_batch_review_item(
    db: AsyncSession,
    user_id: int,
    original_index: int,
    item: dict,
    revision,
) -> tuple[int, dict, tuple[int, int, str] | None]:
    version_id = int(item["question_version_id"])
    request_id = str(item["request_id"])
    occurrence_seq = int(item["occurrence_seq"])
    answer, _is_correct, rating = _batch_review_question_answer(revision, item)
    try:
        result = await submit_review(
            db,
            user_id=user_id,
            schedule_id=int(item["schedule_id"]),
            question_id=int(item["question_id"]),
            question_version_id=version_id,
            occurrence_seq=occurrence_seq,
            rating=rating,
            request_id=request_id,
            auto_commit=False,
            user_answer=answer,
            latest_wrong_answer=answer.strip() if not _is_correct else None,
        )
    except ValueError as exc:
        payload = _batch_review_error_payload(
            item, revision, version_id, occurrence_seq, request_id, rating, str(exc)
        )
        return original_index, payload, None
    payload = _batch_review_success_payload(
        item,
        revision,
        version_id,
        occurrence_seq,
        request_id,
        result,
    )
    return original_index, payload, _batch_review_prewarm_candidate(result)


async def _prewarm_review_wrong_answers(
    prewarm_candidates: list[tuple[int, int, str]], user_id: int
) -> None:
    if not prewarm_candidates:
        return
    # Wrong review attempts invalidate the previous AI explanation. Warm the new
    # answer-specific analysis only after the review transaction is durable; AI
    # availability must never decide whether the review submission succeeds.
    try:
        from app.ai.prewarm_revision import build_prewarm_revision
        from app.services.ai_prewarm_worker import enqueue_prewarm

        for wq_id, review_count, wrong_answer in prewarm_candidates:
            revision = build_prewarm_revision(
                review_count=review_count,
                wrong_answer=wrong_answer,
            )
            await enqueue_prewarm(wq_id, user_id, revision=revision)
    except Exception:
        logger.warning(
            "AI prewarm enqueue failed after review batch uid=%s",
            user_id,
            exc_info=True,
        )


async def _lock_questions(db: AsyncSession, user_id: int, question_ids) -> None:
    """Acquire every batch question lock in one global canonical order."""
    for question_id in sorted({int(question_id) for question_id in question_ids}):
        await lock_question_review_state(db, user_id=user_id, question_id=question_id)


async def _grade_batch_review_loop(
    db: AsyncSession,
    user_id: int,
    ordered: list[tuple[int, dict]],
    views: dict,
) -> tuple[list[tuple[int, dict]], list[tuple[int, int, str]]]:
    results_by_index: list[tuple[int, dict]] = []
    prewarm_candidates: list[tuple[int, int, str]] = []
    for original_index, item in ordered:
        version_id = int(item["question_version_id"])
        revision = views.get(version_id)
        request_id = str(item["request_id"])
        occurrence_seq = int(item["occurrence_seq"])
        if revision is None or int(revision.question_id) != int(item["question_id"]):
            results_by_index.append(
                (
                    original_index,
                    _batch_review_missing_payload(
                        item, version_id, occurrence_seq, request_id
                    ),
                )
            )
            continue

        index, payload, prewarm = await _grade_batch_review_item(
            db, user_id, original_index, item, revision
        )
        results_by_index.append((index, payload))
        if prewarm is not None:
            prewarm_candidates.append(prewarm)
    return results_by_index, prewarm_candidates


async def grade_batch_review(
    db: AsyncSession,
    user_id: int,
    reviews: list[dict],
    *,
    session_meta: dict | None = None,
) -> dict:
    """Grade and persist one review batch against immutable revisions.

    Each item has its own request_id.  Replaying the same item is exact-idempotent;
    reusing that id for another answer/version is rejected.  ``session_meta`` (the
    client's foreground timing for this group) commits atomically with grades.
    """
    if not reviews:
        raise ValueError("复习列表不能为空")

    reviews = [dict(item) for item in reviews]
    await _lock_review_user(db, user_id)
    authorized_items, preflight_results = await _authorized_review_schedules(
        db, user_id, reviews
    )
    accepted = _reject_duplicate_review_items(reviews, preflight_results)
    await _lock_questions(db, user_id, [item["question_id"] for _, item in accepted])
    version_ids = [int(item["question_version_id"]) for item in authorized_items]
    views = await load_revision_views(db, version_ids)

    results_by_index, prewarm_candidates = await _grade_batch_review_loop(
        db,
        user_id,
        sorted(accepted, key=lambda pair: (int(pair[1]["question_id"]), pair[0])),
        views,
    )
    results_by_index.extend(preflight_results.items())
    results = [
        payload for _, payload in sorted(results_by_index, key=lambda pair: pair[0])
    ]
    await _record_review_session(db, user_id, session_meta, results)
    await db.commit()
    await _prewarm_review_wrong_answers(prewarm_candidates, user_id)
    # Counts describe successful submissions only.
    return {
        "results": results,
        "total": len(results),
        "correct_count": sum(
            1 for item in results if item["success"] and item["is_correct"]
        ),
        "wrong_count": sum(
            1 for item in results if item["success"] and not item["is_correct"]
        ),
    }


async def _count_active_review_schedules(db: AsyncSession, user_id: int):
    q = select(func.count(ReviewSchedule.id)).where(
        ReviewSchedule.user_id == user_id, ReviewSchedule.is_active
    )
    return (await db.execute(q)).scalar()


async def _count_reviews_between(
    db: AsyncSession, user_id: int, start: datetime, end: datetime
):
    q = select(func.count(ReviewRecord.id)).where(
        ReviewRecord.user_id == user_id,
        ReviewRecord.reviewed_at >= start,
        ReviewRecord.reviewed_at <= end,
    )
    return (await db.execute(q)).scalar()


async def _count_remaining_today(db: AsyncSession, user_id: int, today_end: datetime):
    q = select(func.count(func.distinct(ReviewSchedule.question_id))).where(
        ReviewSchedule.user_id == user_id,
        ReviewSchedule.is_active,
        ReviewSchedule.next_review_at <= today_end,
        ~ReviewSchedule.mastered,
    )
    return (await db.execute(q)).scalar()


async def _count_overdue_reviews(db: AsyncSession, user_id: int, today_start: datetime):
    q = select(func.count(func.distinct(ReviewSchedule.question_id))).where(
        ReviewSchedule.user_id == user_id,
        ReviewSchedule.is_active,
        ReviewSchedule.next_review_at < today_start,
        ~ReviewSchedule.mastered,
    )
    return (await db.execute(q)).scalar()


async def _review_accuracy_since(
    db: AsyncSession, user_id: int, since: datetime
) -> float:
    # Accuracy last N days (rating >= 3 = correct)
    accuracy_q = await db.execute(
        select(
            func.count(ReviewRecord.id),
            func.sum(case((ReviewRecord.rating >= 3, 1), else_=0)),
        ).where(
            ReviewRecord.user_id == user_id,
            ReviewRecord.reviewed_at >= since,
        )
    )
    acc_row = accuracy_q.one()
    total_reviews = acc_row[0] or 0
    correct_reviews = acc_row[1] or 0
    return round(correct_reviews / total_reviews, 4) if total_reviews > 0 else 0.0


async def _review_schedule_subject_rows(
    db: AsyncSession, user_id: int, today_end: datetime
) -> list:
    result = await db.execute(
        select(
            ReviewSchedule.subject_id,
            func.count(func.distinct(ReviewSchedule.question_id)).label("scheduled"),
            func.count(
                func.distinct(
                    case(
                        (
                            and_(
                                ReviewSchedule.next_review_at <= today_end,
                                ~ReviewSchedule.mastered,
                            ),
                            ReviewSchedule.question_id,
                        ),
                        else_=None,
                    )
                )
            ).label("remaining"),
        )
        .where(ReviewSchedule.user_id == user_id, ReviewSchedule.is_active)
        .group_by(ReviewSchedule.subject_id)
    )
    return result.all()


async def _reviewed_by_subject_today(
    db: AsyncSession, user_id: int, today_start: datetime, today_end: datetime
) -> dict:
    # Reviewed history is grouped by the immutable revision subject. A schedule may
    # already have been rebound to a newer revision after the historical review.
    subject_reviewed_result = await db.execute(
        select(
            QuestionVersion.subject_id,
            func.count(ReviewRecord.id).label("reviewed"),
        )
        .join(QuestionVersion, QuestionVersion.id == ReviewRecord.question_version_id)
        .where(
            ReviewRecord.user_id == user_id,
            ReviewRecord.reviewed_at >= today_start,
            ReviewRecord.reviewed_at <= today_end,
        )
        .group_by(QuestionVersion.subject_id)
    )
    return {
        (r[0] if r[0] is not None else 0): r[1] for r in subject_reviewed_result.all()
    }


async def _subject_code_names(db: AsyncSession, subject_ids: list) -> dict:
    if not subject_ids:
        return {}
    subs = (
        (await db.execute(select(Subject).where(Subject.id.in_(subject_ids))))
        .scalars()
        .all()
    )
    return {s.id: (s.code, s.name) for s in subs}


def _review_stats_by_subject(
    subject_rows: list, reviewed_by_subject: dict, code_name: dict
) -> list[dict]:
    by_subject = []
    for row in subject_rows:
        sid = row[0] or 0
        sched = row[1] or 0
        rem = row[2] or 0
        rev = reviewed_by_subject.get(sid, 0)
        by_subject.append(
            {
                "subject_id": sid,
                "subject_code": code_name.get(sid, ("", ""))[0],
                "subject_name": code_name.get(sid, ("", ""))[1],
                "scheduled": sched,
                "reviewed": rev,
                "remaining": rem,
            }
        )
    return by_subject


async def get_review_stats(
    db: AsyncSession,
    user_id: int,
    days: int = 7,
) -> dict:
    today = shanghai_today()
    today_start, today_end = shanghai_today_boundaries()
    since = shanghai_date_utc_range(today - timedelta(days=days - 1))[0]

    total_scheduled = await _count_active_review_schedules(db, user_id)
    total_reviewed_today = await _count_reviews_between(
        db, user_id, today_start, today_end
    )
    remaining_today = await _count_remaining_today(db, user_id, today_end)
    overdue = await _count_overdue_reviews(db, user_id, today_start)
    accuracy = await _review_accuracy_since(db, user_id, since)
    subject_rows = await _review_schedule_subject_rows(db, user_id, today_end)
    reviewed_by_subject = await _reviewed_by_subject_today(
        db, user_id, today_start, today_end
    )

    subject_ids = [row[0] for row in subject_rows if row[0] is not None]
    code_name = await _subject_code_names(db, subject_ids)
    by_subject = _review_stats_by_subject(subject_rows, reviewed_by_subject, code_name)

    return {
        "total_scheduled": total_scheduled,
        "total_reviewed_today": total_reviewed_today,
        "remaining_today": remaining_today,
        "overdue": overdue,
        "accuracy_last_7d": accuracy,
        "by_subject": by_subject,
    }


async def get_review_history(
    db: AsyncSession,
    user_id: int,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    count_q = select(func.count(ReviewRecord.id)).where(ReviewRecord.user_id == user_id)
    total = (await db.execute(count_q)).scalar()

    result = await db.execute(
        select(ReviewRecord)
        .where(ReviewRecord.user_id == user_id)
        .order_by(ReviewRecord.reviewed_at.desc(), ReviewRecord.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    records = list(result.scalars().all())

    items = [
        {
            "question_id": r.question_id,
            "question_version_id": r.question_version_id,
            "rating": r.rating,
            "algorithm_version": _schedule_algorithm_version(r),
            "interval_after": r.interval_after or 0,
            "is_correct": r.is_correct,
            "user_answer": r.user_answer,
            "reviewed_at": r.reviewed_at,
        }
        for r in records
    ]

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
    }


async def _load_wrong_question_revision(
    db: AsyncSession, question_id: int, question_version_id: int
):
    views = await load_revision_views(db, [int(question_version_id)])
    revision = views.get(int(question_version_id))
    if revision is None or int(revision.question_id) != int(question_id):
        raise ValueError("错题版本不存在或与题目不匹配")
    return revision


def _first_wrong_review_at() -> datetime:
    first_review_date = shanghai_today() + timedelta(days=1)
    return shanghai_date_utc_range(first_review_date)[0]


def _new_wrong_review_schedule(
    user_id: int,
    question_id: int,
    question_version_id: int,
    revision,
    first_review_at: datetime,
) -> ReviewSchedule:
    return ReviewSchedule(
        user_id=user_id,
        question_id=question_id,
        question_version_id=question_version_id,
        subject_id=revision.subject_id,
        interval=1,
        ease_factor=2.5,
        repetitions=0,
        algorithm_version=normalize_review_policy(settings.REVIEW_SCHEDULE_POLICY),
        next_review_at=first_review_at,
        mastered=False,
        is_active=True,
        occurrence_seq=0,
    )


def _reset_wrong_review_schedule(
    schedule: ReviewSchedule,
    question_version_id: int,
    subject_id: int | None,
    first_review_at: datetime,
) -> None:
    schedule.question_version_id = int(question_version_id)
    schedule.subject_id = subject_id
    schedule.interval = 1
    schedule.ease_factor = 2.5
    schedule.repetitions = 0
    schedule.algorithm_version = normalize_review_policy(
        settings.REVIEW_SCHEDULE_POLICY
    )
    schedule.next_review_at = first_review_at
    schedule.last_reviewed_at = None
    schedule.mastered = False
    schedule.mastered_at = None
    schedule.is_active = True
    # A fresh wrong answer creates a new review occurrence and invalidates
    # any in-flight task issued for the previous schedule state.
    schedule.occurrence_seq = int(schedule.occurrence_seq or 0) + 1


async def auto_schedule_wrong_question(
    db: AsyncSession,
    user_id: int,
    question_id: int,
    question_version_id: int,
    *,
    commit: bool = True,
) -> ReviewSchedule:
    """Create/reset the canonical schedule for the exact wrong revision."""
    await lock_question_review_state(db, user_id=user_id, question_id=question_id)
    revision = await _load_wrong_question_revision(db, question_id, question_version_id)
    first_review_at = _first_wrong_review_at()
    schedule = await db.scalar(
        select(ReviewSchedule)
        .where(
            ReviewSchedule.user_id == user_id, ReviewSchedule.question_id == question_id
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if schedule is None:
        schedule = _new_wrong_review_schedule(
            user_id, question_id, question_version_id, revision, first_review_at
        )
        db.add(schedule)
    else:
        _reset_wrong_review_schedule(
            schedule, question_version_id, revision.subject_id, first_review_at
        )

    await _sync_schedule_to_wq(db, schedule)
    if commit:
        await db.commit()
        await db.refresh(schedule)
    else:
        await db.flush()
    return schedule


async def mark_mastered(
    db: AsyncSession, user_id: int, schedule_id: int
) -> tuple[ReviewSchedule | None, bool]:
    """标记复习题目为已掌握，从复习池移除，并返回本次是否实际改动。"""
    await lock_review_user(db, user_id)
    result = await db.execute(
        select(ReviewSchedule)
        .where(
            ReviewSchedule.id == schedule_id,
            ReviewSchedule.user_id == user_id,
        )
        .execution_options(populate_existing=True)
    )
    schedule = result.scalar_one_or_none()
    if not schedule:
        return None, False
    if not schedule.is_active:
        # A stale review page may race "remove from wrong book" on another
        # surface. Mastering an inactive schedule must be a no-op; otherwise the
        # stale client can create an undo for state it no longer owns.
        return schedule, False
    changed = await set_mastered_state(
        db,
        user_id=user_id,
        question_id=schedule.question_id,
        mastered=True,
    )
    await db.commit()
    await db.refresh(schedule)
    return schedule, bool(changed)


async def unmark_mastered(
    db: AsyncSession, user_id: int, schedule_id: int
) -> tuple[ReviewSchedule | None, bool]:
    """取消已掌握标记，恢复到复习池，并返回本次是否实际改动。"""
    await lock_review_user(db, user_id)
    result = await db.execute(
        select(ReviewSchedule)
        .where(
            ReviewSchedule.id == schedule_id,
            ReviewSchedule.user_id == user_id,
        )
        .execution_options(populate_existing=True)
    )
    schedule = result.scalar_one_or_none()
    if not schedule:
        return None, False
    if not schedule.is_active:
        # Do not resurrect an occurrence that was explicitly removed from the
        # review pool by another page/device. `add_to_review` is the only
        # operation allowed to reactivate that workflow.
        return schedule, False
    changed = await set_mastered_state(
        db,
        user_id=user_id,
        question_id=schedule.question_id,
        mastered=False,
    )
    await db.commit()
    await db.refresh(schedule)
    return schedule, bool(changed)


# ── Today review task flow ──


def _today_due_review_statement(
    user_id: int, today_end: datetime, allowed_subject_ids: set[int]
):
    return (
        select(ReviewSchedule)
        .join(
            QuestionVersion,
            QuestionVersion.id == ReviewSchedule.question_version_id,
        )
        .where(
            ReviewSchedule.user_id == user_id,
            ReviewSchedule.is_active,
            ~ReviewSchedule.mastered,
            ReviewSchedule.next_review_at <= today_end,
            # Legacy/corrupt schedule rows must never surface another question's
            # immutable revision. Excluding them here also prevents one broken
            # schedule from keeping the "today remaining" counter non-zero.
            QuestionVersion.question_id == ReviewSchedule.question_id,
            _review_408_scope_condition(allowed_subject_ids),
        )
    )


async def _today_due_review_schedules(
    db: AsyncSession, user_id: int, today_end: datetime, allowed_subject_ids: set[int]
) -> list[ReviewSchedule]:
    stmt = _today_due_review_statement(user_id, today_end, allowed_subject_ids)
    return list((await db.scalars(stmt)).all())


async def _today_reviewed_rows(
    db: AsyncSession, user_id: int, today_start: datetime, today_end: datetime
) -> list:
    rows = await db.execute(
        select(ReviewRecord.schedule_id, ReviewRecord.question_id).where(
            ReviewRecord.user_id == user_id,
            ReviewRecord.reviewed_at >= today_start,
            ReviewRecord.reviewed_at <= today_end,
        )
    )
    return list(rows.all())


async def _today_reviewed_schedules(
    db: AsyncSession,
    user_id: int,
    reviewed_schedule_ids: set[int],
    allowed_subject_ids: set[int],
) -> list[ReviewSchedule]:
    stmt = (
        select(ReviewSchedule)
        .join(
            QuestionVersion,
            QuestionVersion.id == ReviewSchedule.question_version_id,
        )
        .where(
            ReviewSchedule.user_id == user_id,
            ReviewSchedule.id.in_(reviewed_schedule_ids),
            QuestionVersion.question_id == ReviewSchedule.question_id,
            _review_408_scope_condition(allowed_subject_ids),
        )
    )
    return list((await db.scalars(stmt)).all())


async def _today_mastered_schedules(
    db: AsyncSession,
    user_id: int,
    today_start: datetime,
    today_end: datetime,
    allowed_subject_ids: set[int],
) -> list[ReviewSchedule]:
    """Mastered schedules whose mastery event happened today.

    Such a row leaves today's open queue but must stay in the task count,
    otherwise mastering would shrink the denominator without progress. Rows
    mastered on another day, or legacy rows without a schedule-level event, were
    already resolved then and never enter today's task list, so they cannot keep
    today's window open forever.
    """
    stmt = (
        select(ReviewSchedule)
        .join(
            QuestionVersion,
            QuestionVersion.id == ReviewSchedule.question_version_id,
        )
        .where(
            ReviewSchedule.user_id == user_id,
            QuestionVersion.question_id == ReviewSchedule.question_id,
            _review_408_scope_condition(allowed_subject_ids),
            ReviewSchedule.is_active,
            ReviewSchedule.mastered,
            ReviewSchedule.next_review_at <= today_end,
            ReviewSchedule.mastered_at >= today_start,
            ReviewSchedule.mastered_at <= today_end,
        )
    )
    return list((await db.scalars(stmt)).all())


def _merge_today_task_schedules(
    due_schedules: list[ReviewSchedule],
    reviewed_schedules: list[ReviewSchedule],
    mastered_schedules: list[ReviewSchedule],
    today_end: datetime,
) -> list[ReviewSchedule]:
    schedule_by_id = {
        int(schedule.id): schedule
        for schedule in due_schedules + reviewed_schedules + mastered_schedules
    }
    return sorted(
        schedule_by_id.values(),
        key=lambda schedule: (schedule.next_review_at or today_end, int(schedule.id)),
    )


async def _today_mastered_question_ids(
    db: AsyncSession,
    user_id: int,
    task_question_ids: set[int],
    today_start: datetime,
    today_end: datetime,
) -> set[int]:
    """Count only mastery events that happened inside today's Shanghai window.

    The schedule owns the event timestamp, so a legitimate schedule whose
    wrong-book row no longer exists still counts its completion instead of
    shrinking the denominator without progress. Legacy rows can keep
    ``mastered=True`` with an old or missing timestamp; counting them would claim
    today's work was done without an action today and would disagree with
    ``_today_mastered_schedules``, which already scopes by the event timestamp.
    """
    if not task_question_ids:
        return set()
    mastered_rows = await db.execute(
        select(ReviewSchedule.question_id).where(
            ReviewSchedule.user_id == user_id,
            ReviewSchedule.question_id.in_(task_question_ids),
            ReviewSchedule.is_active,
            ReviewSchedule.mastered,
            ReviewSchedule.mastered_at.is_not(None),
            ReviewSchedule.mastered_at >= today_start,
            ReviewSchedule.mastered_at <= today_end,
        )
    )
    return {int(row[0]) for row in mastered_rows.all()}


async def _today_reviewed_context(
    db: AsyncSession,
    user_id: int,
    today_start: datetime,
    today_end: datetime,
    allowed_subject_ids: set[int],
) -> tuple[list[ReviewSchedule], set[int]]:
    reviewed_rows = await _today_reviewed_rows(db, user_id, today_start, today_end)
    reviewed_schedule_ids = {sid for sid, _ in reviewed_rows if sid is not None}
    reviewed_question_ids = {int(qid) for _, qid in reviewed_rows}

    reviewed_schedules: list[ReviewSchedule] = []
    if reviewed_schedule_ids:
        reviewed_schedules = await _today_reviewed_schedules(
            db, user_id, reviewed_schedule_ids, allowed_subject_ids
        )
    return reviewed_schedules, reviewed_question_ids


def _pending_today_schedules(
    task_schedules: list[ReviewSchedule], completed_question_ids: set[int]
) -> list[ReviewSchedule]:
    return [
        schedule
        for schedule in task_schedules
        if int(schedule.question_id) not in completed_question_ids
        and not schedule.mastered
    ]


async def _get_today_review_task_state(
    db: AsyncSession,
    user_id: int,
) -> dict:
    """Build one stable view of today's review work without duplicate repair."""
    today_start, today_end = shanghai_today_boundaries()
    allowed_subject_ids = await _active_408_subject_ids(db)

    due_schedules = await _today_due_review_schedules(
        db, user_id, today_end, allowed_subject_ids
    )
    reviewed_schedules, reviewed_question_ids = await _today_reviewed_context(
        db, user_id, today_start, today_end, allowed_subject_ids
    )
    # Manual mastery consumes today's visible task without creating a grade record.
    # ReviewSchedule.mastered_at is the explicit event timestamp owned by the
    # schedule itself; schedule.updated_at is intentionally not used because
    # unrelated state changes may touch it.
    mastered_schedules = await _today_mastered_schedules(
        db, user_id, today_start, today_end, allowed_subject_ids
    )

    task_schedules = _merge_today_task_schedules(
        due_schedules, reviewed_schedules, mastered_schedules, today_end
    )
    task_question_ids = {int(s.question_id) for s in task_schedules}
    mastered_question_ids = await _today_mastered_question_ids(
        db, user_id, task_question_ids, today_start, today_end
    )

    completed_question_ids = (
        reviewed_question_ids | mastered_question_ids
    ) & task_question_ids
    pending_schedules = _pending_today_schedules(task_schedules, completed_question_ids)
    plan = await _load_active_review_plan(db, user_id)
    weak_question_ids = await _weak_review_question_ids(db, user_id, task_schedules)

    return {
        "today_start": today_start,
        "today_end": today_end,
        "task_schedules": task_schedules,
        "pending_schedules": pending_schedules,
        "task_question_ids": task_question_ids,
        "completed_question_ids": completed_question_ids,
        "mastered_question_ids": mastered_question_ids,
        "plan": plan,
        "weak_question_ids": weak_question_ids,
    }


def _today_review_overdue_split(
    pending_schedules: list[ReviewSchedule], today_start: datetime
) -> tuple[int, int]:
    # 逾期/今日新增描述“当前仍未完成”的任务，完成后不会继续制造入口页压力。
    today_overdue_count = sum(
        1
        for s in pending_schedules
        if s.next_review_at is not None and s.next_review_at < today_start
    )
    today_new_due_count = max(0, len(pending_schedules) - today_overdue_count)
    return today_overdue_count, today_new_due_count


def _today_review_batch_metrics(
    today_due_count: int,
    today_remaining_count: int,
    today_completed_count: int,
    batch_size: int,
) -> dict:
    total_batch_count = (
        max(1, (today_due_count + batch_size - 1) // batch_size)
        if today_due_count > 0
        else 1
    )
    remaining_batch_count = (
        max(1, (today_remaining_count + batch_size - 1) // batch_size)
        if today_remaining_count > 0
        else 0
    )
    estimated_minutes = (
        min(120, max(1, (today_remaining_count + 1) // 2))
        if today_remaining_count > 0
        else 0
    )
    current_batch_no = 1
    if today_completed_count > 0:
        current_batch_no = (today_completed_count // batch_size) + 1
        current_batch_no = min(current_batch_no, total_batch_count)
    return {
        "estimated_minutes": estimated_minutes,
        "batch_size": batch_size,
        "current_batch_no": current_batch_no,
        "total_batch_count": total_batch_count,
        "remaining_batch_count": remaining_batch_count,
    }


def _today_review_budget(plan, remaining: int, completed: int = 0):
    return resolve_review_budget(
        remaining=remaining,
        completed_today=completed,
        daily_minutes=getattr(plan, "daily_minutes", None),
        target_date=getattr(plan, "target_date", None),
        today=shanghai_today(),
    )


def _today_review_budget_payload(budget) -> dict:
    return {
        "recommended_today_count": budget.recommended_today_count,
        "beyond_recommended_count": budget.beyond_recommended_count,
        "budget_source": budget.budget_source,
        "days_to_exam": budget.days_to_exam,
        "exam_phase": budget.exam_phase,
        "priority_note": budget.priority_note,
        "plan_target_date": budget.plan_target_date.isoformat()
        if budget.plan_target_date
        else None,
        "plan_expired": budget.plan_expired,
    }


async def get_today_review_overview(
    db: AsyncSession,
    user_id: int,
) -> dict:
    """获取今日复习任务概览（入口页数据）。"""
    state = await _get_today_review_task_state(db, user_id)
    task_schedules = state["task_schedules"]
    pending_schedules = state["pending_schedules"]
    plan = state.get("plan")

    today_due_count = len(task_schedules)
    today_remaining_count = len(pending_schedules)
    today_completed_count, _completion_rate, is_completed = _today_completion_metrics(
        today_due_count, today_remaining_count
    )
    today_overdue_count, today_new_due_count = _today_review_overdue_split(
        pending_schedules, state["today_start"]
    )
    batch_size = 10
    budget = _today_review_budget(plan, today_remaining_count, today_completed_count)
    metrics = _today_review_batch_metrics(
        today_due_count, today_remaining_count, today_completed_count, batch_size
    )

    return {
        "date": datetime.now(_SHANGHAI_TZ).strftime("%Y-%m-%d"),
        "today_due_count": today_due_count,
        "today_completed_count": today_completed_count,
        "today_remaining_count": today_remaining_count,
        "today_overdue_count": today_overdue_count,
        "today_new_due_count": today_new_due_count,
        "estimated_minutes": metrics["estimated_minutes"],
        **_today_review_budget_payload(budget),
        "batch_size": metrics["batch_size"],
        "current_batch_no": metrics["current_batch_no"],
        "total_batch_count": metrics["total_batch_count"],
        "remaining_batch_count": metrics["remaining_batch_count"],
        # These fields are named question_ids and must stay in one ID domain.
        # Returning schedule ids for only all/remaining made equality/diff logic
        # impossible for clients and was especially confusing after mastery undo.
        "all_question_ids": [int(s.question_id) for s in task_schedules],
        "completed_question_ids": sorted(state["completed_question_ids"]),
        "remaining_question_ids": [int(s.question_id) for s in pending_schedules],
        "has_due_review": today_due_count > 0,
        "is_completed": is_completed,
    }


async def get_next_today_review_batch(
    db: AsyncSession,
    user_id: int,
    batch_size: int = 10,
) -> dict:
    """Return the next review batch using immutable scheduled revisions."""
    state = await _get_today_review_task_state(db, user_id)
    due_count = len(state["task_schedules"])
    remaining_count = len(state["pending_schedules"])
    completed_count = max(0, due_count - remaining_count)
    weak_question_ids = state.get("weak_question_ids", set())
    budget = _today_review_budget(
        state.get("plan"), remaining_count, completed_count
    )
    pending = order_review_schedules(
        state["pending_schedules"],
        weak_question_ids=weak_question_ids,
        today_start=state["today_start"],
        rotation=len(state["completed_question_ids"]),
        interleave=remaining_count > budget.recommended_today_count,
    )
    prepared, completed, removed = await _issue_review_batch(
        db, user_id=user_id, pending=pending, batch_size=batch_size
    )
    # The list above predates the locks. Rows completed meanwhile (graded or
    # mastered) still count as today's completions, while deleted, deactivated
    # or deferred rows leave the denominator too. Neither may be issued again.
    remaining_count = max(0, remaining_count - len(completed) - len(removed))
    due_count = max(0, due_count - len(removed))
    completed_count = max(0, due_count - remaining_count)
    questions = await _issued_question_payloads(
        db,
        prepared,
        weak_question_ids=weak_question_ids,
        today_start=state["today_start"],
    )
    return _review_batch_payload(
        user_id=user_id,
        due_count=due_count,
        completed_count=completed_count,
        remaining_count=remaining_count,
        batch_size=batch_size,
        questions=questions,
    )


async def _issued_question_payloads(
    db: AsyncSession,
    prepared: list[tuple[ReviewSchedule, object]],
    *,
    weak_question_ids: set[int],
    today_start: datetime,
) -> list[dict]:
    """Render issued rows with revision knowledge points and priority reason."""
    kp_names = await load_revision_kp_names(
        db, [schedule.question_version_id for schedule, _revision in prepared]
    )
    return [
        _review_question_payload(
            schedule,
            revision,
            kp_names.get(int(schedule.question_version_id), []),
            review_priority_reason(
                schedule,
                weak_question_ids=weak_question_ids,
                today_start=today_start,
            ),
        )
        for schedule, revision in prepared
    ]


def _review_batch_payload(
    *,
    user_id: int,
    due_count: int,
    completed_count: int,
    remaining_count: int,
    batch_size: int,
    questions: list[dict],
) -> dict:
    """Assemble the batch envelope from the post-lock counters."""
    safe_batch_size = max(1, int(batch_size))
    total_batch_count = (
        max(1, (due_count + safe_batch_size - 1) // safe_batch_size) if due_count else 1
    )
    batch_no = min((completed_count // safe_batch_size) + 1, total_batch_count)
    date_str = datetime.now(_SHANGHAI_TZ).strftime("%Y%m%d")
    session_id = f"review_{date_str}_{user_id}"
    return {
        "session_id": session_id,
        "group_id": f"{session_id}_batch_{batch_no}",
        "batch_no": batch_no,
        "total_batch_count": total_batch_count,
        "batch_size": len(questions),
        "today_due_count": due_count,
        "today_completed_count": completed_count,
        "today_remaining_count": remaining_count,
        "questions": questions,
    }


async def _today_result_records(
    db: AsyncSession,
    user_id: int,
    today_start: datetime,
    today_end: datetime,
    task_question_ids: set[int],
) -> list[ReviewRecord]:
    # 只统计属于今日任务集合的复习记录，避免其他入口同日写入 ReviewRecord
    # 时污染“今日复习”的准确率与学科统计。
    if not task_question_ids:
        return []
    result = await db.execute(
        select(ReviewRecord)
        .where(
            ReviewRecord.user_id == user_id,
            ReviewRecord.reviewed_at >= today_start,
            ReviewRecord.reviewed_at <= today_end,
            ReviewRecord.question_id.in_(task_question_ids),
        )
        .order_by(ReviewRecord.reviewed_at.desc(), ReviewRecord.id.desc())
    )
    return list(result.scalars().all())


def _dedupe_records_by_question(records: list[ReviewRecord]) -> list[ReviewRecord]:
    # 若同题同日被重复提交，取最新一次。
    seen_q: set[int] = set()
    unique: list[ReviewRecord] = []
    for record in records:
        if record.question_id in seen_q:
            continue
        seen_q.add(record.question_id)
        unique.append(record)
    return unique


async def _today_result_subject_stats(
    db: AsyncSession, unique: list[ReviewRecord]
) -> list[dict]:
    # Subject stats are revision-bound, never derived from the mutable schedule.
    subject_map: dict[int, dict] = {}
    revision_views = await load_revision_views(
        db, [int(record.question_version_id) for record in unique]
    )
    for record in unique:
        revision = revision_views.get(int(record.question_version_id))
        subj_id = (
            int(revision.subject_id)
            if revision and revision.subject_id is not None
            else 0
        )
        subject = revision.subject_ref if revision else None
        entry = subject_map.setdefault(
            subj_id,
            {
                "subject_id": subj_id,
                "subject_code": subject.code if subject else "",
                "subject_name": subject.name if subject else "",
                "reviewed": 0,
                "correct": 0,
                "wrong": 0,
                "skipped": 0,
            },
        )
        entry["reviewed"] += 1
        if bool(record.is_correct):
            entry["correct"] += 1
        else:
            entry["wrong"] += 1
    return list(subject_map.values())


async def _tomorrow_due_count(
    db: AsyncSession, user_id: int, tomorrow_start: datetime
) -> int:
    tomorrow_end = tomorrow_start + timedelta(days=1) - timedelta(microseconds=1)
    tomorrow_q = await db.execute(
        select(func.count(func.distinct(ReviewSchedule.question_id))).where(
            ReviewSchedule.user_id == user_id,
            ReviewSchedule.is_active,
            ~ReviewSchedule.mastered,
            ReviewSchedule.next_review_at >= tomorrow_start,
            ReviewSchedule.next_review_at <= tomorrow_end,
        )
    )
    return tomorrow_q.scalar() or 0


def _today_result_metrics(unique: list[ReviewRecord]) -> dict:
    correct_count = sum(1 for record in unique if bool(record.is_correct))
    wrong_count = sum(1 for record in unique if not bool(record.is_correct))
    total_unique = len(unique)
    accuracy = round(correct_count / total_unique, 4) if total_unique > 0 else 0.0
    return {
        "correct_count": correct_count,
        "wrong_count": wrong_count,
        "skipped_count": 0,  # backend doesn't explicitly record "skip"
        "accuracy": accuracy,
    }


def _today_completion_metrics(
    today_due_count: int, today_remaining_count: int
) -> tuple[int, float, bool]:
    today_completed_count = max(0, today_due_count - today_remaining_count)
    completion_rate = (
        round(today_completed_count / today_due_count, 4)
        if today_due_count > 0
        else 0.0
    )
    is_completed = today_due_count > 0 and today_remaining_count == 0
    return today_completed_count, completion_rate, is_completed


async def get_today_review_result(
    db: AsyncSession,
    user_id: int,
) -> dict:
    """获取今日复习最终结果。"""
    state = await _get_today_review_task_state(db, user_id)
    today_start = state["today_start"]
    today_end = state["today_end"]
    task_question_ids = state["task_question_ids"]
    task_schedules = state["task_schedules"]
    pending_schedules = state["pending_schedules"]
    mastered_question_ids = state["mastered_question_ids"]
    tomorrow_start = today_end + timedelta(microseconds=1)

    records = await _today_result_records(
        db, user_id, today_start, today_end, task_question_ids
    )
    unique = _dedupe_records_by_question(records)
    metrics = _today_result_metrics(unique)
    mastered_count = len(mastered_question_ids)

    subject_stats = await _today_result_subject_stats(db, unique)
    tomorrow_due_count = await _tomorrow_due_count(db, user_id, tomorrow_start)

    today_due_count = len(task_schedules)
    today_remaining_count = len(pending_schedules)
    today_completed_count, completion_rate, is_completed = _today_completion_metrics(
        today_due_count, today_remaining_count
    )

    return {
        "date": datetime.now(_SHANGHAI_TZ).strftime("%Y-%m-%d"),
        "today_due_count": today_due_count,
        "today_completed_count": today_completed_count,
        "correct_count": metrics["correct_count"],
        "wrong_count": metrics["wrong_count"],
        "skipped_count": metrics["skipped_count"],
        "mastered_count": mastered_count,
        "accuracy": metrics["accuracy"],
        "completion_rate": completion_rate,
        "updated_schedule_count": today_completed_count,
        "tomorrow_due_count": tomorrow_due_count,
        "subject_stats": subject_stats,
        "is_completed": is_completed,
    }
