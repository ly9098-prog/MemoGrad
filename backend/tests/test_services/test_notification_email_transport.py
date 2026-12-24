import smtplib
from unittest.mock import Mock

import pytest

from app.core.config import settings
from app.services import notification_email_transport as transport


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "error,retryable,uncertain",
    [
        (smtplib.SMTPConnectError(421, b"try later"), True, False),
        (smtplib.SMTPDataError(451, b"not accepted"), True, False),
        (smtplib.SMTPDataError(554, b"rejected"), False, False),
        (
            smtplib.SMTPRecipientsRefused(
                {"recipient@example.test": (450, b"try later")}
            ),
            True,
            False,
        ),
        (
            smtplib.SMTPResponseException(421, b"quit failed after acceptance"),
            False,
            True,
        ),
        (smtplib.SMTPServerDisconnected("connection lost"), False, True),
        (TimeoutError(), False, True),
    ],
)
async def test_transport_distinguishes_negative_ack_from_ambiguous_delivery(
    monkeypatch, error, retryable, uncertain
):
    monkeypatch.setattr(settings, "NOTIFICATION_EMAIL_ENABLED", True)
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.test")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "notification@example.test")
    monkeypatch.setattr(settings, "SMTP_USE_SSL", True)
    sender = Mock(side_effect=error)
    monkeypatch.setattr(transport, "_send_message", sender)
    with pytest.raises(transport.NotificationEmailError) as caught:
        await transport.send_notification_email(
            "recipient@example.test", "标题", "正文", 13
        )
    assert caught.value.retryable is retryable
    assert caught.value.uncertain is uncertain
    message = sender.call_args.args[0]
    assert message["Message-ID"] == "<notification-13@example.test>"
    assert message.get_content_type() == "multipart/alternative"
    assert message["To"] == "recipient@example.test"


def test_notification_email_requires_tls_and_an_independent_opt_in(monkeypatch):
    from app.services.notification_email_service import email_capability

    monkeypatch.setattr(settings, "AUTH_EMAIL_ENABLED", True)
    monkeypatch.setattr(settings, "NOTIFICATION_EMAIL_ENABLED", False)
    assert email_capability()["enabled"] is False
    monkeypatch.setattr(settings, "NOTIFICATION_EMAIL_ENABLED", True)
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.test")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "notification@example.test")
    monkeypatch.setattr(settings, "SMTP_USE_SSL", False)
    monkeypatch.setattr(settings, "SMTP_USE_STARTTLS", False)
    assert email_capability()["enabled"] is False
