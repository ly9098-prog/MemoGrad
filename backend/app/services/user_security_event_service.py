import logging
from datetime import datetime, timedelta

from fastapi import Request
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.cache import CacheUnavailableError, cache
from app.core.log_context import get_log_context
from app.core.secret_crypto import sanitise_dict
from app.core.time_utils import utcnow
from app.core.user_security_actions import USER_SECURITY_ACTIONS
from app.models.user_security_event import UserSecurityEvent

logger = logging.getLogger(__name__)

ACTOR_TYPES = {"user", "anonymous", "system"}
EVENT_STATUSES = {"success", "failed", "blocked"}
EVENT_SEVERITIES = {"critical", "important", "normal", "low"}
CLIENT_SOURCES = {"web", "miniprogram", "admin", "system", "unknown"}


def _request_metadata(
    request: Request | None,
) -> tuple[str | None, str | None, str | None]:
    if request is None:
        return None, None, None
    ip = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")
    if user_agent:
        user_agent = user_agent[:256]
    request_id = getattr(request.state, "request_id", None)
    if not request_id:
        context_request_id = get_log_context().get("request_id")
        request_id = context_request_id if isinstance(context_request_id, str) else None
    return ip, user_agent, request_id


def _validate_enum(value: str | None, allowed: set[str], field: str) -> None:
    if value is not None and value not in allowed:
        raise ValueError(f"Invalid {field}")


def _validate_action(action: str) -> None:
    if action not in USER_SECURITY_ACTIONS:
        raise ValueError("Invalid user security action")


async def record_user_security_event(
    db: AsyncSession,
    *,
    action: str,
    actor_type: str,
    status: str,
    severity: str = "normal",
    actor_user_id: int | None = None,
    actor_label: str | None = None,
    target_user_id: int | None = None,
    target_label: str | None = None,
    client_source: str | None = None,
    auth_provider: str | None = None,
    reason_code: str | None = None,
    detail: dict | None = None,
    request: Request | None = None,
    error_message: str | None = None,
    commit: bool = True,
) -> UserSecurityEvent:
    _validate_action(action)
    _validate_enum(actor_type, ACTOR_TYPES, "actor_type")
    _validate_enum(status, EVENT_STATUSES, "status")
    _validate_enum(severity, EVENT_SEVERITIES, "severity")
    _validate_enum(client_source, CLIENT_SOURCES, "client_source")
    ip, user_agent, request_id = _request_metadata(request)
    clean_detail = sanitise_dict(detail) if detail is not None else None
    now = utcnow()
    event = UserSecurityEvent(
        actor_type=actor_type,
        actor_user_id=actor_user_id,
        actor_label=(actor_label or None) and actor_label[:64],
        target_user_id=target_user_id,
        target_label=(target_label or None) and target_label[:64],
        action=action[:128],
        severity=severity,
        status=status,
        client_source=client_source,
        auth_provider=auth_provider[:32] if auth_provider else None,
        reason_code=reason_code[:64] if reason_code else None,
        request_id=request_id,
        ip=ip,
        user_agent=user_agent,
        detail=clean_detail if isinstance(clean_detail, dict) else None,
        occurred_at=now,
        created_at=now,
        error_message=error_message[:1000] if error_message else None,
    )
    db.add(event)
    if commit:
        await db.commit()
        await db.refresh(event)
    return event


async def record_user_security_event_safely(
    *,
    action: str,
    actor_type: str,
    status: str,
    severity: str = "normal",
    actor_user_id: int | None = None,
    actor_label: str | None = None,
    target_user_id: int | None = None,
    target_label: str | None = None,
    client_source: str | None = None,
    auth_provider: str | None = None,
    reason_code: str | None = None,
    detail: dict | None = None,
    request: Request | None = None,
    session_source: AsyncSession | None = None,
) -> None:
    """Persist a non-blocking failure event without masking the original error."""
    if session_source is None:
        from app.core.database import async_session
    else:
        if session_source.bind is None:
            logger.error(
                "user security event write skipped action=%s status=%s: no session bind",
                action,
                status,
            )
            return
        async_session = async_sessionmaker(
            session_source.bind,
            expire_on_commit=False,
        )

    try:
        async with async_session() as event_db:
            await record_user_security_event(
                event_db,
                action=action,
                actor_type=actor_type,
                status=status,
                severity=severity,
                actor_user_id=actor_user_id,
                actor_label=actor_label,
                target_user_id=target_user_id,
                target_label=target_label,
                client_source=client_source,
                auth_provider=auth_provider,
                reason_code=reason_code,
                detail=detail,
                request=request,
            )
    except Exception:
        logger.exception(
            "user security event write failed action=%s status=%s",
            action,
            status,
        )


async def record_user_security_event_once(
    *,
    throttle_key: str,
    ttl_sec: int,
    **event_kwargs,
) -> bool:
    """Persist at most one event for a throttle key during its active window."""
    try:
        acquired = await cache.acquire_lock_strict(
            f"user:security:event:{throttle_key}",
            "1",
            ttl=ttl_sec,
        )
    except CacheUnavailableError:
        logger.warning(
            "user security event throttle unavailable action=%s",
            event_kwargs.get("action"),
        )
        return False
    if not acquired:
        return False
    await record_user_security_event_safely(**event_kwargs)
    return True


def _normalize_range(
    created_from: datetime | None, created_to: datetime | None
) -> tuple[datetime, datetime]:
    now = utcnow()
    start = created_from or now - timedelta(days=183)
    end = created_to or now
    if start >= end:
        raise ValueError("开始时间不能晚于结束时间")
    if end - start > timedelta(days=365):
        raise ValueError("用户安全事件查询跨度不能超过 1 年")
    return start, end


async def list_user_security_events(
    db: AsyncSession,
    page: int,
    page_size: int,
    *,
    actor_user_id: int | None = None,
    target_user_id: int | None = None,
    action: str | None = None,
    severity: str | None = None,
    event_status: str | None = None,
    client_source: str | None = None,
    auth_provider: str | None = None,
    request_id: str | None = None,
    created_from: datetime | None = None,
    created_to: datetime | None = None,
    keyword: str | None = None,
) -> tuple[list[UserSecurityEvent], int]:
    start, end = _normalize_range(created_from, created_to)
    conditions = [
        UserSecurityEvent.created_at >= start,
        UserSecurityEvent.created_at < end,
    ]
    if actor_user_id is not None:
        conditions.append(UserSecurityEvent.actor_user_id == actor_user_id)
    if target_user_id is not None:
        conditions.append(UserSecurityEvent.target_user_id == target_user_id)
    if action:
        conditions.append(UserSecurityEvent.action == action)
    if severity:
        conditions.append(UserSecurityEvent.severity == severity)
    if event_status:
        conditions.append(UserSecurityEvent.status == event_status)
    if client_source:
        conditions.append(UserSecurityEvent.client_source == client_source)
    if auth_provider:
        conditions.append(UserSecurityEvent.auth_provider == auth_provider)
    if request_id:
        conditions.append(UserSecurityEvent.request_id == request_id)
    if keyword:
        pattern = f"%{keyword}%"
        conditions.append(
            or_(
                UserSecurityEvent.action.ilike(pattern, escape="\\"),
                UserSecurityEvent.actor_label.ilike(pattern, escape="\\"),
                UserSecurityEvent.target_label.ilike(pattern, escape="\\"),
                UserSecurityEvent.reason_code.ilike(pattern, escape="\\"),
                UserSecurityEvent.request_id.ilike(pattern, escape="\\"),
            )
        )

    query = select(UserSecurityEvent)
    count_query = select(func.count()).select_from(UserSecurityEvent)
    for condition in conditions:
        query = query.where(condition)
        count_query = count_query.where(condition)
    total = await db.scalar(count_query)
    result = await db.execute(
        query.order_by(UserSecurityEvent.created_at.desc(), UserSecurityEvent.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return list(result.scalars().all()), int(total or 0)


async def get_user_security_event(db: AsyncSession, event_id: int) -> UserSecurityEvent:
    event = await db.get(UserSecurityEvent, event_id)
    if event is None:
        raise ValueError("用户安全事件不存在")
    return event
