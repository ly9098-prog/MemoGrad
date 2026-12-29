"""Public HTTP error codes, status mapping and safe correlation envelope."""

from fastapi import Request

from app.core.error_codes import ErrorCode

_PUBLIC_HTTP_MESSAGES: dict[int, str] = {
    400: "请求参数有误，请检查后重试",
    401: "登录状态已失效，请重新登录",
    403: "没有权限执行此操作",
    404: "请求的资源不存在",
    405: "请求方式不支持",
    409: "当前数据状态已变化，请刷新后重试",
    413: "上传内容过大，请调整后重试",
    415: "不支持的内容类型",
    422: "提交内容校验未通过，请检查后重试",
    429: "请求过于频繁，请稍后重试",
    500: "服务器内部错误，请稍后重试",
    502: "服务暂时不可用，请稍后重试",
    503: "服务暂时不可用，请稍后重试",
    504: "服务响应超时，请稍后重试",
}

_PUBLIC_ACCOUNT_MESSAGES = {
    "WECHAT_LOGIN_CODE_INVALID": "微信登录凭证已失效，请重新点击微信登录",
    "WECHAT_LOGIN_UNAVAILABLE": "微信登录服务暂不可用，请稍后重新点击登录",
    "REGISTRATION_CONSENT_REQUIRED": "请先阅读并同意用户协议和隐私政策",
    "REGISTRATION_CONSENT_OUTDATED": "协议版本不一致，请更新客户端后重新阅读并同意；仍无法登录请联系支持",
    "ACCOUNT_CLIENT_UPDATE_REQUIRED": "请更新小程序并阅读新的账号合并说明后再确认",
    "ACCOUNT_SYNC_PENDING": "学习记录正在同步，请稍后再关联",
    "ACCOUNT_ACTIVITY_IN_PROGRESS": "Web 有未结束的练习、考试或计时，请先完成或结束后再关联",
    "ACCOUNT_DIAGNOSIS_IN_PROGRESS": "账号的 AI 诊断正在生成，请完成后再关联",
    "ACCOUNT_DATA_UNSUPPORTED": "Web 账号有暂不支持迁移的数据或任务，请保留原账号并联系支持",
    "ACCOUNT_WECHAT_CONFLICT": "Web 账号已有关联的微信或其他暂不支持迁移的登录身份，请核对账号",
    "ACCOUNT_NICKNAME_CHANGED": "昵称已变化，请重新核对账号并选择昵称",
    "ACCOUNT_REMERGE_FORBIDDEN": "此账号已有小程序学习归属，不能将历史记录迁往其他微信。请保留当前账号或联系支持",
    "ACCOUNT_IDENTITY_CONFLICT": "两端已有同类登录方式，请先在 Web 核对并处理重复的登录方式，再重新关联",
    "ACCOUNT_SETTINGS_CONFLICT": "两端都已有学习偏好或计时设置，暂不能自动合并，请保留两端记录并联系支持",
    "ACCOUNT_LEARNING_STATE_CONFLICT": "两端存在重叠的题目状态或学习档案，暂不能自动合并，已有记录未作更改",
    "ACCOUNT_MERGE_CONFLICT": "账号存在暂不能迁移的数据、进行中任务或状态冲突，请结束任务后重试，仍失败请联系支持",
    "WECHAT_IDENTITY_DETACHED": "此微信登录方式已解除，原学习记录仍在原账号。请通过 Web 登录原账号，或确认创建新的空账号",
}


def _public_http_message(status_code: int) -> str:
    if status_code in _PUBLIC_HTTP_MESSAGES:
        return _PUBLIC_HTTP_MESSAGES[status_code]
    if status_code >= 500:
        return "服务暂时不可用，请稍后重试"
    if status_code >= 400:
        return "请求失败，请检查后重试"
    return "请求失败，请稍后重试"


def _extract_public_error_code(detail: object, status_code: int) -> str:
    """Keep a stable machine-readable code without exposing backend text."""
    import re

    value: object | None = None
    if isinstance(detail, dict):
        value = detail.get("error_code") or detail.get("code")
        if value is None and isinstance(detail.get("detail"), dict):
            nested = detail["detail"]
            value = nested.get("error_code") or nested.get("code")
    elif isinstance(detail, str):
        value = detail

    if isinstance(value, str) and re.fullmatch(r"[A-Z][A-Z0-9_]{2,63}", value):
        return value
    return f"HTTP_{status_code}"


def _request_error_ids(request: Request) -> tuple[str, str]:
    try:
        from app.core.log_context import get_log_context

        context = get_log_context()
    except Exception:
        context = {}
    request_id = str(
        getattr(request.state, "request_id", None)
        or context.get("request_id")
        or request.headers.get("x-request-id")
        or ""
    )
    trace_id = str(
        getattr(request.state, "trace_id", None)
        or context.get("trace_id")
        or request.headers.get("x-trace-id")
        or ""
    )
    return request_id, trace_id


def _public_error_content(
    request: Request,
    *,
    status_code: int,
    code: str,
    retryable: bool = False,
    message: str | None = None,
    details: dict[str, object] | None = None,
) -> dict:
    request_id, trace_id = _request_error_ids(request)
    error: dict[str, object] = {
        "code": code,
        "message": message
        or _PUBLIC_ACCOUNT_MESSAGES.get(code)
        or _public_http_message(status_code),
        "retryable": retryable,
    }
    if details:
        error["details"] = details
    if request_id:
        error["request_id"] = request_id
    if trace_id:
        error["trace_id"] = trace_id
    return {"error": error}


_API_ERROR_STATUS_GROUPS: dict[int, set[ErrorCode]] = {
    401: {
        ErrorCode.WECHAT_LOGIN_CODE_INVALID,
    },
    503: {
        ErrorCode.QUEUE_UNAVAILABLE,
        ErrorCode.DB_UNAVAILABLE,
        ErrorCode.STAGING_UNAVAILABLE,
        ErrorCode.OCR_PROVIDER_ERROR,
        ErrorCode.AI_PROVIDER_UNAVAILABLE,
        ErrorCode.AI_USER_POLICY_UNAVAILABLE,
        ErrorCode.RESOURCE_MEMORY_LOW,
        ErrorCode.RESOURCE_DISK_LOW,
        ErrorCode.WECHAT_LOGIN_UNAVAILABLE,
    },
    429: {
        ErrorCode.QUEUE_FULL,
        ErrorCode.RESOURCE_QUEUE_FULL,
        ErrorCode.OCR_RATE_LIMIT,
        ErrorCode.AI_RATE_LIMIT,
        ErrorCode.AI_OVERLOADED,
        ErrorCode.AI_ADMIN_QUOTA_EXHAUSTED,
        ErrorCode.RESOURCE_DB_POOL_BUSY,
    },
    409: {
        ErrorCode.DB_CONFLICT,
        ErrorCode.TASK_FENCING_REJECTED,
        ErrorCode.TASK_LEASE_LOST,
        ErrorCode.TASK_CANCELLED,
    },
    404: {
        ErrorCode.TASK_NOT_FOUND,
        ErrorCode.STAGING_OBJECT_MISSING,
    },
    422: {
        ErrorCode.REVIEW_REQUIRED,
        ErrorCode.VALIDATION_ERROR,
    },
    504: {
        ErrorCode.OCR_TIMEOUT,
        ErrorCode.AI_TIMEOUT,
        ErrorCode.PIPELINE_TIMEOUT,
    },
    403: {
        ErrorCode.AI_PARSE_DISABLED,
    },
}


def _api_error_status(code: ErrorCode) -> int:
    for status_code, codes in _API_ERROR_STATUS_GROUPS.items():
        if code in codes:
            return status_code
    return 500
