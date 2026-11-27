"""Keep WeChat's query-string credentials out of HTTPX request logs."""

import logging
import re

_WECHAT_CREDENTIAL_URL = re.compile(
    r"(https://api\.weixin\.qq\.com/sns/(?:oauth2/access_token|jscode2session))\?[^\s\"']+"
)


def redact_wechat_telemetry(value):
    """Scrub provider URLs in HTTP breadcrumbs, exceptions and trace spans."""
    if isinstance(value, dict):
        for key, item in value.items():
            value[key] = redact_wechat_telemetry(item)
    elif isinstance(value, list):
        for index, item in enumerate(value):
            value[index] = redact_wechat_telemetry(item)
    elif isinstance(value, str):
        return _WECHAT_CREDENTIAL_URL.sub(r"\1?[REDACTED]", value)
    return value


class _WechatQueryFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        redacted = redact_wechat_telemetry(message)
        if redacted != message:
            record.msg, record.args = redacted, ()
        return True


def install_wechat_http_redaction() -> None:
    logger = logging.getLogger("httpx")
    if not any(isinstance(item, _WechatQueryFilter) for item in logger.filters):
        logger.addFilter(_WechatQueryFilter())
