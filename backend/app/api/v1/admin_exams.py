import logging

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_security import require_permissions, require_roles
from app.core.database import get_db
from app.core.runtime_paths import API_ADMIN_V1_PREFIX
from app.schemas.admin_exam import (
    AdminExamPaperCreateRequest,
    AdminExamPaperDetail,
    AdminExamPaperItemsReplaceRequest,
    AdminExamPaperListItem,
    AdminExamPaperUpdateRequest,
    AdminExamPastExamCandidatesResponse,
)
from app.services import admin_exam_service

router = APIRouter(prefix=f"{API_ADMIN_V1_PREFIX}/exams", tags=["admin-exams"])
logger = logging.getLogger(__name__)


def _raise_exam_error(exc: ValueError) -> None:
    if isinstance(exc, admin_exam_service.ExamPaperNotFoundError):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    if isinstance(exc, admin_exam_service.ExamPaperStateError):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
    )


def _exam_action_error_response(exc: ValueError, *, action: str) -> JSONResponse:
    """Return fixed, administrator-safe diagnostics for paper transitions."""
    if isinstance(exc, admin_exam_service.ExamPaperNotFoundError):
        status_code = status.HTTP_404_NOT_FOUND
        code = "EXAM_PAPER_NOT_FOUND"
        message = "试卷不存在"
    elif isinstance(exc, admin_exam_service.ExamPaperConflictError):
        status_code = status.HTTP_409_CONFLICT
        code = "EXAM_PAPER_STATE_ERROR"
        message = "同一年份存在冲突的真题试卷，请先处理冲突试卷后再重试"
    elif isinstance(exc, admin_exam_service.ExamPaperPublishStateError):
        status_code = status.HTTP_409_CONFLICT
        code = "EXAM_PAPER_STATE_ERROR"
        message = "只有草稿试卷可以发布"
    elif isinstance(exc, admin_exam_service.ExamPaperRestoreStateError):
        status_code = status.HTTP_409_CONFLICT
        code = "EXAM_PAPER_STATE_ERROR"
        message = "只有已归档试卷可以还原并重新发布，请刷新后确认最新状态"
    elif isinstance(exc, admin_exam_service.ExamPaperValidationError):
        status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
        code = "EXAM_PAPER_ACTION_INVALID"
        message = "试卷未通过发布校验，请刷新后检查题目、分值和试卷结构"
    elif isinstance(exc, admin_exam_service.ExamPaperStateError):
        status_code = status.HTTP_409_CONFLICT
        code = "EXAM_PAPER_STATE_ERROR"
        message = f"{action}失败，请检查试卷状态后重试"
    else:
        status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
        code = "EXAM_PAPER_ACTION_INVALID"
        message = f"{action}失败，请检查试卷状态后重试"

    logger.warning(
        "Exam paper action failed: action=%s error_type=%s error=%s",
        action,
        type(exc).__name__,
        exc,
    )
    return JSONResponse(
        status_code=status_code,
        content={
            "detail": message,
            "error": {
                "code": code,
                "message": message,
                "retryable": False,
            },
        },
    )


def _exam_items_error_response(exc: ValueError) -> JSONResponse:
    """Return fixed, administrator-safe diagnostics for paper item updates."""
    if isinstance(exc, admin_exam_service.ExamPaperNotFoundError):
        status_code = status.HTTP_404_NOT_FOUND
        code = "EXAM_PAPER_NOT_FOUND"
        message = "试卷不存在"
    elif isinstance(exc, admin_exam_service.ExamPaperLockedError):
        status_code = status.HTTP_409_CONFLICT
        code = "EXAM_PAPER_STATE_ERROR"
        message = "已发布/归档试卷题目不可修改，请新建版本"
    elif isinstance(exc, admin_exam_service.ExamPaperQuickFillUnsupportedError):
        status_code = status.HTTP_409_CONFLICT
        code = "EXAM_PAPER_STATE_ERROR"
        message = "仅历年真题选择题卷支持快速填入或刷新题目"
    elif isinstance(exc, admin_exam_service.ExamPaperQuickFillNotEmptyError):
        status_code = status.HTTP_409_CONFLICT
        code = "EXAM_PAPER_STATE_ERROR"
        message = "当前试卷已存在题目；快速填入仅支持空试卷，请使用“刷新题目”更新整卷"
    elif isinstance(exc, admin_exam_service.ExamPaperQuickFillPrerequisiteError):
        status_code = status.HTTP_409_CONFLICT
        code = "EXAM_PAPER_STATE_ERROR"
        message = "真题选择题卷必须先填写年份"
    elif isinstance(exc, admin_exam_service.ExamPaperQuickFillValidationError):
        status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
        code = "EXAM_PAPER_ITEMS_INVALID"
        message = (
            "快速匹配的真题题目不完整或发生冲突，已取消操作并保留原试卷，请刷新后重试"
        )
    elif isinstance(exc, admin_exam_service.ExamPaperValidationError):
        status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
        code = "EXAM_PAPER_ITEMS_INVALID"
        message = "试卷题目校验未通过，请检查题目 ID、题型、分值、审核与启用状态"
    elif isinstance(exc, admin_exam_service.ExamPaperStateError):
        status_code = status.HTTP_409_CONFLICT
        code = "EXAM_PAPER_STATE_ERROR"
        message = "当前试卷状态不允许修改题目"
    else:
        status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
        code = "EXAM_PAPER_ITEMS_INVALID"
        message = "试卷题目校验未通过，请检查题目 ID、题型、分值和试卷结构"
    logger.warning(
        "Exam paper items update failed: error_type=%s error=%s",
        type(exc).__name__,
        exc,
    )
    return JSONResponse(
        status_code=status_code,
        content={
            "detail": message,
            "error": {
                "code": code,
                "message": message,
                "retryable": False,
            },
        },
    )


@router.get("/papers", response_model=list[AdminExamPaperListItem])
async def list_papers(
    paper_status: str | None = Query(None, alias="status"),
    paper_type: str | None = None,
    year: int | None = Query(None, ge=2000, le=2100),
    _=Depends(require_permissions("question:read")),
    db: AsyncSession = Depends(get_db),
):
    return await admin_exam_service.list_exam_papers(
        db,
        status=paper_status,
        paper_type=paper_type,
        year=year,
    )


@router.post("/papers", response_model=AdminExamPaperDetail)
async def create_paper(
    data: AdminExamPaperCreateRequest,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        paper = await admin_exam_service.create_exam_paper(
            db, data, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, int(paper.id))
    except ValueError as exc:
        await db.rollback()
        _raise_exam_error(exc)


@router.get("/papers/{paper_id}", response_model=AdminExamPaperDetail)
async def get_paper(
    paper_id: int,
    _=Depends(require_permissions("question:read")),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        _raise_exam_error(exc)


@router.get(
    "/papers/public/{public_id}",
    response_model=AdminExamPaperDetail,
)
async def get_paper_by_public_id(
    public_id: str,
    _=Depends(require_permissions("question:read")),
    db: AsyncSession = Depends(get_db),
):
    try:
        paper_id = await admin_exam_service.get_exam_paper_id_by_public_id(
            db, public_id
        )
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        _raise_exam_error(exc)


@router.get(
    "/past-exam-candidates",
    response_model=AdminExamPastExamCandidatesResponse,
)
async def get_past_exam_candidates(
    year: int = Query(..., ge=2000, le=2100),
    _=Depends(require_permissions("question:read")),
    db: AsyncSession = Depends(get_db),
):
    return await admin_exam_service.list_past_exam_candidates(db, year)


@router.patch("/papers/{paper_id}", response_model=AdminExamPaperDetail)
async def update_paper(
    paper_id: int,
    data: AdminExamPaperUpdateRequest,
    request: Request,
    current_admin=Depends(require_roles("admin", "super_admin")),
    db: AsyncSession = Depends(get_db),
):
    try:
        await admin_exam_service.update_exam_paper(
            db, paper_id, data, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        _raise_exam_error(exc)


@router.patch(
    "/papers/public/{public_id}",
    response_model=AdminExamPaperDetail,
)
async def update_paper_by_public_id(
    public_id: str,
    data: AdminExamPaperUpdateRequest,
    request: Request,
    current_admin=Depends(require_roles("admin", "super_admin")),
    db: AsyncSession = Depends(get_db),
):
    try:
        paper_id = await admin_exam_service.get_exam_paper_id_by_public_id(
            db, public_id
        )
        await admin_exam_service.update_exam_paper(
            db, paper_id, data, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        _raise_exam_error(exc)


@router.delete("/papers/{paper_id}")
async def delete_paper(
    paper_id: int,
    request: Request,
    current_admin=Depends(require_roles("admin", "super_admin")),
    db: AsyncSession = Depends(get_db),
):
    try:
        paper = await admin_exam_service.soft_delete_exam_paper(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return {"status": "ok", "public_id": paper.public_id}
    except ValueError as exc:
        await db.rollback()
        _raise_exam_error(exc)


@router.delete("/papers/public/{public_id}")
async def delete_paper_by_public_id(
    public_id: str,
    request: Request,
    current_admin=Depends(require_roles("admin", "super_admin")),
    db: AsyncSession = Depends(get_db),
):
    try:
        paper_id = await admin_exam_service.get_exam_paper_id_by_public_id(
            db, public_id
        )
        paper = await admin_exam_service.soft_delete_exam_paper(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return {"status": "ok", "public_id": paper.public_id}
    except ValueError as exc:
        await db.rollback()
        _raise_exam_error(exc)


@router.put("/papers/{paper_id}/items", response_model=AdminExamPaperDetail)
async def replace_items(
    paper_id: int,
    data: AdminExamPaperItemsReplaceRequest,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        await admin_exam_service.replace_exam_paper_items(
            db, paper_id, data, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_items_error_response(exc)


@router.put(
    "/papers/public/{public_id}/items",
    response_model=AdminExamPaperDetail,
)
async def replace_items_by_public_id(
    public_id: str,
    data: AdminExamPaperItemsReplaceRequest,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        paper_id = await admin_exam_service.get_exam_paper_id_by_public_id(
            db, public_id
        )
        await admin_exam_service.replace_exam_paper_items(
            db, paper_id, data, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_items_error_response(exc)


@router.post(
    "/papers/{paper_id}/items/quick-fill-past-exam",
    response_model=AdminExamPaperDetail,
)
async def quick_fill_past_exam_items(
    paper_id: int,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        await admin_exam_service.quick_fill_past_exam_paper_items(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_items_error_response(exc)


@router.post(
    "/papers/public/{public_id}/items/quick-fill-past-exam",
    response_model=AdminExamPaperDetail,
)
async def quick_fill_past_exam_items_by_public_id(
    public_id: str,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        paper_id = await admin_exam_service.get_exam_paper_id_by_public_id(
            db, public_id
        )
        await admin_exam_service.quick_fill_past_exam_paper_items(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_items_error_response(exc)


@router.post(
    "/papers/{paper_id}/items/refresh-past-exam",
    response_model=AdminExamPaperDetail,
)
async def refresh_past_exam_items(
    paper_id: int,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        await admin_exam_service.refresh_past_exam_paper_items(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_items_error_response(exc)


@router.post(
    "/papers/public/{public_id}/items/refresh-past-exam",
    response_model=AdminExamPaperDetail,
)
async def refresh_past_exam_items_by_public_id(
    public_id: str,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        paper_id = await admin_exam_service.get_exam_paper_id_by_public_id(
            db, public_id
        )
        await admin_exam_service.refresh_past_exam_paper_items(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_items_error_response(exc)


@router.delete("/papers/{paper_id}/items", response_model=AdminExamPaperDetail)
async def clear_items(
    paper_id: int,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        await admin_exam_service.clear_exam_paper_items(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_items_error_response(exc)


@router.delete(
    "/papers/public/{public_id}/items",
    response_model=AdminExamPaperDetail,
)
async def clear_items_by_public_id(
    public_id: str,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        paper_id = await admin_exam_service.get_exam_paper_id_by_public_id(
            db, public_id
        )
        await admin_exam_service.clear_exam_paper_items(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_items_error_response(exc)


@router.post("/papers/{paper_id}/publish", response_model=AdminExamPaperDetail)
async def publish_paper(
    paper_id: int,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        await admin_exam_service.publish_exam_paper(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_action_error_response(exc, action="发布试卷")


@router.post(
    "/papers/public/{public_id}/publish",
    response_model=AdminExamPaperDetail,
)
async def publish_paper_by_public_id(
    public_id: str,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        paper_id = await admin_exam_service.get_exam_paper_id_by_public_id(
            db, public_id
        )
        await admin_exam_service.publish_exam_paper(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_action_error_response(exc, action="发布试卷")


@router.post("/papers/{paper_id}/restore", response_model=AdminExamPaperDetail)
async def restore_paper(
    paper_id: int,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        await admin_exam_service.restore_and_publish_exam_paper(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_action_error_response(exc, action="还原发布")


@router.post(
    "/papers/public/{public_id}/restore",
    response_model=AdminExamPaperDetail,
)
async def restore_paper_by_public_id(
    public_id: str,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        paper_id = await admin_exam_service.get_exam_paper_id_by_public_id(
            db, public_id
        )
        await admin_exam_service.restore_and_publish_exam_paper(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_action_error_response(exc, action="还原发布")


@router.post("/papers/{paper_id}/archive", response_model=AdminExamPaperDetail)
async def archive_paper(
    paper_id: int,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        await admin_exam_service.archive_exam_paper(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_action_error_response(exc, action="归档试卷")


@router.post(
    "/papers/public/{public_id}/archive",
    response_model=AdminExamPaperDetail,
)
async def archive_paper_by_public_id(
    public_id: str,
    request: Request,
    current_admin=Depends(require_permissions("question:write")),
    db: AsyncSession = Depends(get_db),
):
    try:
        paper_id = await admin_exam_service.get_exam_paper_id_by_public_id(
            db, public_id
        )
        await admin_exam_service.archive_exam_paper(
            db, paper_id, current_admin, request
        )
        await db.commit()
        return await admin_exam_service.get_exam_paper_detail(db, paper_id)
    except ValueError as exc:
        await db.rollback()
        return _exam_action_error_response(exc, action="归档试卷")
