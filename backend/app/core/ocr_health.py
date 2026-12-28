"""Remote PaddleX diagnostic URL construction without runtime imports."""

from urllib.parse import urlsplit, urlunsplit


def derive_health_url(ocr_url: str) -> str:
    if not ocr_url:
        return ""
    try:
        parsed = urlsplit(ocr_url)
        return urlunsplit(parsed._replace(path="/openapi.json", query="", fragment=""))
    except ValueError:
        return ""
