from datetime import datetime
from ipaddress import ip_address

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import AdminPrincipal, require_permissions
from app.core.database import get_db
from app.core.runtime_paths import API_ADMIN_V1_PREFIX
from app.core.sql_like import escape_like
from app.core.time_utils import normalize_to_naive_utc
from app.schemas.common import PaginatedResponse, paginated_response
from app.schemas.user_security_events import (
    UserSecurityEventDetail,
    UserSecurityEventListItem,
)
from app.services.admin_audit_service import write_admin_audit
from app.services.user_security_event_service import (
    get_user_security_event,
    list_user_security_events,
)

router = APIRouter(
    prefix=f"{API_ADMIN_V1_PREFIX}/user-security-events",
    tags=["admin-user-security-events"],
)


def _detail_summary(event) -> str | None:
    parts = [
        event.reason_code,
        event.auth_provider,
        event.client_source,
    ]
    summary = " · ".join(str(part) for part in parts if part)
    return summary or None


def _mask_ip(value: str | None) -> str | None:
    if not value:
        return None
    try:
        address = ip_address(value)
    except ValueError:
        return "***"
    if address.version == 4:
        parts = value.split(".")
        return ".".join([*parts[:2], "*", "*"])
    prefix = ":".join(address.exploded.split(":")[:4])
    return f"{prefix}:*"


@router.get("", response_model=PaginatedResponse[UserSecurityEventListItem])
async def list_security_events(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    actor_user_id: int | None = Query(default=None, ge=1),
    target_user_id: int | None = Query(default=None, ge=1),
    action: str | None = Query(default=None, max_length=128),
    severity: str | None = Query(
        default=None, pattern="^(critical|important|normal|low)$"
    ),
    event_status: str | None = Query(
        default=None, alias="status", pattern="^(success|failed|blocked)$"
    ),
    client_source: str | None = Query(
        default=None, pattern="^(web|miniprogram|admin|system|unknown)$"
    ),
    auth_provider: str | None = Query(default=None, max_length=32),
    request_id: str | None = Query(default=None, max_length=64),
    created_from: datetime | None = Query(default=None, alias="from"),
    created_to: datetime | None = Query(default=None, alias="to"),
    keyword: str | None = Query(default=None, max_length=200),
    _=Depends(require_permissions("user-security:read")),
    db: AsyncSession = Depends(get_db),
):
    safe_keyword = escape_like(keyword.strip()) if keyword else None
    try:
        events, total = await list_user_security_events(
            db,
            page,
            page_size,
            actor_user_id=actor_user_id,
            target_user_id=target_user_id,
            action=action,
            severity=severity,
            event_status=event_status,
            client_source=client_source,
            auth_provider=auth_provider,
            request_id=request_id.strip() if request_id else None,
            created_from=(
                normalize_to_naive_utc(created_from) if created_from else None
            ),
            created_to=(normalize_to_naive_utc(created_to) if created_to else None),
            keyword=safe_keyword,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc
    items = []
    for event in events:
        item = UserSecurityEventListItem.model_validate(event)
        item.detail_summary = _detail_summary(event)
        item.ip = _mask_ip(event.ip)
        items.append(item)
    return paginated_response(items, total, page, page_size)


@router.get("/{event_id}", response_model=UserSecurityEventDetail)
async def get_security_event(
    event_id: int,
    request: Request,
    current_admin: AdminPrincipal = Depends(
        require_permissions("user-security:read")
    ),
    db: AsyncSession = Depends(get_db),
):
    try:
        event = await get_user_security_event(db, event_id)
        await write_admin_audit(
            db,
            current_admin,
            action="user_security.detail_view",
            resource_type="user_security_event",
            resource_id=event.id,
            severity="normal",
            detail={
                "target_user_id": event.target_user_id,
                "action": event.action,
            },
            request=request,
        )
        await db.commit()
        result = UserSecurityEventDetail.model_validate(event)
        result.detail_summary = _detail_summary(event)
        return result
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc
