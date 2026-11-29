from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import AdminPrincipal, require_permissions
from app.core.database import get_db
from app.core.runtime_paths import API_ADMIN_V1_PREFIX
from app.schemas.admin_learning_analytics import (
    LearningOverview,
    LearningReviewResponse,
    LearningSubjectOption,
    LearningUserListItem,
    PracticeGroupListItem,
    PracticeRecordDetail,
    PracticeRecordListItem,
    WrongQuestionListItem,
)
from app.schemas.common import PaginatedResponse, paginated_response
from app.services.admin_audit_service import write_admin_audit
from app.services.admin_learning_analytics_service import (
    get_learning_overview,
    get_learning_reviews,
    get_practice_record,
    list_learning_subjects,
    list_learning_users,
    list_practice_groups,
    list_practice_records,
    list_wrong_questions,
    normalize_learning_range,
)

router = APIRouter(
    prefix=f"{API_ADMIN_V1_PREFIX}/learning-analytics",
    tags=["admin-learning-analytics"],
)

_READ = Depends(require_permissions("learning:read"))
_DETAIL = Depends(require_permissions("learning:read", "learning:detail"))


def _learning_range(
    created_from: datetime | None, created_to: datetime | None
) -> tuple[datetime, datetime]:
    try:
        return normalize_learning_range(created_from, created_to)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc


async def _record_detail_read(
    db: AsyncSession,
    admin: AdminPrincipal,
    request: Request,
    *,
    user_id: int,
    resource: str,
    resource_id: int | None = None,
) -> None:
    await write_admin_audit(
        db,
        admin,
        action=f"learning.{resource}.view",
        resource_type="app_user",
        resource_id=user_id,
        severity="normal",
        detail={
            "view": resource,
            "resource_id": resource_id,
        },
        request=request,
    )
    await db.commit()


@router.get("/users", response_model=PaginatedResponse[LearningUserListItem])
async def list_users(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    keyword: str | None = Query(default=None, max_length=100),
    created_from: datetime | None = Query(default=None, alias="from"),
    created_to: datetime | None = Query(default=None, alias="to"),
    subject_id: int | None = Query(default=None, ge=1),
    is_banned: bool | None = None,
    _=Depends(require_permissions("learning:read")),
    db: AsyncSession = Depends(get_db),
):
    start, end = _learning_range(created_from, created_to)
    safe_keyword = keyword.strip() if keyword else None
    items, total = await list_learning_users(
        db,
        page=page,
        page_size=page_size,
        start=start,
        end=end,
        keyword=safe_keyword,
        subject_id=subject_id,
        is_banned=is_banned,
    )
    return paginated_response(items, total, page, page_size)


@router.get("/subjects", response_model=list[LearningSubjectOption])
async def subjects(
    _=Depends(require_permissions("learning:read")),
    db: AsyncSession = Depends(get_db),
):
    return await list_learning_subjects(db)


@router.get("/users/{user_id}/overview", response_model=LearningOverview)
async def user_overview(
    user_id: int,
    created_from: datetime | None = Query(default=None, alias="from"),
    created_to: datetime | None = Query(default=None, alias="to"),
    subject_id: int | None = Query(default=None, ge=1),
    _=Depends(require_permissions("learning:read")),
    db: AsyncSession = Depends(get_db),
):
    start, end = _learning_range(created_from, created_to)
    try:
        return await get_learning_overview(
            db,
            user_id=user_id,
            start=start,
            end=end,
            subject_id=subject_id,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc


@router.get(
    "/users/{user_id}/practice-records",
    response_model=PaginatedResponse[PracticeRecordListItem],
)
async def practice_records(
    user_id: int,
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    created_from: datetime | None = Query(default=None, alias="from"),
    created_to: datetime | None = Query(default=None, alias="to"),
    subject_id: int | None = Query(default=None, ge=1),
    is_correct: bool | None = None,
    mode: str | None = Query(default=None, max_length=16),
    group_key: str | None = Query(default=None, min_length=1, max_length=120),
    current_admin: AdminPrincipal = _DETAIL,
    db: AsyncSession = Depends(get_db),
):
    start, end = _learning_range(created_from, created_to)
    try:
        items, total = await list_practice_records(
            db,
            user_id=user_id,
            page=page,
            page_size=page_size,
            start=start,
            end=end,
            subject_id=subject_id,
            is_correct=is_correct,
            mode=mode,
            group_key=group_key,
        )
        await _record_detail_read(
            db,
            current_admin,
            request,
            user_id=user_id,
            resource="practice_records",
        )
        return paginated_response(items, total, page, page_size)
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc


@router.get(
    "/users/{user_id}/practice-groups",
    response_model=PaginatedResponse[PracticeGroupListItem],
)
async def practice_groups(
    user_id: int,
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    created_from: datetime | None = Query(default=None, alias="from"),
    created_to: datetime | None = Query(default=None, alias="to"),
    subject_id: int | None = Query(default=None, ge=1),
    is_correct: bool | None = None,
    mode: str | None = Query(default=None, max_length=16),
    current_admin: AdminPrincipal = _DETAIL,
    db: AsyncSession = Depends(get_db),
):
    start, end = _learning_range(created_from, created_to)
    try:
        items, total = await list_practice_groups(
            db,
            user_id=user_id,
            page=page,
            page_size=page_size,
            start=start,
            end=end,
            subject_id=subject_id,
            is_correct=is_correct,
            mode=mode,
        )
        await _record_detail_read(
            db,
            current_admin,
            request,
            user_id=user_id,
            resource="practice_groups",
        )
        return paginated_response(items, total, page, page_size)
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc


@router.get(
    "/users/{user_id}/practice-records/{record_id}",
    response_model=PracticeRecordDetail,
)
async def practice_record_detail(
    user_id: int,
    record_id: int,
    request: Request,
    current_admin: AdminPrincipal = _DETAIL,
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await get_practice_record(db, user_id=user_id, record_id=record_id)
        await _record_detail_read(
            db,
            current_admin,
            request,
            user_id=user_id,
            resource="practice_record",
            resource_id=record_id,
        )
        return result
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc


@router.get(
    "/users/{user_id}/wrong-questions",
    response_model=PaginatedResponse[WrongQuestionListItem],
)
async def wrong_questions(
    user_id: int,
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    wrong_status: str = Query(
        default="active", pattern="^(active|mastered|removed|all)$"
    ),
    subject_id: int | None = Query(default=None, ge=1),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    frequency: str | None = Query(default=None, pattern="^(high|low)$"),
    current_admin: AdminPrincipal = _DETAIL,
    db: AsyncSession = Depends(get_db),
):
    if date_from is not None and date_to is not None and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="开始日期不能晚于结束日期",
        )
    try:
        items, total = await list_wrong_questions(
            db,
            user_id=user_id,
            page=page,
            page_size=page_size,
            wrong_status=wrong_status,
            subject_id=subject_id,
            date_from=date_from,
            date_to=date_to,
            frequency=frequency,
        )
        await _record_detail_read(
            db,
            current_admin,
            request,
            user_id=user_id,
            resource="wrong_questions",
        )
        return paginated_response(items, total, page, page_size)
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc


@router.get(
    "/users/{user_id}/reviews",
    response_model=LearningReviewResponse,
)
async def reviews(
    user_id: int,
    request: Request,
    current_admin: AdminPrincipal = _DETAIL,
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await get_learning_reviews(db, user_id=user_id)
        await _record_detail_read(
            db,
            current_admin,
            request,
            user_id=user_id,
            resource="reviews",
        )
        return result
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc
