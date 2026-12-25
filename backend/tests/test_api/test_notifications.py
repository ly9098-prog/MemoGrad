import asyncio
from datetime import UTC, timedelta
from io import BytesIO
from uuid import uuid4

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from PIL import Image
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1 import admin_notifications, notifications
from app.core.admin_security import create_admin_token
from app.core.cache import cache
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import create_token
from app.core.time_utils import serialize_utc_datetime, utcnow
from app.models.admin import AdminUser, AuditLog, Permission, Role, RolePermission
from app.models.notification import (
    Notification,
    NotificationReadReceipt,
)
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.services import notifications_public_service


@pytest_asyncio.fixture
async def env(tmp_path, monkeypatch):
    import app.models  # noqa: F401

    monkeypatch.setattr(cache, "_enabled", False)
    monkeypatch.setattr(settings, "APP_ENV", "test")
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'notifications.db'}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def database():
        async with factory() as db:
            yield db

    app = FastAPI()
    app.include_router(notifications.router)
    app.include_router(admin_notifications.router)
    app.dependency_overrides[get_db] = database
    users = {}
    admins = {}
    roles = {}
    async with factory() as db:
        for name, permissions in {
            "full": ("notification:read", "notification:send"),
            "read": ("notification:read",),
            "send": ("notification:send",),
            "none": ("app-user:read",),
        }.items():
            role = Role(name=f"role_{name}", display_name=name, is_system=False)
            db.add(role)
            await db.flush()
            roles[name] = role
            for permission_name in permissions:
                permission = await db.scalar(
                    select(Permission).where(Permission.name == permission_name)
                )
                if permission is None:
                    permission = Permission(
                        name=permission_name,
                        resource=permission_name.split(":")[0],
                        action=permission_name.split(":")[1],
                        category="test",
                        description=permission_name,
                    )
                    db.add(permission)
                    await db.flush()
                db.add(RolePermission(role_id=role.id, permission_id=permission.id))
        for username, role_name in (
            ("full", "full"),
            ("send2", "send"),
            ("reader", "read"),
            ("sender", "send"),
            ("none", "none"),
        ):
            admin = AdminUser(
                username=username,
                password_hash="fixture",
                role_id=roles[role_name].id,
                is_active=True,
            )
            db.add(admin)
            await db.flush()
            admins[username] = admin
        for name, extra in {
            "active1": {},
            "active2": {},
            "new": {},
            "banned": {"is_banned": True},
            "merged": {"lifecycle_status": "merged"},
            "deleted": {"deleted_at": utcnow()},
        }.items():
            user = User(nickname=name, **extra)
            db.add(user)
            await db.flush()
            users[name] = user
        db.add(
            UserAuthIdentity(
                user_id=users["active1"].id,
                provider="email",
                namespace="user",
                subject="secret-user@example.com",
                verified_at=utcnow(),
            )
        )
        await db.commit()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        yield {
            "client": client,
            "factory": factory,
            "users": users,
            "admins": admins,
        }
    await engine.dispose()


def user_auth(env, name):
    user = env["users"][name]
    token, _ = create_token(user.id)
    return {"Authorization": f"Bearer {token}"}


def admin_auth(env, name):
    admin = env["admins"][name]
    return {"Authorization": f"Bearer {create_admin_token(admin)}"}


def payload(audience="all", recipient_ids=None, **extra):
    return {
        "title": "  标题  ",
        "body": "  正文\n第二行  ",
        "audience": audience,
        "recipient_ids": recipient_ids or [],
        "request_id": str(uuid4()),
        **extra,
    }


async def send(env, body, admin="full"):
    return await env["client"].post(
        "/api/admin/v1/notifications",
        json=body,
        headers=admin_auth(env, admin),
    )


@pytest.mark.asyncio
async def test_mark_unread_is_idempotent_private_and_visible_across_sessions(env):
    client = env["client"]
    sent = (await send(env, payload("selected", [env["users"]["active1"].id]))).json()
    path = f"/api/v1/notifications/{sent['id']}"
    owner = user_auth(env, "active1")
    other = user_auth(env, "active2")
    await client.post(path + "/read", headers=owner)
    assert (await client.post(path + "/unread", headers=other)).status_code == 404
    assert (await client.get(path, headers=owner)).json()["is_read"] is True
    for _ in range(2):
        response = await client.post(path + "/unread", headers=owner)
        assert response.status_code == 200
        assert response.json()["is_read"] is False
        assert response.json()["read_at"] is None
    assert (await client.get("/api/v1/notifications/unread-count", headers=owner)).json() == {"unread_count": 1}
    listing = (await client.get("/api/v1/notifications?unread_only=true", headers=owner)).json()
    assert [item["id"] for item in listing["items"]] == [sent["id"]]
    second_session = user_auth(env, "active1")
    assert (await client.get(path, headers=second_session)).json()["is_read"] is False
    assert (await client.post(path + "/unread", headers=admin_auth(env, "full"))).status_code in {401, 403}
    assert (await client.post("/api/v1/notifications/999999/unread", headers=owner)).status_code == 404


@pytest.mark.asyncio
async def test_permissions_auth_domain_and_validation(env):
    client = env["client"]
    assert (await client.get("/api/v1/notifications")).status_code == 401
    assert (await client.get("/api/admin/v1/notifications")).status_code == 401
    assert (
        await client.get(
            "/api/admin/v1/notifications", headers=user_auth(env, "active1")
        )
    ).status_code in {401, 403}
    assert (
        await client.get("/api/v1/notifications", headers=admin_auth(env, "full"))
    ).status_code in {401, 403}
    assert (
        await client.get("/api/admin/v1/notifications", headers=admin_auth(env, "none"))
    ).status_code == 403
    assert (
        await client.get(
            "/api/admin/v1/notifications", headers=admin_auth(env, "reader")
        )
    ).status_code == 200
    preview = {"title": "标题", "body": "正文", "audience": "all", "recipient_ids": []}
    assert (
        await client.post(
            "/api/admin/v1/notifications/preview",
            json=preview,
            headers=admin_auth(env, "reader"),
        )
    ).status_code == 403
    assert (
        await client.post(
            "/api/admin/v1/notifications/preview",
            json=preview,
            headers=admin_auth(env, "sender"),
        )
    ).status_code == 200
    assert (
        await client.get(
            "/api/admin/v1/notifications", headers=admin_auth(env, "sender")
        )
    ).status_code == 403
    invalid = [
        payload(title="   "),
        payload(title="x" * 81),
        payload(body="\n \t"),
        payload(body="x" * 5001),
        payload(audience="selected", recipient_ids=[]),
        payload(audience="all", recipient_ids=[1]),
        payload(audience="selected", recipient_ids=[0]),
    ]
    for item in invalid:
        response = await send(env, item)
        assert response.status_code == 422, item
    response = await send(env, payload())
    assert response.status_code == 200
    result = response.json()
    assert result["title"] == "标题"
    assert result["body"] == "正文\n第二行"
    assert result["recipient_count"] == 3


@pytest.mark.asyncio
async def test_broadcast_visibility_new_user_and_read_all_snapshot(env):
    client = env["client"]
    sent = (await send(env, payload())).json()
    auth1 = user_auth(env, "active1")
    listing = (await client.get("/api/v1/notifications", headers=auth1)).json()
    assert [item["id"] for item in listing["items"]] == [sent["id"]]
    assert listing["items"][0]["is_read"] is False
    detail = await client.get(f"/api/v1/notifications/{sent['id']}", headers=auth1)
    assert detail.status_code == 200 and detail.json()["read_at"] is None
    assert (
        await client.get("/api/v1/notifications/unread-count", headers=auth1)
    ).json() == {"unread_count": 1}
    async with env["factory"]() as db:
        late = User(nickname="late")
        db.add(late)
        await db.commit()
        late_id = late.id
    late_auth = {"Authorization": f"Bearer {create_token(late_id)[0]}"}
    late_list = (await client.get("/api/v1/notifications", headers=late_auth)).json()
    assert [item["id"] for item in late_list["items"]] == [sent["id"]]
    first = await client.post("/api/v1/notifications/read-all", headers=auth1)
    assert first.status_code == 200 and first.json() == {"updated_count": 1}
    repeat = await client.post("/api/v1/notifications/read-all", headers=auth1)
    assert repeat.json() == {"updated_count": 0}
    future = (await send(env, payload(title="后续广播"))).json()
    unread = (
        await client.get("/api/v1/notifications/unread-count", headers=auth1)
    ).json()
    assert unread == {"unread_count": 1}
    filtered = (
        await client.get("/api/v1/notifications?unread_only=true", headers=auth1)
    ).json()
    assert [item["id"] for item in filtered["items"]] == [future["id"]]
    assert future["recipient_count"] == 4


@pytest.mark.asyncio
async def test_targeted_isolation_invalidation_and_recipient_search(env):
    client = env["client"]
    users = env["users"]
    async with env["factory"]() as db:
        db.add_all(
            [
                UserAuthIdentity(
                    user_id=users["active1"].id,
                    provider="wechat",
                    namespace="test",
                    subject="wx-active1-openid",
                    verified_at=utcnow(),
                ),
                UserAuthIdentity(
                    user_id=users["active2"].id,
                    provider="wechat",
                    namespace="test",
                    subject="wx-active2-openid",
                    verified_at=utcnow(),
                ),
            ]
        )
        await db.commit()
    preview_payload = {
        "title": "定向",
        "body": "内容",
        "audience": "selected",
        "recipient_ids": [
            users["active1"].id,
            users["active2"].id,
            users["banned"].id,
        ],
    }
    preview = await client.post(
        "/api/admin/v1/notifications/preview",
        json=preview_payload,
        headers=admin_auth(env, "sender"),
    )
    assert preview.json() == {"recipient_count": 2, "email_recipient_count": 0}
    invalid = await send(env, payload("selected", preview_payload["recipient_ids"]))
    assert invalid.status_code == 422
    recipients = await client.get(
        "/api/admin/v1/notifications/recipients?keyword=secret-user",
        headers=admin_auth(env, "sender"),
    )
    assert recipients.status_code == 200
    items = recipients.json()["items"]
    assert [item["id"] for item in items] == [users["active1"].id]
    assert items[0]["identifier"] == "secret-user@example.com"
    assert "***" not in items[0]["identifier"]
    all_recipients = (
        await client.get(
            "/api/admin/v1/notifications/recipients?page_size=100",
            headers=admin_auth(env, "sender"),
        )
    ).json()
    assert {item["id"] for item in all_recipients["items"]} == {
        users["active1"].id,
        users["active2"].id,
        users["new"].id,
    }
    identifiers = {item["id"]: item["identifier"] for item in all_recipients["items"]}
    assert identifiers[users["active1"].id] == "secret-user@example.com"
    assert identifiers[users["active2"].id] == "wechat:wx-active2-openid"
    assert identifiers[users["new"].id] == "未绑定登录身份"
    sent = await send(
        env,
        payload(
            "selected",
            [users["active1"].id, users["active1"].id, users["active2"].id],
        ),
    )
    assert sent.status_code == 200
    data = sent.json()
    assert data["recipient_count"] == 2
    detail = await client.get(
        f"/api/admin/v1/notifications/{data['id']}",
        headers=admin_auth(env, "reader"),
    )
    assert detail.status_code == 200
    recipients_by_id = {item["id"]: item for item in detail.json()["recipients"]}
    assert recipients_by_id[users["active1"].id]["identifier"] == "secret-user@example.com"
    assert (
        recipients_by_id[users["active2"].id]["identifier"]
        == "wechat:wx-active2-openid"
    )
    outsider = user_auth(env, "new")
    assert (
        await client.get(f"/api/v1/notifications/{data['id']}", headers=outsider)
    ).status_code == 404
    assert (
        await client.post(f"/api/v1/notifications/{data['id']}/read", headers=outsider)
    ).status_code == 404
    assert (await client.get("/api/v1/notifications", headers=outsider)).json()[
        "total"
    ] == 0
    target = user_auth(env, "active1")
    read = await client.post(f"/api/v1/notifications/{data['id']}/read", headers=target)
    assert read.status_code == 200
    first_read_at = read.json()["read_at"]
    repeat = await client.post(
        f"/api/v1/notifications/{data['id']}/read", headers=target
    )
    assert repeat.json()["read_at"] == first_read_at
    assert (
        await client.get("/api/v1/notifications/unread-count", headers=target)
    ).json() == {"unread_count": 0}


@pytest.mark.asyncio
async def test_send_idempotency_audit_and_bulk_concurrency(env):
    body = payload()
    first = await send(env, body)
    repeat = await send(env, body)
    assert first.status_code == repeat.status_code == 200
    assert first.json()["id"] == repeat.json()["id"]
    other = {**body, "title": "不同标题"}
    conflict = await send(env, other)
    assert conflict.status_code == 409
    other_admin = await send(env, body, admin="send2")
    assert other_admin.status_code == 200
    assert other_admin.json()["id"] != first.json()["id"]
    async with env["factory"]() as db:
        assert await db.scalar(select(func.count()).select_from(Notification)) == 2
        audits = (
            (
                await db.execute(
                    select(AuditLog).where(AuditLog.action == "notification.send")
                )
            )
            .scalars()
            .all()
        )
        assert len(audits) == 2
        assert audits[0].detail["audience"] == "all"
    targeted = payload("selected", [env["users"]["active1"].id])
    first_targeted = await send(env, targeted)
    assert first_targeted.status_code == 200
    async with env["factory"]() as db:
        banned = await db.get(User, env["users"]["active1"].id)
        banned.is_banned = True
        await db.commit()
    retry_targeted = await send(env, targeted)
    assert retry_targeted.status_code == 200
    assert retry_targeted.json()["id"] == first_targeted.json()["id"]
    concurrent_body = payload(title="并发幂等")
    results = await asyncio.gather(
        send(env, concurrent_body), send(env, concurrent_body)
    )
    assert [result.status_code for result in results] == [200, 200]
    assert results[0].json()["id"] == results[1].json()["id"]


@pytest.mark.asyncio
async def test_concurrent_read_and_read_all_are_idempotent(env):
    client = env["client"]
    sent = (await send(env, payload())).json()
    target = env["users"]["active1"].id

    async def direct_read():
        async with env["factory"]() as db:
            result = await notifications_public_service.mark_read(
                db, target, sent["id"]
            )
            await db.commit()
            return result

    read_results = await asyncio.gather(direct_read(), direct_read())
    assert read_results[0]["read_at"] == read_results[1]["read_at"]
    async with env["factory"]() as db:
        count = await db.scalar(
            select(func.count())
            .select_from(NotificationReadReceipt)
            .where(NotificationReadReceipt.user_id == target)
        )
        assert count == 1
    other = env["users"]["active2"].id

    async def direct_read_all():
        async with env["factory"]() as db:
            updated = await notifications_public_service.mark_all_read(db, other)
            await db.commit()
            return updated

    updated = await asyncio.gather(direct_read_all(), direct_read_all())
    assert sorted(updated) == [0, 1]
    assert (
        await client.get(
            "/api/v1/notifications/unread-count", headers=user_auth(env, "active2")
        )
    ).json() == {"unread_count": 0}


def future_iso(minutes: int = 30) -> str:
    moment = utcnow() + timedelta(minutes=minutes)
    return moment.replace(tzinfo=UTC).isoformat()


def rich_content():
    return [
        {"type": "heading", "level": 2, "spans": [{"text": "重要提醒"}]},
        {
            "type": "paragraph",
            "spans": [
                {"text": "请查看 "},
                {"text": "通知", "marks": ["bold"]},
                {"text": " 内容"},
            ],
        },
        {
            "type": "list",
            "ordered": False,
            "items": [
                [{"text": "第一项"}],
                [{"text": "第二项", "marks": ["italic"]}],
            ],
        },
        {"type": "quote", "spans": [{"text": "引用内容"}]},
        {
            "type": "image",
            "url": "https://api.example.test/static/notification-images/a.webp",
            "alt": "示意图",
        },
    ]


@pytest.mark.asyncio
async def test_scheduled_notification_can_be_edited_and_deleted_before_sending(env):
    client = env["client"]
    scheduled_at = utcnow() + timedelta(hours=2)
    created = await send(
        env,
        payload(
            "selected",
            [env["users"]["active1"].id],
            scheduled_at=scheduled_at.replace(tzinfo=UTC).isoformat(),
            content=rich_content(),
        ),
    )
    assert created.status_code == 200, created.text
    data = created.json()
    assert data["status"] == "scheduled"
    assert data["scheduled_at"] == serialize_utc_datetime(scheduled_at)
    assert data["sent_at"] == serialize_utc_datetime(scheduled_at)
    assert data["body"].startswith("重要提醒")
    assert "[图片]" in data["body"]
    assert data["content"][1]["spans"][1] == {"text": "通知", "marks": ["bold"]}
    detail = await client.get(
        f"/api/admin/v1/notifications/{data['id']}",
        headers=admin_auth(env, "full"),
    )
    assert detail.status_code == 200
    assert [item["id"] for item in detail.json()["recipients"]] == [
        env["users"]["active1"].id
    ]
    auth = user_auth(env, "active1")
    assert (
        await client.get("/api/v1/notifications", headers=auth)
    ).json()["total"] == 0
    assert (
        await client.get("/api/v1/notifications/unread-count", headers=auth)
    ).json() == {"unread_count": 0}
    assert (
        await client.get(f"/api/v1/notifications/{data['id']}", headers=auth)
    ).status_code == 404
    history = (
        await client.get(
            "/api/admin/v1/notifications", headers=admin_auth(env, "reader")
        )
    ).json()
    assert history["items"][0]["id"] == data["id"]
    assert history["items"][0]["status"] == "scheduled"
    new_time = utcnow() + timedelta(hours=3)
    updated = await client.put(
        f"/api/admin/v1/notifications/{data['id']}",
        json={
            "title": "修改后的标题",
            "content": [{"type": "paragraph", "spans": [{"text": "新的正文"}]}],
            "audience": "all",
            "recipient_ids": [],
            "channel": "station",
            "scheduled_at": new_time.replace(tzinfo=UTC).isoformat(),
        },
        headers=admin_auth(env, "full"),
    )
    assert updated.status_code == 200, updated.text
    result = updated.json()
    assert result["title"] == "修改后的标题"
    assert result["body"] == "新的正文"
    assert result["scheduled_at"] == serialize_utc_datetime(new_time)
    assert result["recipient_count"] == 3
    deleted = await client.delete(
        f"/api/admin/v1/notifications/{data['id']}",
        headers=admin_auth(env, "full"),
    )
    assert deleted.status_code == 200
    assert deleted.json() == {"id": data["id"], "deleted": True}
    assert (
        await client.get(
            f"/api/admin/v1/notifications/{data['id']}",
            headers=admin_auth(env, "reader"),
        )
    ).status_code == 404
    async with env["factory"]() as db:
        actions = list(
            (await db.scalars(select(AuditLog).order_by(AuditLog.id))).all()
        )
        action_names = [row.action for row in actions]
        assert "notification.schedule" in action_names
        assert "notification.update" in action_names
        assert "notification.delete" in action_names


@pytest.mark.asyncio
async def test_sent_and_revoked_notifications_are_immutable_and_revocable(env):
    client = env["client"]
    sent = (await send(env, payload())).json()
    edit = await client.put(
        f"/api/admin/v1/notifications/{sent['id']}",
        json={
            "title": "不能改",
            "body": "不能改",
            "audience": "all",
            "recipient_ids": [],
            "scheduled_at": future_iso(),
        },
        headers=admin_auth(env, "full"),
    )
    assert edit.status_code == 409
    delete = await client.delete(
        f"/api/admin/v1/notifications/{sent['id']}",
        headers=admin_auth(env, "full"),
    )
    assert delete.status_code == 409
    assert (
        await client.post(
            f"/api/admin/v1/notifications/{sent['id']}/revoke",
            headers=admin_auth(env, "reader"),
        )
    ).status_code == 403
    revoked = await client.post(
        f"/api/admin/v1/notifications/{sent['id']}/revoke",
        headers=admin_auth(env, "full"),
    )
    assert revoked.status_code == 200
    assert revoked.json()["status"] == "revoked"
    assert revoked.json()["revoked_at"] is not None
    again = await client.post(
        f"/api/admin/v1/notifications/{sent['id']}/revoke",
        headers=admin_auth(env, "full"),
    )
    assert again.status_code == 200 and again.json()["status"] == "revoked"
    auth = user_auth(env, "active1")
    assert (
        await client.get("/api/v1/notifications", headers=auth)
    ).json()["total"] == 0
    assert (
        await client.get("/api/v1/notifications/unread-count", headers=auth)
    ).json() == {"unread_count": 0}
    assert (
        await client.get(f"/api/v1/notifications/{sent['id']}", headers=auth)
    ).status_code == 404
    assert (
        await client.post(f"/api/v1/notifications/{sent['id']}/read", headers=auth)
    ).status_code == 404
    scheduled = (await send(env, payload(scheduled_at=future_iso()))).json()
    assert (
        await client.post(
            f"/api/admin/v1/notifications/{scheduled['id']}/revoke",
            headers=admin_auth(env, "full"),
        )
    ).status_code == 409


@pytest.mark.asyncio
async def test_scheduled_idempotent_retry_survives_planned_time_passing(env, monkeypatch):
    from app.schemas import notification as notification_schema
    from app.services import notifications_admin_service
    from app.services.notification_dispatch_service import dispatch_due_notifications

    client = env["client"]
    scheduled_at = utcnow() + timedelta(minutes=5)
    body = payload(scheduled_at=scheduled_at.replace(tzinfo=UTC).isoformat())
    created = await send(env, body)
    assert created.status_code == 200, created.text
    notification_id = created.json()["id"]

    past_iso = (utcnow() - timedelta(minutes=1)).replace(tzinfo=UTC).isoformat()
    preview = await client.post(
        "/api/admin/v1/notifications/preview",
        json={
            "title": "标题",
            "body": "正文",
            "audience": "all",
            "recipient_ids": [],
            "scheduled_at": past_iso,
        },
        headers=admin_auth(env, "sender"),
    )
    assert preview.status_code == 422
    update = await client.put(
        f"/api/admin/v1/notifications/{notification_id}",
        json={
            "title": "标题",
            "body": "正文",
            "audience": "all",
            "recipient_ids": [],
            "scheduled_at": past_iso,
        },
        headers=admin_auth(env, "full"),
    )
    assert update.status_code == 422

    after = scheduled_at + timedelta(seconds=1)
    async with env["factory"]() as db:
        stats = await dispatch_due_notifications(db, now=after)
    assert stats["dispatched"] == 1

    monkeypatch.setattr(notifications_admin_service, "utcnow", lambda: after)
    monkeypatch.setattr(notification_schema, "utcnow", lambda: after, raising=False)
    retry = await send(env, body)
    assert retry.status_code == 200, retry.text
    assert retry.json()["id"] == notification_id
    assert retry.json()["status"] == "sent"
    async with env["factory"]() as db:
        assert await db.scalar(select(func.count()).select_from(Notification)) == 1


@pytest.mark.asyncio
async def test_rich_content_validation_and_image_upload(env, monkeypatch):
    client = env["client"]
    invalid_contents = [
        [],
        [{"type": "paragraph", "spans": [{"text": "   "}]}],
        [{"type": "image", "url": "javascript:alert(1)"}],
        [{"type": "image", "url": "ftp://example.test/a.png"}],
        [{"type": "unknown"}],
    ]
    for content in invalid_contents:
        response = await send(env, payload(content=content))
        assert response.status_code == 422, content
    past = await send(
        env,
        payload(
            scheduled_at=(utcnow() - timedelta(minutes=1))
            .replace(tzinfo=UTC)
            .isoformat()
        ),
    )
    assert past.status_code == 422
    valid = await send(env, payload(content=rich_content()))
    assert valid.status_code == 200, valid.text
    public = (
        await client.get(
            f"/api/v1/notifications/{valid.json()['id']}",
            headers=user_auth(env, "active1"),
        )
    ).json()
    assert public["content"][0]["type"] == "heading"
    assert public["content"][4]["url"].endswith("/a.webp")

    from app.services import notifications_admin_service

    class StubStorage:
        def __init__(self):
            self.keys = []

        async def upload(self, key, data):
            self.keys.append((key, data))
            return "https://api.example.test/static/notification-images/" + key

    storage = StubStorage()
    monkeypatch.setattr(
        notifications_admin_service,
        "get_notification_images_storage",
        lambda: storage,
    )
    buffer = BytesIO()
    Image.new("RGB", (32, 32), (20, 120, 90)).save(buffer, format="PNG")
    upload = await client.post(
        "/api/admin/v1/notifications/images",
        files={"file": ("notice.png", buffer.getvalue(), "image/png")},
        headers=admin_auth(env, "sender"),
    )
    assert upload.status_code == 200, upload.text
    assert upload.json()["url"].startswith(
        "https://api.example.test/static/notification-images/"
    )
    assert storage.keys and storage.keys[0][0].endswith((".png", ".jpg", ".webp"))
    assert (
        await client.post(
            "/api/admin/v1/notifications/images",
            files={"file": ("note.png", buffer.getvalue(), "image/png")},
            headers=admin_auth(env, "reader"),
        )
    ).status_code == 403
    assert (
        await client.post(
            "/api/admin/v1/notifications/images",
            files={"file": ("a.txt", b"text", "text/plain")},
            headers=admin_auth(env, "sender"),
        )
    ).status_code == 400
    assert (
        await client.post(
            "/api/admin/v1/notifications/images",
            files={"file": ("a.png", b"not an image", "image/png")},
            headers=admin_auth(env, "sender"),
        )
    ).status_code == 422
