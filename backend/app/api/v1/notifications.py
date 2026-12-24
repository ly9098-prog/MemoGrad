from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.runtime_paths import API_V1_PREFIX
from app.core.security import get_current_user
from app.models.user import User
from app.schemas.common import PaginatedResponse, paginated_response
from app.schemas.notification import (
    Notification,
    NotificationReadAllResponse,
    NotificationUnreadCountResponse,
)
from app.services import notifications_public_service as service

router = APIRouter(prefix=f"{API_V1_PREFIX}/notifications", tags=["notifications"])


@router.get("", response_model=PaginatedResponse[Notification])
async def list_notifications(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    unread_only: bool = False,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    items, total = await service.list_notifications(
        db, current_user.id, page, page_size, unread_only
    )
    return paginated_response(items, total, page, page_size)


@router.get("/unread-count", response_model=NotificationUnreadCountResponse)
async def unread_count(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return {"unread_count": await service.unread_count(db, current_user.id)}


@router.post("/read-all", response_model=NotificationReadAllResponse)
async def read_all(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    updated_count = await service.mark_all_read(db, current_user.id)
    await db.commit()
    return {"updated_count": updated_count}


@router.get("/{notification_id}", response_model=Notification)
async def get_notification(
    notification_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await service.get_notification(db, current_user.id, notification_id)


@router.post("/{notification_id}/read", response_model=Notification)
async def mark_read(
    notification_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await service.mark_read(db, current_user.id, notification_id)
    await db.commit()
    return result


@router.post("/{notification_id}/unread", response_model=Notification)
async def mark_unread(
    notification_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await service.mark_unread(db, current_user.id, notification_id)
    await db.commit()
    return result
