from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import require_permissions
from app.core.database import get_db
from app.core.runtime_paths import API_ADMIN_V1_PREFIX
from app.schemas.common import PaginatedResponse, paginated_response
from app.schemas.notification import (
    AdminNotification,
    NotificationCreateRequest,
    NotificationDeleteResponse,
    NotificationEmailCapability,
    NotificationImageUploadResponse,
    NotificationPreviewRequest,
    NotificationPreviewResponse,
    NotificationRecipientOption,
    NotificationUpdateRequest,
)
from app.services import notifications_admin_service as service
from app.services.notification_email_service import email_capability

router = APIRouter(
    prefix=f"{API_ADMIN_V1_PREFIX}/notifications", tags=["admin-notifications"]
)


@router.get("", response_model=PaginatedResponse[AdminNotification])
async def list_notifications(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _=Depends(require_permissions("notification:read")),
    db: AsyncSession = Depends(get_db),
):
    items, total = await service.list_notifications(db, page, page_size)
    return paginated_response(items, total, page, page_size)


@router.get(
    "/recipients", response_model=PaginatedResponse[NotificationRecipientOption]
)
async def search_recipients(
    keyword: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _=Depends(require_permissions("notification:send")),
    db: AsyncSession = Depends(get_db),
):
    items, total = await service.search_recipients(db, keyword, page, page_size)
    return paginated_response(items, total, page, page_size)


@router.get("/email-capability", response_model=NotificationEmailCapability)
async def notification_email_capability(
    _=Depends(require_permissions("notification:send")),
):
    return email_capability()


@router.post("/images", response_model=NotificationImageUploadResponse)
async def upload_notification_image(
    file: UploadFile = File(...),
    _=Depends(require_permissions("notification:send")),
):
    return await service.store_notification_image(file)


@router.post("/preview", response_model=NotificationPreviewResponse)
async def preview_notification(
    data: NotificationPreviewRequest,
    _=Depends(require_permissions("notification:send")),
    db: AsyncSession = Depends(get_db),
):
    return await service.preview(db, data)


@router.post("", response_model=AdminNotification)
async def send_notification(
    data: NotificationCreateRequest,
    request: Request,
    operator=Depends(require_permissions("notification:send")),
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await service.send_notification(db, data, operator, request)
        await db.commit()
        return result
    except Exception:
        await db.rollback()
        raise


@router.get("/{notification_id}", response_model=AdminNotification)
async def get_notification(
    notification_id: int,
    _=Depends(require_permissions("notification:read")),
    db: AsyncSession = Depends(get_db),
):
    return await service.get_notification(db, notification_id)


@router.put("/{notification_id}", response_model=AdminNotification)
async def update_notification(
    notification_id: int,
    data: NotificationUpdateRequest,
    request: Request,
    operator=Depends(require_permissions("notification:send")),
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await service.update_scheduled_notification(
            db, notification_id, data, operator, request
        )
        await db.commit()
        return result
    except Exception:
        await db.rollback()
        raise


@router.delete("/{notification_id}", response_model=NotificationDeleteResponse)
async def delete_notification(
    notification_id: int,
    request: Request,
    operator=Depends(require_permissions("notification:send")),
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await service.delete_scheduled_notification(
            db, notification_id, operator, request
        )
        await db.commit()
        return result
    except Exception:
        await db.rollback()
        raise


@router.post("/{notification_id}/revoke", response_model=AdminNotification)
async def revoke_notification(
    notification_id: int,
    request: Request,
    operator=Depends(require_permissions("notification:send")),
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await service.revoke_notification(
            db, notification_id, operator, request
        )
        await db.commit()
        return result
    except Exception:
        await db.rollback()
        raise
