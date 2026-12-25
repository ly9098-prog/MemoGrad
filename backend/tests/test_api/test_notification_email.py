import asyncio
from datetime import UTC, timedelta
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
from app.services.notification_dispatch_service import dispatch_due_notifications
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


def preview_body(audience="all", recipient_ids=None, **extra):
    body = payload(audience, recipient_ids, **extra)
    body.pop("request_id")
    return body


@pytest.mark.asyncio
async def test_mail_preview_snapshot_and_idempotent_send(env):
    request = payload(channel="both")
    client = env["client"]
    preview = await client.post(
        "/api/admin/v1/notifications/preview",
        json=preview_body(channel="both"),
        headers=admin_auth(env, "sender"),
    )
    assert preview.json() == {"recipient_count": 3, "email_recipient_count": 1}
    first = await send(env, request)
    assert first.status_code == 200
    assert first.json()["channel"] == "both"
    assert first.json()["email_recipient_count"] == 1
    assert first.json()["email_delivery"] == {"pending": 1}
    assert [
        (item["user_id"], item["email"], item["status"])
        for item in first.json()["email_recipients"]
    ] == [(env["users"]["active1"].id, "secret-user@example.com", "pending")]
    assert (await send(env, request)).json()["id"] == first.json()["id"]
    changed = await send(env, {**request, "channel": "station"})
    assert changed.status_code == 409
    changed = await send(env, {**request, "channel": "email"})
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
        env, payload("selected", [env["users"]["active2"].id], channel="both")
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
    assert (await send(env, payload(channel="both"))).status_code == 422
    assert (await send(env, payload(channel="email"))).status_code == 422
    assert (
        await client.post(
            "/api/admin/v1/notifications/preview",
            json=preview_body(channel="email"),
            headers=admin_auth(env, "sender"),
        )
    ).status_code == 422
    assert (await send(env, payload())).status_code == 200
    assert await deliveries(env) == []


@pytest.mark.asyncio
async def test_delivery_is_separate_from_station_read_and_cannot_repeat(env):
    sent = (await send(env, payload(channel="both"))).json()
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
    await send(env, payload(channel="both"))
    outcomes = await asyncio.gather(
        worker.process_email_batch(env["factory"], pause=0),
        worker.process_email_batch(env["factory"], pause=0),
    )
    assert sum(outcome.get("sent", 0) for outcome in outcomes) == 1
    worker.send_notification_email.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize("change", ["email", "banned", "merged", "unverified"])
async def test_delivery_rechecks_account_and_verified_email(env, change):
    await send(env, payload(channel="both"))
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
    sent = (await send(env, payload(channel="both"))).json()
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
    await send(env, payload(channel="both"))
    worker.send_notification_email.side_effect = NotificationEmailError(
        retryable=False, uncertain=True
    )
    assert await worker.process_email_batch(env["factory"], pause=0) == {"uncertain": 1}
    assert await worker.process_email_batch(env["factory"], pause=0) == {}
    await send(env, payload(channel="both"))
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
        await send(env, payload(channel="both"))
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


@pytest.mark.asyncio
async def test_scheduled_notification_releases_at_due_time_and_queues_email(env):
    client = env["client"]
    scheduled_at = utcnow() + timedelta(minutes=30)
    created = await send(
        env,
        payload(
            channel="both",
            scheduled_at=scheduled_at.replace(tzinfo=UTC).isoformat(),
            content=[
                {
                    "type": "paragraph",
                    "spans": [{"text": "定时正文", "marks": ["bold"]}],
                }
            ],
        ),
    )
    assert created.status_code == 200, created.text
    sent = created.json()
    assert sent["status"] == "scheduled"
    assert sent["email_delivery"] == {}
    assert await deliveries(env) == []
    auth = user_auth(env, "active1")
    assert (
        await client.get("/api/v1/notifications/unread-count", headers=auth)
    ).json() == {"unread_count": 0}
    async with env["factory"]() as db:
        assert await dispatch_due_notifications(db) == {
            "dispatched": 0,
            "email_queued": 0,
            "empty": 0,
        }
    async with env["factory"]() as db:
        from app.models.user import User

        user = await db.get(User, env["users"]["active2"].id)
        user.is_banned = True
        await db.commit()
    async with env["factory"]() as db:
        stats = await dispatch_due_notifications(
            db, now=scheduled_at + timedelta(seconds=1)
        )
    assert stats == {"dispatched": 1, "email_queued": 1, "empty": 0}
    detail = await client.get(
        f"/api/admin/v1/notifications/{sent['id']}",
        headers=admin_auth(env, "reader"),
    )
    assert detail.json()["status"] == "sent"
    assert detail.json()["recipient_count"] == 2
    assert detail.json()["email_delivery"] == {"pending": 1}
    assert (
        await client.get("/api/v1/notifications/unread-count", headers=auth)
    ).json() == {"unread_count": 1}
    assert await worker.process_email_batch(env["factory"], pause=0) == {"sent": 1}
    worker.send_notification_email.assert_awaited_once()
    assert (
        worker.send_notification_email.await_args.kwargs["content"][0].spans[0].text
        == "定时正文"
    )


@pytest.mark.asyncio
async def test_revoke_sent_notification_skips_pending_email_and_hides_it(env):
    client = env["client"]
    sent = (await send(env, payload(channel="both"))).json()
    detail = await client.get(
        f"/api/admin/v1/notifications/{sent['id']}",
        headers=admin_auth(env, "reader"),
    )
    assert detail.json()["email_delivery"] == {"pending": 1}
    revoked = await client.post(
        f"/api/admin/v1/notifications/{sent['id']}/revoke",
        headers=admin_auth(env, "full"),
    )
    assert revoked.status_code == 200
    assert revoked.json()["status"] == "revoked"
    assert revoked.json()["email_delivery"] == {"skipped": 1}
    assert await worker.process_email_batch(env["factory"], pause=0) == {}
    worker.send_notification_email.assert_not_awaited()
    auth = user_auth(env, "active1")
    assert (
        await client.get("/api/v1/notifications", headers=auth)
    ).json()["total"] == 0
    assert (
        await client.get(f"/api/v1/notifications/{sent['id']}", headers=auth)
    ).status_code == 404


@pytest.mark.asyncio
async def test_email_only_sends_mail_without_station_visibility(env):
    client = env["client"]
    request = payload(channel="email")
    preview = await client.post(
        "/api/admin/v1/notifications/preview",
        json=preview_body(channel="email"),
        headers=admin_auth(env, "sender"),
    )
    assert preview.status_code == 200, preview.text
    assert preview.json() == {"recipient_count": 3, "email_recipient_count": 1}
    response = await send(env, request)
    assert response.status_code == 200, response.text
    created = response.json()
    assert created["channel"] == "email"
    assert "send_email" not in created
    assert created["recipient_count"] == 1
    assert created["email_recipient_count"] == 1
    assert created["email_delivery"] == {"pending": 1}
    auth = user_auth(env, "active1")
    assert (
        await client.get("/api/v1/notifications", headers=auth)
    ).json()["total"] == 0
    assert (
        await client.get("/api/v1/notifications/unread-count", headers=auth)
    ).json() == {"unread_count": 0}
    assert (
        await client.get(f"/api/v1/notifications/{created['id']}", headers=auth)
    ).status_code == 404
    assert await worker.process_email_batch(env["factory"], pause=0) == {"sent": 1}
    worker.send_notification_email.assert_awaited_once()
    history = await client.get(
        f"/api/admin/v1/notifications/{created['id']}",
        headers=admin_auth(env, "reader"),
    )
    assert history.status_code == 200
    assert history.json()["channel"] == "email"
    assert history.json()["email_delivery"] == {"sent": 1}


@pytest.mark.asyncio
async def test_email_only_requires_verified_email_recipients(env):
    client = env["client"]
    targeted = payload(
        "selected", [env["users"]["active2"].id], channel="email"
    )
    assert (
        await client.post(
            "/api/admin/v1/notifications/preview",
            json=preview_body(
                "selected", [env["users"]["active2"].id], channel="email"
            ),
            headers=admin_auth(env, "sender"),
        )
    ).status_code == 422
    assert (await send(env, targeted)).status_code == 422
    assert await deliveries(env) == []
    async with env["factory"]() as db:
        identity = await db.scalar(
            select(UserAuthIdentity).where(UserAuthIdentity.provider == "email")
        )
        identity.verified_at = None
        await db.commit()
    assert (await send(env, payload(channel="email"))).status_code == 422
    assert await deliveries(env) == []


@pytest.mark.asyncio
async def test_targeted_email_detail_uses_delivery_recipient_and_snapshot(env):
    client = env["client"]
    users = env["users"]
    request = payload(
        "selected",
        [users["active1"].id, users["active2"].id],
        channel="email",
    )
    response = await send(env, request)
    assert response.status_code == 200, response.text
    created = response.json()
    assert created["recipient_count"] == 1
    assert [item["id"] for item in created["recipients"]] == [users["active1"].id]
    assert created["email_recipients"] == [
        {
            "user_id": users["active1"].id,
            "nickname": "active1",
            "email": "secret-user@example.com",
            "current_identifier": "secret-user@example.com",
            "status": "pending",
            "attempts": 0,
            "sent_at": None,
            "last_error": None,
        }
    ]
    async with env["factory"]() as db:
        identity = await db.scalar(
            select(UserAuthIdentity).where(UserAuthIdentity.provider == "email")
        )
        identity.subject = "changed-address@example.com"
        await db.commit()
    detail = await client.get(
        f"/api/admin/v1/notifications/{created['id']}",
        headers=admin_auth(env, "reader"),
    )
    assert detail.status_code == 200
    body = detail.json()
    assert [item["id"] for item in body["recipients"]] == [users["active1"].id]
    assert body["recipients"][0]["identifier"] == "secret-user@example.com"
    assert body["email_recipients"][0]["email"] == "secret-user@example.com"
    assert (
        body["email_recipients"][0]["current_identifier"]
        == "changed-address@example.com"
    )


@pytest.mark.asyncio
async def test_legacy_send_email_requests_are_rejected(env):
    client = env["client"]
    admin = admin_auth(env, "sender")
    for value in (True, False):
        preview = await client.post(
            "/api/admin/v1/notifications/preview",
            json=preview_body(send_email=value),
            headers=admin,
        )
        assert preview.status_code == 422
        response = await send(env, payload(send_email=value))
        assert response.status_code == 422
    assert await deliveries(env) == []


@pytest.mark.asyncio
async def test_scheduled_email_only_dispatches_without_station_copy(env):
    client = env["client"]
    scheduled_at = utcnow() + timedelta(minutes=30)
    created = await send(
        env,
        payload(
            channel="email",
            scheduled_at=scheduled_at.replace(tzinfo=UTC).isoformat(),
        ),
    )
    assert created.status_code == 200, created.text
    scheduled = created.json()
    assert scheduled["status"] == "scheduled"
    assert scheduled["channel"] == "email"
    assert scheduled["recipient_count"] == 1
    assert scheduled["email_delivery"] == {}
    auth = user_auth(env, "active1")
    assert (
        await client.get("/api/v1/notifications/unread-count", headers=auth)
    ).json() == {"unread_count": 0}
    async with env["factory"]() as db:
        stats = await dispatch_due_notifications(
            db, now=scheduled_at + timedelta(seconds=1)
        )
    assert stats == {"dispatched": 1, "email_queued": 1, "empty": 0}
    detail = await client.get(
        f"/api/admin/v1/notifications/{scheduled['id']}",
        headers=admin_auth(env, "reader"),
    )
    assert detail.json()["status"] == "sent"
    assert detail.json()["recipient_count"] == 1
    assert detail.json()["email_delivery"] == {"pending": 1}
    assert (
        await client.get("/api/v1/notifications", headers=auth)
    ).json()["total"] == 0
    assert await worker.process_email_batch(env["factory"], pause=0) == {"sent": 1}
    worker.send_notification_email.assert_awaited_once()


@pytest.mark.asyncio
async def test_scheduled_notification_can_switch_channels_before_sending(env):
    client = env["client"]
    scheduled_at = utcnow() + timedelta(hours=2)
    created = await send(
        env, payload(scheduled_at=scheduled_at.replace(tzinfo=UTC).isoformat())
    )
    assert created.status_code == 200, created.text
    notification_id = created.json()["id"]
    base = {
        "title": "切换通道",
        "body": "正文",
        "audience": "all",
        "recipient_ids": [],
        "scheduled_at": scheduled_at.replace(tzinfo=UTC).isoformat(),
    }
    for channel, recipient_count in (("both", 3), ("email", 1), ("station", 3)):
        updated = await client.put(
            f"/api/admin/v1/notifications/{notification_id}",
            json={**base, "channel": channel},
            headers=admin_auth(env, "full"),
        )
        assert updated.status_code == 200, updated.text
        assert updated.json()["channel"] == channel
        assert updated.json()["recipient_count"] == recipient_count


def test_rich_email_template_renders_blocks_and_escapes_text():
    from app.schemas.notification_content import normalize_content_payload

    blocks = normalize_content_payload(
        [
            {"type": "heading", "level": 2, "spans": [{"text": "标题一"}]},
            {
                "type": "paragraph",
                "spans": [
                    {"text": "加粗", "marks": ["bold"]},
                    {"text": " <script>alert(1)</script>"},
                ],
            },
            {
                "type": "list",
                "ordered": True,
                "items": [[{"text": "第一步"}], [{"text": "第二步"}]],
            },
            {"type": "quote", "spans": [{"text": "补充说明"}]},
            {
                "type": "image",
                "url": "https://api.example.test/static/notification-images/a.webp",
                "alt": "示意图",
            },
        ]
    )
    _, text, html = build_notification_email("通知", "纯文本正文", blocks)
    assert "<h2" in html and "标题一" in html
    assert "<strong>加粗</strong>" in html
    assert "<ol" in html and "<li" in html
    assert "<blockquote" in html and "补充说明" in html
    assert (
        '<img src="https://api.example.test/static/notification-images/a.webp"'
        in html
    )
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in html
    assert "<script>" not in html
    assert "纯文本正文" in text
