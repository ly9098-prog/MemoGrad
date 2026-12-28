"""High-value API contract guardrails.

This deliberately checks only contracts consumed directly by the two frontends.
The generated OpenAPI file covers the full API surface; these assertions make
critical response models mandatory so a route cannot silently fall back to an
untyped ``{}`` schema.
"""
from __future__ import annotations

import pytest

pytest.importorskip("fastapi")

from app.main import app

CRITICAL_OPERATIONS = {
    ("/api/admin/v1/auth/login", "post"): "AdminTokenResponse",
    ("/api/admin/v1/dashboard/overview", "get"): "AdminDashboardOverview",
    ("/api/admin/v1/dashboard/ai-stats", "get"): "AdminAIStatsResponse",
    ("/api/admin/v1/ai-settings/stats", "get"): "AdminAIStatsResponse",
    ("/api/admin/v1/system/health", "get"): "SystemHealthResponse",
    ("/api/admin/v1/tasks/diagnostics", "get"): "TaskDiagnosticsResponse",
    ("/api/admin/v1/tasks/trace/{trace_id}", "get"): "TaskTraceResponse",
    ("/api/admin/v1/app-users", "get"): "PaginatedResponse_AdminAppUserListItem_",
    ("/api/admin/v1/app-users/summary", "get"): "AdminAppUserSummary",
    ("/api/admin/v1/app-users/{user_id}", "get"): "AdminAppUserDetail",
    ("/api/admin/v1/notifications", "get"): "PaginatedResponse_AdminNotification_",
    ("/api/admin/v1/notifications", "post"): "AdminNotification",
    ("/api/admin/v1/notifications/{notification_id}", "get"): "AdminNotification",
    ("/api/admin/v1/notifications/preview", "post"): "NotificationPreviewResponse",
    ("/api/admin/v1/notifications/email-capability", "get"): "NotificationEmailCapability",
    ("/api/admin/v1/notifications/recipients", "get"): "PaginatedResponse_NotificationRecipientOption_",
    ("/api/v1/auth/login", "post"): "TokenResponse",
    ("/api/v1/auth/refresh", "post"): "TokenResponse",
    ("/api/v1/practice/questions", "get"): "PracticeQuestionsResponse",
    ("/api/v1/notifications", "get"): "PaginatedResponse_Notification_",
    ("/api/v1/notifications/unread-count", "get"): "NotificationUnreadCountResponse",
    ("/api/v1/notifications/read-all", "post"): "NotificationReadAllResponse",
    ("/api/v1/notifications/{notification_id}", "get"): "Notification",
    ("/api/v1/notifications/{notification_id}/read", "post"): "Notification",
    ("/api/v1/notifications/{notification_id}/unread", "post"): "Notification",
}


def _schema_name(operation: dict) -> str | None:
    responses = operation.get("responses") or {}
    success = responses.get("200") or responses.get("201")
    if not success:
        return None
    content = success.get("content") or {}
    json_content = content.get("application/json") or {}
    schema = json_content.get("schema") or {}
    ref = schema.get("$ref")
    return str(ref).rsplit("/", 1)[-1] if ref else None


def test_critical_frontend_operations_have_typed_success_contracts():
    schema = app.openapi()
    paths = schema["paths"]
    failures: list[str] = []
    for (path, method), expected_schema in CRITICAL_OPERATIONS.items():
        operation = (paths.get(path) or {}).get(method)
        if operation is None:
            failures.append(f"missing {method.upper()} {path}")
            continue
        actual_schema = _schema_name(operation)
        if actual_schema != expected_schema:
            failures.append(
                f"{method.upper()} {path}: expected {expected_schema}, got {actual_schema or 'untyped'}"
            )
    assert not failures, "\n" + "\n".join(failures)


def test_openapi_operation_ids_are_unique():
    schema = app.openapi()
    seen: dict[str, str] = {}
    duplicates: list[str] = []
    for path, path_item in schema["paths"].items():
        for method, operation in path_item.items():
            if method not in {"get", "post", "put", "patch", "delete", "options", "head"}:
                continue
            operation_id = operation.get("operationId")
            if not operation_id:
                continue
            location = f"{method.upper()} {path}"
            previous = seen.setdefault(operation_id, location)
            if previous != location:
                duplicates.append(f"{operation_id}: {previous} / {location}")
    assert not duplicates, "duplicate OpenAPI operationId(s):\n" + "\n".join(duplicates)


def test_ai_statistics_exposes_recorded_model_name_without_price_estimates():
    properties = app.openapi()["components"]["schemas"]["AdminAIStatsResponse"]["properties"]
    assert "model_name" in properties
    assert "estimated_cost" not in properties
    assert {"today_calls", "monthly_calls", "success_rate", "avg_latency_ms", "total_tokens", "daily_trends"} <= properties.keys()


def test_admin_app_user_contract_exposes_client_boundary_fields():
    schemas = app.openapi()["components"]["schemas"]
    item = schemas["AdminAppUserListItem"]["properties"]
    identity = schemas["AdminAppUserIdentitySummary"]["properties"]

    assert {
        "user_type",
        "registration_source",
        "last_active_client",
        "last_active_at",
        "identities",
    } <= item.keys()
    assert {"provider", "masked_subject", "verified", "created_at"} <= identity.keys()


def test_browser_email_start_requires_a_scalar_captcha_ticket():
    schema = app.openapi()["components"]["schemas"]["EmailOtpStartRequest"]

    assert {"email", "captcha_ticket"} <= set(schema["required"])


def test_answer_timing_is_optional_versioned_and_strictly_scoped_to_practice():
    schemas = app.openapi()["components"]["schemas"]
    assert "answer_timing" in schemas["AnswerSubmit"]["properties"]
    assert "answer_timing" not in schemas["AnswerSubmit"].get("required", [])
    timing = schemas["AnswerTiming"]
    assert timing["additionalProperties"] is False
    assert timing["properties"]["version"]["const"] == 1
    assert timing["properties"]["first_answered_at"]["format"] == "date-time"
    assert timing["properties"]["first_answer_seq"]["exclusiveMinimum"] == 0
    assert set(timing["properties"]["clock_status"]["enum"]) == {"client_reported", "clock_anomaly"}
