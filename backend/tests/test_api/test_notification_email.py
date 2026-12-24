import asyncio
from datetime import timedelta
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import func, select

from app.core.config import settings
from app.core.time_utils import utcnow
from app.models.notification import (
    Notification,
    NotificationEmailDelivery,
    NotificationReadReceipt,
)
from app.models.user_auth import UserAuthIdentity
from app.services import notification_email_worker as worker
from app.services.notification_email_transport import (
    NotificationEmailError,
    build_notification_email,
)
from tests.test_api.test_notifications import admin_auth, payload, send, user_auth
from tests.test_api.test_notifications import env as env


@pytest.fixture(autouse=True)
def configured_mail(monkeypatch):
    monkeypatch.setattr(settings, "NOTIFICATION_EMAIL_ENABLED", True)
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.test")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "notifications@example.test")
    monkeypatch.setattr(settings, "SMTP_USE_SSL", True)
    monkeypatch.setattr(worker, "send_notification_email", AsyncMock())


async def deliveries(env):
    async with env["factory"]() as db:
        return list(
            (
                await db.scalars(
                    select(NotificationEmailDelivery).order_by(
                        NotificationEmailDelivery.id
                    )
                )
            ).all()
        )


@pytest.mark.asyncio
async def test_mail_preview_snapshot_and_idempotent_send(env):
    request = payload(send_email=True)
    client = env["client"]
    preview = await client.post(
        "/api/admin/v1/notifications/preview",
        json=request,
        headers=admin_auth(env, "sender"),
    )
    assert preview.json() == {"recipient_count": 3, "email_recipient_count": 1}
    first = await send(env, request)
    assert first.status_code == 200
    assert first.json()["email_recipient_count"] == 1
    assert first.json()["email_delivery"] == {"pending": 1}
    assert (await send(env, request)).json()["id"] == first.json()["id"]
    changed = await send(env, {**request, "send_email": False})
    assert changed.status_code == 409
    assert len(await deliveries(env)) == 1
    worker.send_notification_email.assert_not_awaited()
    async with env["factory"]() as db:
        db.add(
            UserAuthIdentity(
                user_id=env["users"]["new"].id,
                provider="email",
                namespace="user",
                subject="later@example.test",
                verified_at=utcnow(),
            )
        )
        await db.commit()
    assert len(await deliveries(env)) == 1


@pytest.mark.asyncio
async def test_mail_is_optional_and_excludes_unverified_targeted_and_admin_addresses(
    env,
):
    await send(env, payload())
    assert await deliveries(env) == []
    async with env["factory"]() as db:
        db.add(
            UserAuthIdentity(
                user_id=env["users"]["active2"].id,
                provider="email",
                namespace="user",
                subject="unverified@example.test",
            )
        )
        db.add(
            UserAuthIdentity(
                user_id=env["users"]["banned"].id,
                provider="email",
                namespace="user",
                subject="banned@example.test",
                verified_at=utcnow(),
            )
        )
        await db.commit()
    result = await send(
        env, payload("selected", [env["users"]["active2"].id], send_email=True)
    )
    assert result.status_code == 200
    assert result.json()["email_recipient_count"] == 0
    assert await deliveries(env) == []


@pytest.mark.asyncio
async def test_disabled_channel_and_capability_permissions(env, monkeypatch):
    client = env["client"]
    route = "/api/admin/v1/notifications/email-capability"
    assert (
        await client.get(route, headers=admin_auth(env, "reader"))
    ).status_code == 403
    assert (await client.get(route, headers=admin_auth(env, "sender"))).json()[
        "enabled"
    ] is True
    monkeypatch.setattr(settings, "NOTIFICATION_EMAIL_ENABLED", False)
    assert (await client.get(route, headers=admin_auth(env, "sender"))).json()[
        "enabled"
    ] is False
    assert (await send(env, payload(send_email=True))).status_code == 422
    assert (await send(env, payload())).status_code == 200
    assert await deliveries(env) == []


@pytest.mark.asyncio
async def test_delivery_is_separate_from_station_read_and_cannot_repeat(env):
    sent = (await send(env, payload(send_email=True))).json()
    first = await worker.process_email_batch(env["factory"], pause=0)
    assert first == {"sent": 1}
    assert await worker.process_email_batch(env["factory"], pause=0) == {}
    worker.send_notification_email.assert_awaited_once()
    detail = await env["client"].get(
        f"/api/v1/notifications/{sent['id']}", headers=user_auth(env, "active1")
    )
    assert detail.json()["is_read"] is False
    async with env["factory"]() as db:
        assert (
            await db.scalar(select(func.count()).select_from(NotificationReadReceipt))
            == 0
        )
    history = await env["client"].get(
        f"/api/admin/v1/notifications/{sent['id']}", headers=admin_auth(env, "reader")
    )
    assert history.json()["email_delivery"] == {"sent": 1}


@pytest.mark.asyncio
async def test_two_executors_cannot_claim_the_same_delivery(env):
    await send(env, payload(send_email=True))
    outcomes = await asyncio.gather(
        worker.process_email_batch(env["factory"], pause=0),
        worker.process_email_batch(env["factory"], pause=0),
    )
    assert sum(outcome.get("sent", 0) for outcome in outcomes) == 1
    worker.send_notification_email.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize("change", ["email", "banned", "merged", "unverified"])
async def test_delivery_rechecks_account_and_verified_email(env, change):
    await send(env, payload(send_email=True))
    async with env["factory"]() as db:
        from app.models.user import User

        identity = await db.scalar(
            select(UserAuthIdentity).where(UserAuthIdentity.provider == "email")
        )
        if change == "email":
            identity.subject = "changed@example.test"
        elif change == "unverified":
            identity.verified_at = None
        else:
            user = await db.get(User, identity.user_id)
            if change == "banned":
                user.is_banned = True
            else:
                user.lifecycle_status = "merged"
        await db.commit()
    assert await worker.process_email_batch(env["factory"], pause=0) == {"skipped": 1}
    worker.send_notification_email.assert_not_awaited()


@pytest.mark.asyncio
async def test_safe_retry_is_bounded_and_backed_off_without_hiding_station_message(env):
    sent = (await send(env, payload(send_email=True))).json()
    worker.send_notification_email.side_effect = NotificationEmailError(retryable=True)
    for attempt in range(1, 4):
        assert await worker.process_email_batch(env["factory"], pause=0) == {
            "pending" if attempt < 3 else "failed": 1
        }
        assert await worker.process_email_batch(env["factory"], pause=0) == {}
        async with env["factory"]() as db:
            delivery = await db.get(
                NotificationEmailDelivery, (await deliveries(env))[0].id
            )
            assert delivery.attempts == attempt
            delivery.next_attempt_at = utcnow() - timedelta(seconds=1)
            await db.commit()
    assert worker.send_notification_email.await_count == 3
    detail = await env["client"].get(
        f"/api/v1/notifications/{sent['id']}", headers=user_auth(env, "active1")
    )
    assert detail.status_code == 200


@pytest.mark.asyncio
async def test_uncertain_or_interrupted_send_is_not_blindly_retried(env):
    await send(env, payload(send_email=True))
    worker.send_notification_email.side_effect = NotificationEmailError(
        retryable=False, uncertain=True
    )
    assert await worker.process_email_batch(env["factory"], pause=0) == {"uncertain": 1}
    assert await worker.process_email_batch(env["factory"], pause=0) == {}
    await send(env, payload(send_email=True))
    async with env["factory"]() as db:
        delivery = await db.get(
            NotificationEmailDelivery, (await deliveries(env))[-1].id
        )
        delivery.status = "sending"
        delivery.started_at = utcnow() - timedelta(minutes=16)
        await db.commit()
    assert await worker.process_email_batch(env["factory"], pause=0) == {}
    assert all(delivery.status == "uncertain" for delivery in await deliveries(env))
    worker.send_notification_email.assert_awaited_once()


@pytest.mark.asyncio
async def test_notification_and_email_queue_roll_back_together(env, monkeypatch):
    from app.services import notifications_admin_service

    async def fail(*args, **kwargs):
        raise RuntimeError("synthetic audit failure")

    monkeypatch.setattr(notifications_admin_service, "write_admin_audit", fail)
    with pytest.raises(RuntimeError, match="synthetic audit"):
        await send(env, payload(send_email=True))
    assert await deliveries(env) == []
    async with env["factory"]() as db:
        assert await db.scalar(select(func.count()).select_from(Notification)) == 0


def test_email_template_escapes_content_and_strips_subject_newlines():
    subject, text, html = build_notification_email(
        "标题\r\nBcc: other", "<script>alert(1)</script>\n第二行"
    )
    assert "\r" not in subject and "\n" not in subject
    assert "<script>" not in html
    assert "&lt;script&gt;" in html
    assert "第二行" in html and "第二行" in text
