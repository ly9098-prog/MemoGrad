"""Conservative, atomic migration into the verified mini learning account.

The caller locks both Users in ID order. No deletes, overwrite or heuristic
identity matching: unsupported ownership or overlapping state aborts the merge.
"""

import secrets
from contextlib import asynccontextmanager

from fastapi import HTTPException
from sqlalchemy import (
    PrimaryKeyConstraint,
    UniqueConstraint,
    and_,
    func,
    select,
    update,
)

from app.core.cache import cache
from app.core.orm_base import Base
from app.models.user import User
from app.models.user_auth import UserDetachedWechatIdentity
from app.models.user_mini_binding_request import UserMiniBindingRequest
from app.services.notification_merge_service import (
    NOTIFICATION_OWNERSHIP_TABLES,
    merge_notification_ownership,
)

# Security/audit/consent history remains attributed to the original actor.
RETAIN = frozenset(
    {
        "refresh_tokens",
        "user_consent_acceptances",
        "user_mini_binding_requests",
        "user_detached_wechat_identities",
        "notification_email_deliveries",
    }
)
MOVE = frozenset(
    {
        "practice_records",
        "practice_sessions",
        "wrong_questions",
        "wrong_question_error_diagnoses",
        "user_question_state",
        "user_knowledge_states",
        "user_question_difficulty_state",
        "user_knowledge_adaptive_state",
        "user_adaptive_profile",
        "user_recommend_preference",
        "user_pomodoro_settings",
        "pomodoro_sessions",
        "study_plans",
        "review_records",
        "review_schedules",
        "review_sessions",
        "exam_attempts",
        "answer_behaviors",
        "recommendation_experiment_assignments",
        "recommendation_logs",
        "user_formula_favorites",
        "ai_chats",
        "ai_feedback_logs",
        "ai_generation_logs",
    }
)


def conflict(
    message="两端存在重叠的学习状态，暂不能安全统一，请保留原账号并联系支持",
    code="ACCOUNT_MERGE_CONFLICT",
):
    raise HTTPException(409, {"error_code": code, "message": message})


async def require_movable_source(db, source_id: int, target_id: int | None = None):
    """A learning owner must never become a transport for previously merged data.

    Durable successful requests cover existing releases without a data backfill.
    Registration origin also protects mini owners which have never merged.
    Callers hold the same user lock as identity removal and finalization.
    """
    if source_id == target_id:
        return
    source = await db.get(User, source_id)
    previous = await db.scalar(
        select(UserMiniBindingRequest.id)
        .where(
            UserMiniBindingRequest.user_id == source_id,
            UserMiniBindingRequest.state == "bound",
        )
        .limit(1)
    )
    detached = await db.scalar(
        select(UserDetachedWechatIdentity.id)
        .where(UserDetachedWechatIdentity.user_id == source_id)
        .limit(1)
    )
    if (
        source is None
        or source.registration_source == "miniprogram"
        or previous
        or detached
    ):
        conflict(
            "此账号已有小程序学习归属，不能将历史记录迁往其他微信账号。解绑不会拆分记录，请保留当前账号或联系支持",
            "ACCOUNT_REMERGE_FORBIDDEN",
        )


async def plan(db, source_id: int, target_id: int) -> dict[str, int]:
    """Read all registered ownership columns; fail closed for unreviewed domains."""
    if source_id == target_id:
        return {}
    await require_movable_source(db, source_id, target_id)
    tables = Base.metadata.tables
    counts = {}
    # A published outbox row is delivery history, not a worker completion
    # receipt. Check the durable projection state on both accounts separately.
    for owner_id in sorted({source_id, target_id}):
        for name, column, condition in (
            (
                "practice_records",
                "user_id",
                lambda t: t.c.projection_state == "pending",
            ),
            (
                "task_outbox",
                "owner_user_id",
                lambda t: t.c.status.notin_(
                    ("published", "completed", "failed", "cancelled")
                ),
            ),
        ):
            table = tables.get(name)
            if table is not None and await db.scalar(
                select(table.c[column])
                .where(table.c[column] == owner_id, condition(table))
                .limit(1)
            ):
                conflict("学习记录正在同步，请稍后再关联", "ACCOUNT_SYNC_PENDING")
    for table in tables.values():
        if table.name == "users":
            continue
        # actor/target audit columns are immutable attribution, not ownership.
        for column_name in ("user_id", "owner_user_id"):
            if column_name not in table.c:
                continue
            column = table.c[column_name]
            count = await db.scalar(
                select(func.count()).select_from(table).where(column == source_id)
            )
            if not count or table.name in RETAIN:
                continue
            if table.name in NOTIFICATION_OWNERSHIP_TABLES:
                counts[table.name] = int(count)
                continue
            if table.name == "task_outbox":
                # Finished answer-projection tasks retain their original actor.
                # Their durable records move below; do not move/replay delivery
                # history. Other task domains still need an explicit policy.
                if await db.scalar(
                    select(column)
                    .where(
                        column == source_id,
                        table.c.task_type != "answer_projection",
                    )
                    .limit(1)
                ):
                    conflict(
                        "Web 账号有暂不支持迁移的任务，请联系支持处理后再关联",
                        "ACCOUNT_DATA_UNSUPPORTED",
                    )
                continue
            if table.name == "user_auth_identities":
                if await db.scalar(
                    select(column)
                    .where(
                        column == source_id,
                        table.c.provider.notin_(("email", "github", "password")),
                    )
                    .limit(1)
                ):
                    conflict(
                        "Web 账号已有微信身份或其他登录身份，请先核对账号，不能替换原微信账号",
                        "ACCOUNT_WECHAT_CONFLICT",
                    )
            elif table.name not in MOVE:
                conflict(
                    "Web 账号有暂不支持迁移的数据或任务，请联系支持处理后再关联",
                    "ACCOUNT_DATA_UNSUPPORTED",
                )
            if table.name in {
                "practice_sessions",
                "review_sessions",
                "pomodoro_sessions",
                "exam_attempts",
            }:
                if await db.scalar(
                    select(column)
                    .where(
                        column == source_id,
                        table.c.status.notin_(
                            (
                                "completed",
                                "finished",
                                "cancelled",
                                "abandoned",
                                "submitted",
                                "expired",
                                "archived",
                            )
                        ),
                    )
                    .limit(1)
                ):
                    conflict(
                        "Web 有未结束的练习或计时，请先完成或结束后再关联",
                        "ACCOUNT_ACTIVITY_IN_PROGRESS",
                    )
            constraints = [
                tuple(c.name for c in constraint.columns)
                for constraint in table.constraints
                if isinstance(constraint, (UniqueConstraint, PrimaryKeyConstraint))
            ]
            constraints += [
                tuple(c.name for c in index.columns)
                for index in table.indexes
                if index.unique
            ]
            for columns in constraints:
                if column_name not in columns:
                    continue
                left, right = table.alias("source"), table.alias("target")
                keys = [key for key in columns if key != column_name]
                where = [
                    left.c[column_name] == source_id,
                    right.c[column_name] == target_id,
                ]
                # Ordinary UNIQUE allows NULLs: do not invent a collision.
                where += [left.c[key] == right.c[key] for key in keys]
                if await db.scalar(
                    select(left.c[column_name])
                    .select_from(left.join(right, and_(*where)))
                    .limit(1)
                ):
                    conflict(
                        "两端已有同类登录方式或重叠的学习状态，不能覆盖，请先核对账号",
                        "ACCOUNT_IDENTITY_CONFLICT"
                        if table.name == "user_auth_identities"
                        else "ACCOUNT_SETTINGS_CONFLICT"
                        if table.name
                        in {
                            "user_recommend_preference",
                            "user_adaptive_profile",
                            "user_pomodoro_settings",
                        }
                        else "ACCOUNT_LEARNING_STATE_CONFLICT",
                    )
            counts[table.name] = int(count)
    # Import ownership uses strings rather than a user FK.
    for name in ("import_pipelines", "import_batch_jobs"):
        table = tables.get(name)
        if table is not None and "created_by" in table.c:
            if await db.scalar(
                select(table.c.created_by)
                .where(table.c.created_by.in_((str(source_id), f"user:{source_id}")))
                .limit(1)
            ):
                conflict(
                    "Web 账号有导入任务，请联系支持处理后再关联",
                    "ACCOUNT_DATA_UNSUPPORTED",
                )
    return counts


async def apply(db, source, target, counts: dict[str, int]) -> None:
    await require_movable_source(db, source.id, target.id)
    for name in counts:
        if name in NOTIFICATION_OWNERSHIP_TABLES:
            continue
        table = Base.metadata.tables[name]
        await db.execute(
            update(table).where(table.c.user_id == source.id).values(user_id=target.id)
        )
    await merge_notification_ownership(db, source.id, target.id)
    source.lifecycle_status = "merged"
    # Explicit mapping is retained in the durable request. Source login methods
    # move with their identity IDs, retaining password credential foreign keys.
    await db.flush()


@asynccontextmanager
async def quiet_diagnosis(user_ids):
    """Share the diagnosis producer's lease; prevent pre-merge results publishing.

    Acquire while the User rows are locked. The diagnosis publisher takes that
    same User lock before publishing and checks its lease token atomically.
    """
    leases = []
    try:
        for user_id in sorted(user_ids):
            key = f"ai_diagnosis_job_lease:v1:{user_id}"
            token = "account-unify:" + secrets.token_hex(16)
            if not await cache.acquire_lock_strict(key, token, ttl=90):
                conflict(
                    "账号的 AI 诊断正在生成，请完成后再关联",
                    "ACCOUNT_DIAGNOSIS_IN_PROGRESS",
                )
            leases.append((key, token))
        yield
    finally:
        for key, token in reversed(leases):
            await cache.release_lock(key, token)
