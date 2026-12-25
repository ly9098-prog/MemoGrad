import asyncio
import smtplib

from app.services.email_delivery import _build_message, _send_message
from app.services.email_templates import render_notification_email
from app.services.notification_email_service import email_capability


class NotificationEmailError(RuntimeError):
    def __init__(self, *, retryable: bool, uncertain: bool = False) -> None:
        super().__init__("邮件发送结果不确定" if uncertain else "邮件服务暂时拒绝发送")
        self.retryable = retryable
        self.uncertain = uncertain


def build_notification_email(title: str, body: str, content=None) -> tuple[str, str, str]:
    subject = "【MemoGrad】" + title.replace("\r", " ").replace("\n", " ")
    text = f"{title}\n\n{body}\n\n请勿直接回复。"
    html = render_notification_email(title=title, body=body, content=content)
    return subject, text, html


async def send_notification_email(
    email: str, title: str, body: str, delivery_id: int, content=None
) -> None:
    if not email_capability()["enabled"]:
        raise NotificationEmailError(retryable=True)
    subject, text, html = build_notification_email(title, body, content)
    message = _build_message(email, subject, text, html)
    domain = message["From"].addresses[0].domain
    message["Message-ID"] = f"<notification-{delivery_id}@{domain}>"
    try:
        await asyncio.to_thread(_send_message, message)
    except (
        smtplib.SMTPConnectError,
        smtplib.SMTPHeloError,
        smtplib.SMTPAuthenticationError,
        smtplib.SMTPSenderRefused,
        smtplib.SMTPDataError,
    ) as error:
        raise NotificationEmailError(retryable=400 <= error.smtp_code < 500) from error
    except smtplib.SMTPRecipientsRefused as error:
        retryable = all(
            400 <= response[0] < 500 for response in error.recipients.values()
        )
        raise NotificationEmailError(retryable=retryable) from error
    except (OSError, smtplib.SMTPException, TimeoutError) as error:
        raise NotificationEmailError(retryable=False, uncertain=True) from error
