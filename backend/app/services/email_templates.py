from __future__ import annotations

import re
from collections.abc import Sequence
from html import escape
from pathlib import Path

from app.schemas.notification_content import NotificationBlock

EMAIL_LOGO_CID = "memograd-mark.inline"
EMAIL_LOGO_PATH = (
    Path(__file__).resolve().parent.parent / "assets" / "email" / "memograd-mark.png"
)

_FONT_FAMILY = (
    "-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC',"
    "'Hiragino Sans GB','Microsoft YaHei','Noto Sans CJK SC',"
    "'WenQuanYi Zen Hei',sans-serif"
)


def render_email_frame(
    *, title: str, content: str, footer: str, context: str = ""
) -> str:
    context_html = (
        '<span style="display:inline-block;padding:5px 10px;border-radius:6px;'
        "background-color:#edf5ef;font-size:13px;line-height:20px;"
        f'font-weight:500;color:#426555;">{escape(context)}</span>'
        if context
        else ""
    )
    return f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>{escape(title)}</title>
<style>
@media only screen and (min-width:480px) {{
  .email-inset {{padding-left:36px !important;padding-right:36px !important;}}
  .email-title {{font-size:28px !important;line-height:40px !important;}}
  .email-copy {{font-size:18px !important;line-height:32px !important;}}
  .email-code {{font-size:40px !important;letter-spacing:8px !important;}}
}}
</style>
</head>
<body style="margin:0;padding:0;background-color:#f0f4f2;color:#172e26;font-family:{_FONT_FAMILY};-webkit-text-size-adjust:100%;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f0f4f2" style="width:100%;table-layout:fixed;background-color:#f0f4f2;">
<tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="width:100%;max-width:600px;table-layout:fixed;border:1px solid #e0e9e3;border-radius:18px;background-color:#ffffff;">
<tr><td class="email-inset" style="padding:28px 22px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="44" valign="middle"><img src="cid:{EMAIL_LOGO_CID}" width="36" height="36" alt="" style="display:block;width:36px;height:36px;border:0;border-radius:9px;"></td>
<td valign="middle" style="font-size:20px;line-height:28px;font-weight:650;letter-spacing:-0.5px;color:#183e34;">MemoGrad</td>
<td align="right" valign="middle">{context_html}</td>
</tr></table>
</td></tr>
<tr><td class="email-inset" style="padding:32px 22px 0;">
<h1 class="email-title" style="margin:0;font-size:25px;line-height:36px;font-weight:650;color:#172e26;overflow-wrap:anywhere;word-break:break-word;">{escape(title)}</h1>
</td></tr>
<tr><td class="email-inset" style="padding:24px 22px 32px;">{content}</td></tr>
<tr><td class="email-inset" style="padding:0 22px 26px;">
<p style="margin:0;padding-top:20px;border-top:1px solid #e7ede9;font-size:14px;line-height:24px;color:#52685e;">{escape(footer)}</p>
</td></tr>
</table>
</td></tr></table>
</body>
</html>"""


def render_otp_email(
    *, title: str, code: str, expiry_minutes: int, is_admin: bool
) -> str:
    content = f"""<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f1f7f3" style="width:100%;table-layout:fixed;border:1px solid #dceadf;border-radius:12px;background-color:#f1f7f3;">
<tr><td class="email-code" align="center" dir="ltr" style="padding:24px 6px 12px;font-family:Consolas,'Liberation Mono',Menlo,monospace;font-size:36px;line-height:48px;font-weight:600;letter-spacing:5px;color:#183e34;">{escape(code)}</td></tr>
<tr><td align="center" style="padding:0 8px 22px;font-size:14px;line-height:24px;color:#426555;">{expiry_minutes} 分钟内有效</td></tr>
</table>"""
    return render_email_frame(
        title=title,
        content=content,
        footer="请勿转发验证码。非本人操作，请忽略。",
        context="管理员" if is_admin else "",
    )


def _render_span(span) -> str:
    rendered = escape(span.text).replace("\n", "<br>")
    if "strike" in span.marks:
        rendered = f"<s>{rendered}</s>"
    if "underline" in span.marks:
        rendered = f"<u>{rendered}</u>"
    if "italic" in span.marks:
        rendered = f"<em>{rendered}</em>"
    if "bold" in span.marks:
        rendered = f"<strong>{rendered}</strong>"
    return rendered


def _render_spans(spans) -> str:
    return "".join(_render_span(span) for span in spans)


def _render_rich_block(block: NotificationBlock, *, last: bool) -> str:
    gap = "0" if last else "20px"
    if block.type == "image":
        url = escape(block.url, quote=True)
        alt = escape(block.alt or "通知图片", quote=True)
        return (
            f'<img src="{url}" alt="{alt}" style="display:block;width:100%;'
            f"max-width:552px;height:auto;margin:0 0 {gap};border-radius:12px;"
            'border:1px solid #e0e9e3;">'
        )
    if block.type == "heading":
        size, line_height = (21, 32) if block.level == 2 else (18, 28)
        return (
            f'<h2 style="margin:0 0 {gap};font-size:{size}px;'
            f"line-height:{line_height}px;font-weight:650;color:#172e26;"
            f'overflow-wrap:anywhere;">{_render_spans(block.spans)}</h2>'
        )
    if block.type == "quote":
        return (
            f'<blockquote style="margin:0 0 {gap};padding:2px 0 2px 16px;'
            "border-left:3px solid #b7d1c4;color:#426555;font-size:17px;"
            f'line-height:30px;overflow-wrap:anywhere;">'
            f"{_render_spans(block.spans)}</blockquote>"
        )
    if block.type == "list":
        tag = "ol" if block.ordered else "ul"
        items = "".join(
            '<li style="margin:0 0 6px;padding-left:2px;">'
            f"{_render_spans(item)}</li>"
            for item in block.items
        )
        return (
            f'<{tag} style="margin:0 0 {gap};padding-left:22px;color:#2b4238;'
            f'font-size:17px;line-height:30px;overflow-wrap:anywhere;">'
            f"{items}</{tag}>"
        )
    return (
        f'<p class="email-copy" style="margin:0 0 {gap};padding:0;font-size:17px;'
        "line-height:30px;color:#2b4238;white-space:pre-wrap;"
        f'overflow-wrap:anywhere;word-break:break-word;">'
        f"{_render_spans(block.spans)}</p>"
    )


def render_notification_email(
    *, title: str, body: str, content: Sequence[NotificationBlock] | None = None
) -> str:
    blocks = list(content) if content else []
    if blocks:
        content_html = "".join(
            _render_rich_block(block, last=index == len(blocks) - 1)
            for index, block in enumerate(blocks)
        )
        return render_email_frame(
            title=title,
            content=content_html,
            footer="请勿直接回复。",
            context="消息通知",
        )
    body_html = escape(body).replace("\r\n", "\n").replace("\r", "\n")
    paragraphs = re.split(r"\n[ \t]*\n", body_html)
    content = "".join(
        '<p class="email-copy" style="margin:0;'
        f"padding:0 0 {'20px' if index < len(paragraphs) - 1 else '0'};"
        "font-size:17px;line-height:30px;color:#2b4238;"
        'white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;">'
        + paragraph.replace("\n", "<br>")
        + "</p>"
        for index, paragraph in enumerate(paragraphs)
    )
    return render_email_frame(
        title=title,
        content=content,
        footer="请勿直接回复。",
        context="消息通知",
    )
