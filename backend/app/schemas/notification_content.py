"""Structured rich-text blocks for notification bodies.

Notifications store a canonical list of blocks so Web, the mini program and
email render identical content without executing arbitrary HTML. Plain text is
derived from the blocks and kept in ``notifications.body`` for summaries,
legacy clients and the plain-text email alternative.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from typing import Annotated, Literal, Union
from urllib.parse import urlsplit

from pydantic import BaseModel as PydanticBaseModel
from pydantic import ConfigDict, Field, TypeAdapter, ValidationError

MAX_CONTENT_BLOCKS = 40
MAX_IMAGES = 12
MAX_LIST_ITEMS = 40
MAX_SPANS_PER_BLOCK = 200
MAX_SPAN_TEXT_LENGTH = 5000
MAX_BODY_LENGTH = 5000
MAX_IMAGE_URL_LENGTH = 1024
MAX_IMAGE_ALT_LENGTH = 160

NotificationMark = Literal["bold", "italic", "underline", "strike"]


class NotificationSpan(PydanticBaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(max_length=MAX_SPAN_TEXT_LENGTH)
    marks: list[NotificationMark] = Field(default_factory=list)


class NotificationParagraphBlock(PydanticBaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["paragraph"]
    spans: list[NotificationSpan] = Field(default_factory=list)


class NotificationHeadingBlock(PydanticBaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["heading"]
    level: Literal[2, 3] = 2
    spans: list[NotificationSpan] = Field(default_factory=list)


class NotificationQuoteBlock(PydanticBaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["quote"]
    spans: list[NotificationSpan] = Field(default_factory=list)


class NotificationListBlock(PydanticBaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["list"]
    ordered: bool = False
    items: list[list[NotificationSpan]] = Field(default_factory=list)


class NotificationImageBlock(PydanticBaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["image"]
    url: str
    alt: str = ""


NotificationBlock = Annotated[
    Union[
        NotificationParagraphBlock,
        NotificationHeadingBlock,
        NotificationQuoteBlock,
        NotificationListBlock,
        NotificationImageBlock,
    ],
    Field(discriminator="type"),
]

_CONTENT_ADAPTER = TypeAdapter(list[NotificationBlock])


def _is_safe_http_url(value: str) -> bool:
    if not value or len(value) > MAX_IMAGE_URL_LENGTH:
        return False
    if any(character.isspace() or ord(character) < 32 for character in value):
        return False
    try:
        parsed = urlsplit(value)
    except ValueError:
        return False
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


def _normalize_marks(marks: Sequence[str]) -> list[NotificationMark]:
    canonical: list[NotificationMark] = []
    for mark in marks:
        if mark in {"bold", "italic", "underline", "strike"} and mark not in canonical:
            canonical.append(mark)  # type: ignore[arg-type]
    return canonical


def _normalize_spans(spans: Sequence[NotificationSpan]) -> list[NotificationSpan]:
    normalized: list[NotificationSpan] = []
    for span in spans:
        text = span.text.replace("\r\n", "\n").replace("\r", "\n")
        if not text:
            continue
        marks = _normalize_marks(span.marks)
        if normalized and normalized[-1].marks == marks:
            merged = normalized[-1].text + text
            if len(merged) <= MAX_SPAN_TEXT_LENGTH:
                normalized[-1] = NotificationSpan(text=merged, marks=marks)
                continue
        normalized.append(NotificationSpan(text=text, marks=marks))
    if len(normalized) > MAX_SPANS_PER_BLOCK:
        raise ValueError("正文格式过于复杂，请减少同一段落中的格式切换")
    return normalized


def _spans_text(spans: Sequence[NotificationSpan]) -> str:
    return "".join(span.text for span in spans)


def normalize_notification_content(
    blocks: Sequence[NotificationBlock],
) -> list[NotificationBlock]:
    """Trim empty blocks, deduplicate marks and enforce storage limits."""
    if not blocks:
        raise ValueError("通知正文不能为空")
    normalized: list[NotificationBlock] = []
    image_count = 0
    for block in blocks:
        if isinstance(block, NotificationParagraphBlock):
            spans = _normalize_spans(block.spans)
            if _spans_text(spans).strip():
                normalized.append(block.model_copy(update={"spans": spans}))
            continue
        if isinstance(block, NotificationHeadingBlock):
            spans = _normalize_spans(block.spans)
            if _spans_text(spans).strip():
                normalized.append(block.model_copy(update={"spans": spans}))
            continue
        if isinstance(block, NotificationQuoteBlock):
            spans = _normalize_spans(block.spans)
            if _spans_text(spans).strip():
                normalized.append(block.model_copy(update={"spans": spans}))
            continue
        if isinstance(block, NotificationListBlock):
            if len(block.items) > MAX_LIST_ITEMS:
                raise ValueError(f"列表最多包含{MAX_LIST_ITEMS}项")
            items = []
            for item in block.items:
                spans = _normalize_spans(item)
                if _spans_text(spans).strip():
                    items.append(spans)
            if items:
                normalized.append(block.model_copy(update={"items": items}))
            continue
        if isinstance(block, NotificationImageBlock):
            image_count += 1
            url = block.url.strip()
            if not _is_safe_http_url(url):
                raise ValueError("图片地址必须是有效的 HTTP 或 HTTPS 链接")
            alt = block.alt.strip()
            if len(alt) > MAX_IMAGE_ALT_LENGTH:
                raise ValueError(f"图片描述不能超过{MAX_IMAGE_ALT_LENGTH}个字符")
            normalized.append(block.model_copy(update={"url": url, "alt": alt}))
    if not normalized:
        raise ValueError("通知正文不能为空")
    if len(normalized) > MAX_CONTENT_BLOCKS:
        raise ValueError(f"通知正文最多包含{MAX_CONTENT_BLOCKS}个段落或图片")
    if image_count > MAX_IMAGES:
        raise ValueError(f"通知正文最多包含{MAX_IMAGES}张图片")
    body = content_to_plain_text(normalized)
    if not body:
        raise ValueError("通知正文不能为空")
    if len(body) > MAX_BODY_LENGTH:
        raise ValueError(f"正文不能超过{MAX_BODY_LENGTH}个字符")
    return normalized


def content_to_plain_text(blocks: Sequence[NotificationBlock]) -> str:
    """Derive the stored plain-text body and plain-text email copy.

    Image blocks are represented as ``[图片]`` so summaries and plain-text mail
    remain meaningful for image-only notifications.
    """
    parts: list[str] = []
    for block in blocks:
        if isinstance(block, NotificationImageBlock):
            parts.append("[图片]")
            continue
        if isinstance(block, NotificationListBlock):
            lines = [
                _spans_text(item).strip()
                for item in block.items
                if _spans_text(item).strip()
            ]
            if lines:
                parts.append("\n".join(lines))
            continue
        text = _spans_text(block.spans).strip()
        if text:
            parts.append(text)
    return "\n\n".join(parts)


def content_to_json(blocks: Sequence[NotificationBlock] | None) -> str | None:
    if not blocks:
        return None
    payload = [
        block.model_dump(exclude_none=True)
        for block in blocks
    ]
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def load_notification_content(raw: str | None) -> list[NotificationBlock] | None:
    if not raw:
        return None
    try:
        data = json.loads(raw)
        if not isinstance(data, list):
            return None
        blocks = _CONTENT_ADAPTER.validate_python(data)
    except (ValueError, ValidationError, TypeError):
        return None
    return list(blocks) if blocks else None


def normalize_content_payload(value: object) -> list[NotificationBlock] | None:
    if value is None:
        return None
    if not isinstance(value, list):
        raise ValueError("通知正文格式无效")
    try:
        blocks = _CONTENT_ADAPTER.validate_python(value)
    except ValidationError as error:
        raise ValueError("通知正文格式无效") from error
    return normalize_notification_content(blocks)
