from datetime import datetime
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image

from app.api.v1 import admin_imports
from app.core.admin_security import AdminPrincipal, get_current_admin
from app.core.database import get_db
from app.main import app
from app.models.admin import AdminUser
from app.schemas.admin_imports import (
    AdminImportBatchDetail,
    AdminImportCompleteResponse,
    AdminImportEnrichResponse,
    AdminImportQuestionItem,
    BatchAnswerApplyRequest,
    BatchAnswerImageApplyRequest,
    BatchAnswerPreviewRequest,
)


def _minimal_png_bytes() -> bytes:
    """Generate a minimal valid PNG for upload tests."""
    img = Image.new("RGB", (16, 16), (128, 128, 128))
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()

client = TestClient(app)


class _Db:
    def __init__(self):
        self.commit = AsyncMock()
        self.rollback = AsyncMock()
        self.add = MagicMock()

    async def execute(self, _statement):
        class _Scalars:
            def all(self):
                return ["import:read", "import:write"]

        class _Result:
            def scalars(self):
                return _Scalars()

        return _Result()


async def _override_db():
    yield _Db()


def _principal():
    user = AdminUser(id=1, username="admin", password_hash="hash", is_active=True, role_id=1)
    return AdminPrincipal(user, {"jti": "token-id", "exp": 4102444800})


async def _allow():
    return _principal()


def _batch():
    now = datetime(2026, 5, 29)
    return {
        "batch_id": "batch-1",
        "source_type": "manual",
        "source_file": "file.xlsx",
        "total_count": 1,
        "pending_count": 1,
        "approved_count": 0,
        "rejected_count": 0,
        "published_count": 0,
        "ai_count": 0,
        "created_at": now,
        "updated_at": now,
    }


def _question_item():
    now = datetime(2026, 5, 29)
    return AdminImportQuestionItem(
        id=1,
        batch_id="batch-1",
        source_type="manual",
        source_file="file.xlsx",
        subject_id=1,
        question_type="choice",
        raw_data={"text": "raw"},
        parsed_content={"text": "题干"},
        parsed_options={"A": "1"},
        parsed_answer="A",
        parsed_analysis="解析",
        status="pending",
        ai_generated=False,
        ai_answer_flag=False,
        created_at=now,
        updated_at=now,
    )


def test_list_import_batches(monkeypatch):
    listing = AsyncMock(return_value=([_batch()], 1))
    monkeypatch.setattr(admin_imports, "list_import_batches", listing)
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.get("/api/admin/v1/imports?batch_id=batch-1")
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    assert resp.json()["total"] == 1
    assert resp.json()["items"][0]["batch_id"] == "batch-1"
    assert listing.await_args.kwargs["batch_id"] == "batch-1"


def test_get_import_batch_detail(monkeypatch):
    detail = AdminImportBatchDetail(**_batch(), items=[_question_item()], page=1, page_size=20, total_pages=1)
    monkeypatch.setattr(admin_imports, "get_import_batch_detail", AsyncMock(return_value=detail))
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.get("/api/admin/v1/imports/batch-1")
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    assert resp.json()["items"][0]["parsed_answer"] == "A"


def test_list_pipelines_uses_static_route(monkeypatch):
    list_pipelines = AsyncMock(return_value={"items": [], "total": 0, "page": 1, "page_size": 20})
    detail = AsyncMock()
    monkeypatch.setattr(admin_imports, "_list_pipelines_impl", list_pipelines)
    monkeypatch.setattr(admin_imports, "get_import_batch_detail", detail)
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.get(
            "/api/admin/v1/imports/pipelines"
            "?page=1&page_size=20&sort_by=started_at"
        )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    assert resp.json()["items"] == []
    list_pipelines.assert_awaited_once()
    detail.assert_not_called()


def test_batch_retry_multipart_contract_and_pipeline_resume_response(monkeypatch):
    from app.services import batch_image_recovery_service, import_recovery_service

    batch = AsyncMock(return_value={"job_id": "job-1", "item_id": 4, "status": "queued",
                                   "review_batch_id": None, "question_count": 0, "error_message": None})
    pipeline = AsyncMock(return_value={"pipeline_id": "img-1", "status": "processing",
                                      "resumed_chunks": [], "failed_stage": None,
                                      "completed_stages": 0, "artifact_stages": [], "true_resume": False})
    monkeypatch.setattr(batch_image_recovery_service, "retry_batch_image_item", batch)
    monkeypatch.setattr(import_recovery_service, "resume_import", pipeline)
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        response = client.post("/api/admin/v1/imports/batch-image/items/4/retry",
                               files={"file": ("original.png", _minimal_png_bytes(), "image/png")})
        resume = client.post("/api/admin/v1/imports/pipelines/img-1/resume",
                             files={"file": ("original.png", _minimal_png_bytes(), "image/png")})
        missing = client.post("/api/admin/v1/imports/batch-image/items/4/retry")
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 200 and response.json() == batch.return_value
    assert batch.await_args.args[1] == 4
    assert batch.await_args.args[2].filename == "original.png"
    assert resume.status_code == 200 and resume.json() == pipeline.return_value
    assert missing.status_code == 422


@pytest.mark.parametrize(("status_code", "error_code"), [
    (400, "IMPORT_SOURCE_MISMATCH"),
    (409, "IMPORT_RECOVERY_CONTEXT_EXPIRED"),
    (503, "IMPORT_RECOVERY_QUEUE_UNAVAILABLE"),
])
def test_recovery_preserves_public_machine_error_code_and_requires_write(
    monkeypatch, status_code, error_code,
):
    from app.core import admin_security
    from app.services import batch_image_recovery_service
    from app.services.import_recovery_service import ImportRecoveryError

    retry = AsyncMock(side_effect=ImportRecoveryError("raw internal detail", status_code, error_code))
    permissions = AsyncMock(return_value={"import:read"})
    monkeypatch.setattr(batch_image_recovery_service, "retry_batch_image_item", retry)
    monkeypatch.setattr(admin_security, "_get_permission_names", permissions)
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        path = "/api/admin/v1/imports/batch-image/items/4/retry"
        files = {"file": ("original.png", _minimal_png_bytes(), "image/png")}
        assert client.post(path, files=files).status_code == 403
        retry.assert_not_awaited()
        permissions.return_value = {"import:write"}
        response = client.post(path, files=files)
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == status_code
    assert response.json()["error"]["code"] == error_code
    assert "raw internal detail" not in response.text


def test_create_enrich_task_and_status(monkeypatch):
    now = datetime(2026, 5, 29)
    task = AdminImportEnrichResponse(task_id="task-1", batch_id="batch-1", status="pending", created_at=now)
    monkeypatch.setattr(admin_imports, "create_enrich_task", AsyncMock(return_value=task))
    monkeypatch.setattr(admin_imports, "get_enrich_status", AsyncMock(return_value={"task_id": "task-1", "batch_id": "batch-1", "status": "pending", "created_at": now.isoformat()}))
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        create_resp = client.post("/api/admin/v1/imports/batch-1/enrich")
        status_resp = client.get("/api/admin/v1/imports/batch-1/status")
    finally:
        app.dependency_overrides.clear()

    assert create_resp.status_code == 200
    assert create_resp.json()["task_id"] == "task-1"
    assert status_resp.status_code == 200
    assert status_resp.json()["status"] == "pending"


def test_complete_import_question(monkeypatch):
    response = AdminImportCompleteResponse(
        missing=["answer"],
        from_fallback=False,
        ai_metadata={"complete_suggestion": {"answer": "B"}},
        tokens_used=12,
        duration_ms=34,
        item=_question_item(),
    )
    monkeypatch.setattr(admin_imports, "complete_import_question", AsyncMock(return_value=response))
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.post("/api/admin/v1/imports/questions/1/complete")
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    assert resp.json()["missing"] == ["answer"]
    assert resp.json()["item"]["id"] == 1


def test_complete_import_question_missing(monkeypatch):
    monkeypatch.setattr(admin_imports, "complete_import_question", AsyncMock(side_effect=ValueError("导入题目不存在")))
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.post("/api/admin/v1/imports/questions/1/complete")
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 404


def test_import_errors(monkeypatch):
    monkeypatch.setattr(admin_imports, "get_import_batch_detail", AsyncMock(side_effect=ValueError("导入批次不存在")))
    monkeypatch.setattr(admin_imports, "get_enrich_status", AsyncMock(side_effect=ValueError("AI任务不存在")))
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        detail_resp = client.get("/api/admin/v1/imports/missing")
        status_resp = client.get("/api/admin/v1/imports/batch-1/status")
    finally:
        app.dependency_overrides.clear()

    assert detail_resp.status_code == 404
    assert status_resp.status_code == 404


@pytest.mark.asyncio
async def test_batch_answer_value_errors_are_sanitized(monkeypatch):
    from app.services import batch_answer_service

    sensitive_detail = "internal traceback marker /srv/private data"
    monkeypatch.setattr(
        batch_answer_service,
        "generate_preview",
        AsyncMock(side_effect=ValueError(sensitive_detail)),
    )
    monkeypatch.setattr(
        batch_answer_service,
        "apply_preview",
        AsyncMock(side_effect=ValueError(sensitive_detail)),
    )

    with pytest.raises(HTTPException) as preview_error:
        await admin_imports.batch_answer_preview(
            "batch-1",
            BatchAnswerPreviewRequest(raw_text="1.A"),
            _principal(),
            _Db(),
        )
    with pytest.raises(HTTPException) as apply_error:
        await admin_imports.batch_answer_apply(
            "batch-1",
            BatchAnswerApplyRequest(preview_token="token"),
            MagicMock(),
            _principal(),
            _Db(),
        )

    assert preview_error.value.status_code == 422
    assert apply_error.value.status_code == 422
    assert sensitive_detail not in str(preview_error.value.detail)
    assert sensitive_detail not in str(apply_error.value.detail)
    assert preview_error.value.detail["error_code"] == "INVALID_INPUT"
    assert apply_error.value.detail["error_code"] == "INVALID_INPUT"


@pytest.mark.asyncio
async def test_batch_answer_image_value_errors_are_sanitized(
    monkeypatch, tmp_path
):
    from app.services import batch_answer_image_service

    sensitive_detail = "internal traceback marker /srv/private data"
    image_path = tmp_path / "answer.png"
    image = _minimal_png_bytes()
    image_path.write_bytes(image)
    tmp = SimpleNamespace(path=str(image_path), size=len(image), close=MagicMock())
    monkeypatch.setattr(
        admin_imports, "stream_to_temp", AsyncMock(return_value=tmp)
    )
    monkeypatch.setattr(
        batch_answer_image_service,
        "generate_image_preview",
        AsyncMock(side_effect=ValueError(sensitive_detail)),
    )
    monkeypatch.setattr(
        batch_answer_image_service,
        "apply_image_preview",
        AsyncMock(side_effect=ValueError(sensitive_detail)),
    )
    upload = SimpleNamespace(filename="answer.png", content_type="image/png")

    with pytest.raises(HTTPException) as preview_error:
        await admin_imports.batch_answer_image_preview(
            "batch-1",
            files=[upload],
            mode="answer_only",
            current_admin=_principal(),
            db=_Db(),
        )
    with pytest.raises(HTTPException) as apply_error:
        await admin_imports.batch_answer_image_apply(
            "batch-1",
            BatchAnswerImageApplyRequest(preview_token="token"),
            MagicMock(),
            _principal(),
            _Db(),
        )

    assert preview_error.value.status_code == 422
    assert apply_error.value.status_code == 422
    assert sensitive_detail not in str(preview_error.value.detail)
    assert sensitive_detail not in str(apply_error.value.detail)
    assert preview_error.value.detail["error_code"] == "INVALID_INPUT"
    assert apply_error.value.detail["error_code"] == "INVALID_INPUT"


def test_batch_answer_image_preview_sanitizes_rejected_file_reason(
    monkeypatch, tmp_path
):
    from app.services import batch_answer_image_service

    sensitive_detail = "internal traceback marker /srv/private data"
    image = _minimal_png_bytes()
    image_path = tmp_path / "answer.png"
    image_path.write_bytes(image)
    tmp = SimpleNamespace(path=str(image_path), size=len(image), close=MagicMock())

    async def fake_stream_to_temp(file, *, max_size, suffix):
        if file.filename == "bad.png":
            raise ValueError(sensitive_detail)
        return tmp

    preview = AsyncMock(return_value={"items": []})
    monkeypatch.setattr(
        admin_imports, "stream_to_temp", AsyncMock(side_effect=fake_stream_to_temp)
    )
    monkeypatch.setattr(
        batch_answer_image_service, "generate_image_preview", preview
    )
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.post(
            "/api/admin/v1/imports/batch-1/answers/image/preview",
            data={"mode": "answer_only"},
            files=[
                ("files", ("bad.png", b"bad", "image/png")),
                ("files", ("answer.png", image, "image/png")),
            ],
        )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    assert sensitive_detail not in resp.text
    assert "文件超过大小限制" in resp.json()["warnings"][0]
    assert preview.await_args.args[2][0]["filename"] == "answer.png"


def test_question_csv_validation_error_response_is_sanitized(monkeypatch):
    from app.services.question_csv_import_service import QuestionCsvValidationError

    sensitive_detail = "internal traceback marker /srv/private data"
    tmp = SimpleNamespace(path="/tmp/questions.csv", close=MagicMock())
    db = _Db()

    async def override_db():
        yield db

    monkeypatch.setattr(
        admin_imports, "stream_to_temp", AsyncMock(return_value=tmp)
    )
    monkeypatch.setattr(
        admin_imports,
        "import_questions_csv",
        AsyncMock(side_effect=QuestionCsvValidationError(sensitive_detail)),
    )
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = override_db
    try:
        resp = client.post(
            "/api/admin/v1/imports/questions-csv",
            files={"file": ("questions.csv", b"content,answer,subject_id\n", "text/csv")},
        )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 400
    assert sensitive_detail not in resp.text
    assert resp.json()["detail"] == (
        "CSV 校验失败，请检查表头、必填字段、数据类型和各行格式"
    )
    assert resp.json()["error"]["code"] == "QUESTION_CSV_VALIDATION_ERROR"
    db.rollback.assert_awaited_once()
    tmp.close.assert_called_once()


def test_maintenance_cleanup_hides_exception_details(monkeypatch):
    from app.features import pipeline_artifacts
    from app.services import ocr_cache_service

    sensitive_detail = "internal traceback marker /srv/private data"
    monkeypatch.setattr(
        pipeline_artifacts,
        "cleanup_expired",
        MagicMock(side_effect=RuntimeError(sensitive_detail)),
    )
    monkeypatch.setattr(
        ocr_cache_service,
        "cleanup_expired_entries",
        MagicMock(side_effect=RuntimeError(sensitive_detail)),
    )
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.post(
            "/api/admin/v1/imports/maintenance/cleanup",
            json={"target": "all", "dry_run": True},
        )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    assert sensitive_detail not in resp.text
    targets = resp.json()["targets"]
    assert targets["artifacts"]["status"] == "failed"
    assert targets["ocr_cache"]["status"] == "failed"


def test_list_imports_requires_permission():
    resp = client.get("/api/admin/v1/imports")

    assert resp.status_code in {401, 403}


def test_upload_segment_image(monkeypatch):
    """POST /segment-image/upload accepts image and returns URL."""
    from app.services import storage_backend

    async def fake_upload(_self, filename, data):
        return f"http://test.local/static/formulas/{filename}"

    monkeypatch.setattr(storage_backend.LocalFileStorage, "upload", fake_upload)
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.post(
            "/api/admin/v1/imports/segment-image/upload",
            files={"file": ("test.png", _minimal_png_bytes(), "image/png")},
        )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    data = resp.json()
    assert data["url"].startswith("http://test.local/static/formulas/")
    # The endpoint compresses + content-names the file; only the extension is stable.
    assert data["filename"].endswith((".png", ".jpg", ".webp"))


def test_upload_segment_image_rejects_non_image(monkeypatch):
    """POST /segment-image/upload rejects non-image files."""
    app.dependency_overrides[get_current_admin] = _allow
    app.dependency_overrides[get_db] = _override_db
    try:
        resp = client.post(
            "/api/admin/v1/imports/segment-image/upload",
            files={"file": ("test.txt", b"not-an-image", "text/plain")},
        )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 400
    error = resp.json()["error"]
    assert error["code"] == "HTTP_400"
    assert error["retryable"] is False
    assert "仅支持图片文件" not in str(resp.json())


def test_question_content_sanitizer():
    """_sanitize_content strips admin-only fields from question content."""
    from app.api.v1.questions import _sanitize_content

    raw = {
        "text": "题目内容",
        "stem": "题目题干",
        "segments": [{"type": "image", "url": "/static/q.png"}],
        "source_snapshot_url": "http://internal/snap.png",
        "source_snapshot_full_page": True,
        "visual_regions": [{"bbox": [0, 0, 100, 100]}],
        "visual_region_ids": ["vr_1"],
    }
    result = _sanitize_content(raw)

    assert result is not None
    assert result["text"] == "题目内容"
    # text is canonical when the legacy stem contains different wording.
    assert result["stem"] == result["text"] == "题目内容"
    assert raw["stem"] == "题目题干"  # sanitization must not mutate ORM JSON
    assert len(result["segments"]) == 1
    # Admin-only fields must be stripped
    assert "source_snapshot_url" not in result
    assert "source_snapshot_full_page" not in result
    assert "visual_regions" not in result
    assert "visual_region_ids" not in result


def test_question_content_sanitizer_none():
    """_sanitize_content handles None gracefully."""
    from app.api.v1.questions import _sanitize_content

    assert _sanitize_content(None) is None
    assert _sanitize_content("not a dict") == "not a dict"
