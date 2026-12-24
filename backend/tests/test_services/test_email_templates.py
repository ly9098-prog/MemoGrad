from html.parser import HTMLParser

import pytest

from app.core.config import settings
from app.services.email_delivery import _build_message, build_otp_email
from app.services.email_templates import EMAIL_LOGO_CID, EMAIL_LOGO_PATH
from app.services.notification_email_transport import build_notification_email


class EmailDocument(HTMLParser):
    def __init__(self, source: str) -> None:
        super().__init__()
        self.elements: list[tuple[str, dict[str, str | None]]] = []
        self.text: list[str] = []
        self.feed(source)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.elements.append((tag, dict(attrs)))

    def handle_data(self, data: str) -> None:
        self.text.append(data)


@pytest.mark.parametrize(
    "domain,prefix", [("user", "MemoGrad"), ("admin", "MemoGrad 管理员")]
)
@pytest.mark.parametrize(
    "purpose,title",
    [
        ("login", "登录验证码"),
        ("register", "注册验证码"),
        ("bind", "绑定邮箱验证码"),
        ("step_up", "安全验证验证码"),
        ("activate", "邮箱验证码"),
        ("recover", "密码恢复验证码"),
        ("unknown", "安全验证码"),
    ],
)
def test_otp_preserves_subject_purpose_and_domain(domain, prefix, purpose, title):
    subject, text, html = build_otp_email(domain, purpose, "024680")
    document = EmailDocument(html)

    assert subject == f"【{prefix}】{title}"
    assert title in text
    assert text.splitlines()[2] == "024680"
    assert document.text.count("024680") == 1
    assert "<h1" in html and f">{title}</h1>" in html
    assert (">管理员</span>" in html) is (domain == "admin")
    assert "请勿转发验证码。非本人操作，请忽略。" in text
    assert "请勿转发验证码。非本人操作，请忽略。" in html
    for removed in ("你的验证码", "LEARN", ">ADMIN<", "账号安全通知", "完成身份验证"):
        assert removed not in html


@pytest.mark.parametrize("expiry_seconds", [0, 60, 300, 900])
def test_otp_expiry_still_uses_runtime_configuration(monkeypatch, expiry_seconds):
    monkeypatch.setattr(settings, "OTP_EXPIRE_SEC", expiry_seconds)
    _, text, html = build_otp_email("user", "login", "024680")
    expiry = f"{max(1, expiry_seconds // 60)} 分钟内有效"

    assert expiry in text
    assert html.count(expiry) == 1


@pytest.mark.parametrize("kind", ["otp", "notification"])
def test_emails_share_a_self_contained_minimal_brand_frame(kind):
    _, _, html = (
        build_otp_email("user", "login", "024680")
        if kind == "otp"
        else build_notification_email("学习提醒", "回顾今天的错题。")
    )
    document = EmailDocument(html)
    tags = [tag for tag, _ in document.elements]
    tables = [attrs for tag, attrs in document.elements if tag == "table"]

    assert html.startswith('<!doctype html>\n<html lang="zh-CN">')
    assert tags.count("head") == tags.count("body") == tags.count("h1") == 1
    assert all(table.get("role") == "presentation" for table in tables)
    assert any(attrs.get("name") == "viewport" for _, attrs in document.elements)
    assert "max-width:600px" in html
    assert "#183e34" in html
    assert "border-radius:18px" in html
    assert not {"script", "link", "iframe", "form"}.intersection(tags)
    images = [attrs for tag, attrs in document.elements if tag == "img"]
    assert len(images) == 1
    assert images[0]["src"] == f"cid:{EMAIL_LOGO_CID}"
    assert images[0]["width"] == images[0]["height"] == "36"
    assert not any("href" in attrs for _, attrs in document.elements)
    for removed in ("gradient", "box-shadow", "animation", "@import"):
        assert removed not in html


@pytest.mark.parametrize("line_ending", ["\n", "\r\n", "\r"])
def test_notification_preserves_blank_lines_and_escapes_untrusted_text(line_ending):
    title = "<学习 & 复习>"
    body = line_ending.join(
        ["第一行", "", "<script>alert(1)</script> & 正文", "  缩进"]
    )
    subject, text, html = build_notification_email(title, body)

    assert subject == f"【MemoGrad】{title}"
    assert body in text
    document = EmailDocument(html)
    assert "&lt;script&gt;alert(1)&lt;/script&gt; &amp; 正文<br>  缩进" in html
    assert (
        len(
            [
                attrs
                for tag, attrs in document.elements
                if attrs.get("class") == "email-copy"
            ]
        )
        == 2
    )
    assert "第一行" in document.text
    assert "&lt;学习 &amp; 复习&gt;" in html
    assert "<script>" not in html
    assert "站内通知副本" not in text + html
    assert "已读状态" not in text + html
    assert html.count("请勿直接回复。") == 1


def test_notification_typography_remains_readable_without_embedded_styles():
    _, _, html = build_notification_email(
        "学习提醒", "第一段。\n单次换行。\n\n第二段。"
    )
    document = EmailDocument(html)
    paragraphs = [
        attrs for tag, attrs in document.elements if attrs.get("class") == "email-copy"
    ]

    assert len(paragraphs) == 2
    assert all("font-size:17px" in attrs["style"] for attrs in paragraphs)
    assert all("line-height:30px" in attrs["style"] for attrs in paragraphs)
    assert all("color:#2b4238" in attrs["style"] for attrs in paragraphs)
    assert "padding:0 0 20px" in paragraphs[0]["style"]
    assert "font-size:18px !important" in html
    assert "font-size:28px !important" in html
    assert "第一段。<br>单次换行。" in html
    assert "WenQuanYi Zen Hei" in html


def test_otp_html_escapes_code_without_altering_plain_text():
    code = '<img src="https://example.test/pixel">&'
    _, text, html = build_otp_email("user", "login", code)

    assert code in text
    assert code not in html
    assert "&lt;img" in html
    assert [
        attrs["src"] for tag, attrs in EmailDocument(html).elements if tag == "img"
    ] == [f"cid:{EMAIL_LOGO_CID}"]


@pytest.mark.parametrize("kind", ["otp", "notification"])
def test_mime_contains_matching_plain_text_and_html(monkeypatch, kind):
    monkeypatch.setattr(settings, "SMTP_FROM_NAME", "MemoGrad")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "memo@example.test")
    subject, text, html = (
        build_otp_email("user", "login", "024680")
        if kind == "otp"
        else build_notification_email("学习提醒", "第一行\n第二行")
    )
    message = _build_message("reader@example.test", subject, text, html)

    assert message.get_content_type() == "multipart/alternative"
    assert str(message["Subject"]) == subject
    assert str(message["To"]) == "reader@example.test"
    assert (
        message.get_body(preferencelist=("plain",)).get_content().rstrip()
        == text.rstrip()
    )
    assert (
        message.get_body(preferencelist=("html",)).get_content().rstrip()
        == html.rstrip()
    )
    images = [part for part in message.walk() if part.get_content_type() == "image/png"]
    assert len(images) == 1
    assert images[0]["Content-ID"] == f"<{EMAIL_LOGO_CID}>"
    assert images[0].get_content_disposition() == "inline"
    assert images[0].get_payload(decode=True) == EMAIL_LOGO_PATH.read_bytes()


def test_plain_and_unbranded_html_do_not_attach_a_logo():
    for html in (None, "<p>Example</p>"):
        message = _build_message("reader@example.test", "Example", "Example", html)
        assert not any(
            part.get_content_maintype() == "image" for part in message.walk()
        )
