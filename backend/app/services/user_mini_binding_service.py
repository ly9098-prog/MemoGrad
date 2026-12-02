"""Both owners must authenticate; code/receipts alone can never sign anyone in."""

import hashlib
import hmac
import secrets
from datetime import timedelta
from time import time

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.core.cache import cache
from app.core.config import settings
from app.core.security import read_user_nbf, set_user_nbf
from app.core.time_utils import utcnow
from app.models.refresh_token import RefreshToken
from app.models.user_auth import UserAuthIdentity
from app.models.user_mini_binding_request import (
    UserMiniBindingRequest as BindingRequest,
)
from app.services import (
    identity_service,
    user_service,
)
from app.services import mini_binding_shared as shared
from app.services import user_account_merge_service as merge
from app.services.mini_binding_identity_service import mini_identity
from app.services.user_web_session_service import validate_web_session

CONSENT_VERSION = "2026-11-29.2"
CONSENT = "学习记录合并至当前小程序账号，原 Web 账号停用。解绑仅移除微信登录，不拆分记录；合并后不支持把整份记录换绑到其他微信。请选择双端共用的昵称，完成后 Web 需重新登录。"


def available():
    return bool(
        settings.USER_MINI_BINDING_ENABLED
        and settings.USER_MINI_BINDING_CLIENT_READY
        and settings.WECHAT_APP_ID.strip()
        and settings.WECHAT_APP_SECRET.strip()
    )


def require_available():
    if not available():
        raise HTTPException(503, "用户端小程序关联暂未开放")


def digest(value):
    return hmac.new(
        settings.APP_SECRET.encode(), f"user-mini:{value}".encode(), hashlib.sha256
    ).hexdigest()


def code_digest(code):
    return shared.user_code_digest(code)


def receipt(row, side):
    return digest(f"result:{side}:{row.id}:{row.expires_at.isoformat()}")


def view(row):
    return {**shared.summary(row), "kind": "user", "consent": CONSENT}


async def find(db, locator):
    condition = (
        BindingRequest.id == locator
        if len(locator) == 32
        else BindingRequest.code_digest == code_digest(locator)
    )
    return await db.scalar(select(BindingRequest).where(condition))


async def validate_web(db, row):
    context = row.web_context
    source = await identity_service._lock_user(db, row.web_user_id)
    if not identity_service.user_is_usable(source):
        raise HTTPException(409, "Web 账号状态已变化，请重新发起")
    identity = await db.get(
        UserAuthIdentity, context["identity_id"], populate_existing=True
    )
    refresh = await db.scalar(
        select(RefreshToken)
        .where(RefreshToken.token_hash == context["refresh_hash"])
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if (
        not identity
        or identity.user_id != source.id
        or identity.verified_at is None
        or refresh is None
        or refresh.user_id != source.id
        or refresh.revoked_at is not None
        or refresh.expires_at <= utcnow()
        or context["access_exp"] <= time()
        or await read_user_nbf(source.id) != context["nbf"]
    ):
        raise HTTPException(409, "Web 安全验证已失效，请重新发起关联")
    return source


async def create(db, user, payload, request, step_up_token=None):
    require_available()
    user = await identity_service._lock_user(db, user.id)
    await merge.require_movable_source(db, user.id)
    if not identity_service.user_is_usable(user):
        raise HTTPException(409, "账号当前不可关联")
    # The active browser session and one-use slider already approved creation.
    # Record an existing Web identity so later changes still cancel the handoff.
    identities = await identity_service.list_user_identities(db, user.id)
    identity = next(
        (
            i
            for i in identities
            if i.verified_at is not None
            and i.provider in {"email", "github", "password", "wechat_web"}
        ),
        None,
    )
    if identity is None:
        raise HTTPException(409, "当前账号没有可关联的 Web 登录方式")
    refresh, marker = await validate_web_session(db, user, payload, request)
    await db.execute(
        update(BindingRequest)
        .where(
            BindingRequest.web_user_id == user.id,
            BindingRequest.state.in_(shared.ACTIVE),
        )
        .values(state="cancelled")
    )
    code = await shared.unique_code(db)
    now = utcnow()
    row = BindingRequest(
        id=secrets.token_hex(16),
        code_digest=code_digest(code),
        web_user_id=user.id,
        web_context={
            "identity_id": identity.id,
            "refresh_hash": refresh.token_hash,
            "nbf": marker,
            "access_exp": payload["exp"],
            "name": user.nickname or "Web 用户",
            "consent_version": CONSENT_VERSION,
        },
        state="pending",
        created_at=now,
        expires_at=now + timedelta(minutes=5),
    )
    db.add(row)
    await db.commit()
    return {**view(row), "code": code, "status_token": receipt(row, "web")}


async def preview(db, user, locator):
    require_available()
    await mini_identity(db, user)
    row = await find(db, locator)
    if not row or row.state != "pending" or row.expires_at <= utcnow():
        raise HTTPException(409, "关联码无效或已过期，请在 Web 重新生成")
    source = await validate_web(db, row)
    counts = await merge.plan(db, row.web_user_id, user.id)
    # Release locks with request dependency; never reserve a mini owner at preview.
    return {
        **view(row),
        "account": {"id": user.id, "nickname": user.nickname or "学习账号"},
        "web_user": {"name": source.nickname or "Web 用户"},
        "migration_records": sum(counts.values()),
    }


async def decide(
    db,
    user_id,
    locator,
    code,
    agree,
    payload,
    nickname_source=None,
    nickname_value=None,
):
    require_available()
    subject = await user_service.resolve_wechat_subject(code)
    candidate = await find(db, locator)
    if candidate is None:
        raise HTTPException(409, "关联码无效或已过期")
    # Global user lock order, before request locks, also matches erasure.
    owners = {}
    for owner_id in sorted({candidate.web_user_id, user_id}):
        owner = await identity_service._lock_user(db, owner_id)
        if not identity_service.user_is_usable(owner):
            raise HTTPException(409, "账号状态已变化，请重新发起")
        owners[owner_id] = owner
    row = await db.scalar(
        select(BindingRequest)
        .where(BindingRequest.id == candidate.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if row.state != "pending" or row.expires_at <= utcnow():
        raise HTTPException(409, "关联请求已取消、完成或过期")
    target = owners[user_id]
    identity = await mini_identity(db, target, subject=subject)
    marker = await read_user_nbf(user_id)
    if payload["exp"] <= time() or (marker and payload["iat"] < marker):
        raise HTTPException(401, "小程序会话已失效，请重新登录")
    source = await validate_web(db, row)
    if not agree:
        row.state = "cancelled"
        await db.commit()
        return view(row)
    if nickname_source not in {"web", "miniprogram"}:
        raise HTTPException(422, "请选择账号合并后使用的昵称")
    if nickname_source == "web" and not (source.nickname or "").strip():
        raise HTTPException(422, "Web 昵称为空，请选择小程序昵称或先在 Web 设置昵称")
    selected_nickname = (
        source.nickname if nickname_source == "web" else target.nickname or "学习账号"
    )
    if nickname_value != selected_nickname:
        merge.conflict(
            "昵称已变化，请重新核对账号并选择昵称", "ACCOUNT_NICKNAME_CHANGED"
        )
    counts = await merge.plan(db, source.id, target.id)
    async with merge.quiet_diagnosis(owners):
        try:
            if source.id != target.id:
                await merge.apply(db, source, target, counts)
            if nickname_source == "web":
                target.nickname = source.nickname
            row.user_id = target.id
            row.mini_context = {
                "account": {"id": target.id, "nickname": target.nickname or "学习账号"},
                "identity_id": identity.id,
                "migrated": counts,
                "consent_version": CONSENT_VERSION,
                "nickname_source": nickname_source,
            }
            # Strict revocation fails closed; a DB failure can invalidate sessions but
            # never partially transfer data or leave an old session usable.
            for owner_id in sorted(owners):
                await db.execute(
                    update(RefreshToken)
                    .where(
                        RefreshToken.user_id == owner_id,
                        RefreshToken.revoked_at.is_(None),
                    )
                    .values(revoked_at=utcnow())
                )
                await set_user_nbf(owner_id)
            if row.expires_at <= utcnow():
                raise HTTPException(409, "关联请求已过期，请重新发起")
            from app.services.stats_diagnosis_jobs import RESULT_KEY_PREFIX

            for owner_id in owners:
                await cache.delete_strict(f"ai_diagnosis_job:v1:{owner_id}")
                await cache.delete_strict(f"{RESULT_KEY_PREFIX}:{owner_id}")
            row.state, row.bound_at = "bound", utcnow()
            await db.commit()
        except IntegrityError as error:
            await db.rollback()
            raise HTTPException(
                409, "数据状态发生冲突，账号未统一，请重新核对后发起"
            ) from error
    # Invalidate after the database commit, so a fresh login cannot repopulate
    # the cache from the pre-merge transaction while the owner locks are held.
    for owner_id in owners:
        for pattern in (
            f"stats:*:{owner_id}*",
            f"practice:stats:{owner_id}:*",
            f"review:*:{owner_id}*",
        ):
            await cache.delete(pattern)
    return {**view(row), "status_token": receipt(row, "mini")}


async def read(db, request_id, token, side):
    row = await db.get(BindingRequest, request_id)
    if (
        row is None
        or not hmac.compare_digest(receipt(row, side), token)
        or utcnow() > row.expires_at + timedelta(seconds=60)
    ):
        raise HTTPException(404, "关联结果已失效，请重新登录查看账号")
    result = view(row)
    if result["state"] == "pending" and row.expires_at <= utcnow():
        result["state"] = "expired"
    return result
