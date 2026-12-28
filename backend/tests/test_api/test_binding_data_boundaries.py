"""Ownership regression tests: remerge, detach, nickname and public errors."""

from datetime import timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select
from starlette.requests import Request

from app.core.config import settings
from app.core.http_error_contract import _PUBLIC_ACCOUNT_MESSAGES
from app.core.http_error_handlers import http_exception_handler
from app.core.time_utils import utcnow
from app.models.practice_record import PracticeRecord
from app.models.user import User
from app.models.user_auth import (
    UserAuthIdentity,
    UserDetachedWechatIdentity,
    UserWechatUnionBinding,
)
from app.models.user_mini_binding_request import UserMiniBindingRequest
from app.services import (
    detached_wechat_service,
    identity_service,
    user_auth_service,
    user_service,
)
from app.services import user_account_merge_service as merge
from tests.test_api import test_user_mini_binding as fixtures
from tests.test_api.test_user_mini_binding import (
    MINI,
    WEB,
    bearer,
    decide,
    start,
)

binding = fixtures.binding


@pytest.mark.asyncio
@pytest.mark.parametrize("nickname_source", ["web", "miniprogram"])
async def test_migration_moves_records_once_and_respects_explicit_nickname(
    binding, nickname_source
):
    _, factory, web, mini, _ = binding
    async with factory() as db:
        db.add_all(
            [
                PracticeRecord(
                    user_id=owner.id,
                    question_id=1,
                    question_version_id=1,
                    subject_id=1,
                    user_answer="A",
                    is_correct=True,
                    projection_state="completed",
                )
                for owner in (web, mini)
            ]
        )
        await db.commit()
    row = (await start(binding)).json()
    response = await decide(binding, row, nickname_source=nickname_source)
    assert response.status_code == 200, response.text
    async with factory() as db:
        records = list(await db.scalars(select(PracticeRecord)))
        assert len(records) == 2 and {record.user_id for record in records} == {mini.id}
        assert (await db.get(User, mini.id)).nickname == (
            web.nickname if nickname_source == "web" else mini.nickname
        )
        assert (await db.get(User, web.id)).nickname == web.nickname
        assert (await db.get(UserMiniBindingRequest, row["request_id"])).mini_context[
            "nickname_source"
        ] == nickname_source


@pytest.mark.asyncio
async def test_missing_nickname_choice_cannot_merge(binding):
    _, factory, web, _, _ = binding
    row = (await start(binding)).json()
    assert (await decide(binding, row, nickname_source=None)).status_code == 422
    async with factory() as db:
        assert (await db.get(User, web.id)).lifecycle_status == "active"


@pytest.mark.asyncio
async def test_concurrent_nickname_edit_never_silently_replaces_displayed_choice(
    binding,
):
    _, factory, web, _, _ = binding
    row = (await start(binding)).json()
    async with factory() as db:
        (await db.get(User, web.id)).nickname = "刚修改的昵称"
        await db.commit()
    response = await decide(binding, row, nickname_source="web")
    assert response.status_code == 409 and "ACCOUNT_NICKNAME_CHANGED" in response.text
    async with factory() as db:
        assert (await db.get(User, web.id)).lifecycle_status == "active"


@pytest.mark.asyncio
@pytest.mark.parametrize("origin", ["miniprogram", "previous_merge", "detached"])
async def test_remerge_is_blocked_even_with_old_request_or_direct_service(
    binding, origin
):
    client, factory, web, mini, email = binding
    row = (await start(binding)).json()
    async with factory() as db:
        if origin == "miniprogram":
            (await db.get(User, web.id)).registration_source = "miniprogram"
        elif origin == "previous_merge":
            db.add(
                UserMiniBindingRequest(
                    id="e" * 32,
                    code_digest="f" * 64,
                    web_user_id=mini.id,
                    user_id=web.id,
                    web_context={},
                    mini_context={},
                    state="bound",
                    created_at=utcnow(),
                    expires_at=utcnow() + timedelta(minutes=5),
                )
            )
        else:
            await detached_wechat_service.remember(
                db, web.id, "wechat", "old-app", "old-wechat"
            )
        await db.commit()
    blocked = await start(binding)
    assert blocked.status_code == 409 and "ACCOUNT_REMERGE_FORBIDDEN" in blocked.text
    status = await client.get(WEB, headers=bearer(web))
    assert status.json()["can_start"] is False
    preview = await client.post(
        MINI + "/lookup",
        json={"locator": row["code"], "supports_user_unification": True},
        headers=bearer(mini),
    )
    assert preview.status_code == 409
    assert (await decide(binding, row)).status_code == 409
    async with factory() as db:
        with pytest.raises(HTTPException) as error:
            await merge.plan(db, web.id, mini.id)
        assert error.value.detail["error_code"] == "ACCOUNT_REMERGE_FORBIDDEN"
        assert await merge.plan(db, web.id, web.id) == {}
        assert (await db.get(UserAuthIdentity, email.id)).user_id == web.id
        assert (await db.get(User, web.id)).lifecycle_status == "active"


async def detach(binding):
    client, factory, web, mini, _ = binding
    async with factory() as db:
        db.add(
            UserAuthIdentity(
                user_id=mini.id,
                provider="email",
                namespace="user",
                subject="mini@test.invalid",
                verified_at=utcnow(),
            )
        )
        db.add(
            PracticeRecord(
                user_id=mini.id,
                question_id=1,
                question_version_id=1,
                subject_id=1,
                user_answer="A",
                is_correct=True,
                projection_state="completed",
            )
        )
        await db.commit()
        retained = await db.scalar(
            select(UserAuthIdentity).where(
                UserAuthIdentity.provider == "email",
                UserAuthIdentity.user_id == mini.id,
            )
        )
        wechat = await db.scalar(
            select(UserAuthIdentity).where(UserAuthIdentity.provider == "wechat")
        )
        proof = await user_auth_service.issue_step_up_token(mini.id, retained.id)
    return client, factory, mini, wechat, proof


@pytest.mark.asyncio
async def test_unlink_requires_explicit_effect_confirmation_before_consuming_proof(
    binding,
):
    client, factory, mini, wechat, proof = await detach(binding)
    path = f"/api/v1/users/me/identities/{wechat.id}"
    assert (
        await client.request(
            "DELETE", path, json={"step_up_token": proof}, headers=bearer(mini)
        )
    ).status_code == 422
    response = await client.request(
        "DELETE",
        path,
        json={"step_up_token": proof, "accept_wechat_detach": True},
        headers=bearer(mini),
    )
    assert response.status_code == 200, response.text
    async with factory() as db:
        assert await db.get(UserAuthIdentity, wechat.id) is None
        ledger = await db.scalar(select(UserDetachedWechatIdentity))
        assert ledger.user_id == mini.id and ledger.subject_digest != wechat.subject
        assert (await db.get(User, mini.id)).nickname == mini.nickname


@pytest.mark.asyncio
async def test_session_revocation_failure_rolls_back_unlink_and_digest(
    binding, monkeypatch
):
    from app.core.cache import CacheUnavailableError

    client, factory, mini, wechat, proof = await detach(binding)

    async def fail(_):
        raise CacheUnavailableError("fixture")

    monkeypatch.setattr("app.core.security.set_user_nbf", fail)
    result = await client.request(
        "DELETE",
        f"/api/v1/users/me/identities/{wechat.id}",
        json={"step_up_token": proof, "accept_wechat_detach": True},
        headers=bearer(mini),
    )
    assert result.status_code == 503
    async with factory() as db:
        assert await db.get(UserAuthIdentity, wechat.id) is not None
        assert await db.scalar(select(UserDetachedWechatIdentity.id)) is None


@pytest.mark.asyncio
@pytest.mark.parametrize("union", [False, True])
async def test_detached_wechat_cannot_silently_register_or_access_old_records(
    binding, monkeypatch, union
):
    client, factory, _, mini, _ = binding
    monkeypatch.setattr(
        settings, "WECHAT_OPEN_PLATFORM_NAMESPACE", "platform" if union else ""
    )

    async def profile(code):
        return {"openid": "wx-owner", "unionid": "union-test" if union else ""}

    monkeypatch.setattr(user_service, "_resolve_wechat_session", profile)
    async with factory() as db:
        db.add(
            UserAuthIdentity(
                user_id=mini.id,
                provider="email",
                namespace="user",
                subject="remaining@test.invalid",
                verified_at=utcnow(),
            )
        )
        db.add(
            PracticeRecord(
                user_id=mini.id,
                question_id=1,
                question_version_id=1,
                subject_id=1,
                user_answer="A",
                is_correct=True,
                projection_state="completed",
            )
        )
        if union:
            db.add(
                UserWechatUnionBinding(
                    user_id=mini.id, namespace="platform", unionid="union-test"
                )
            )
        await db.commit()
        wechat = await db.scalar(
            select(UserAuthIdentity).where(UserAuthIdentity.provider == "wechat")
        )
        await identity_service.unbind_identity(
            db, user_id=mini.id, identity_id=wechat.id
        )
    body = {
        "code": "fresh",
        "accepted_terms": True,
        "agreement_version": settings.USER_AGREEMENT_VERSION,
        "privacy_version": settings.PRIVACY_POLICY_VERSION,
    }
    response = await client.post("/api/v1/auth/login", json=body)
    assert response.status_code == 409 and "WECHAT_IDENTITY_DETACHED" in response.text
    async with factory() as db:
        assert await db.scalar(select(func.count()).select_from(User)) == 2
    response = await client.post(
        "/api/v1/auth/login", json={**body, "allow_detached_registration": True}
    )
    assert response.status_code == 200, response.text
    new_owner_id = response.json()["user"]["id"]
    assert new_owner_id not in {mini.id, binding[2].id}
    # Subsequent normal logins do not keep asking to register.
    response = await client.post("/api/v1/auth/login", json=body)
    assert response.status_code == 200, response.text
    async with factory() as db:
        assert await db.scalar(select(func.count()).select_from(User)) == 3
        assert await db.scalar(select(PracticeRecord.user_id)) == mini.id
        assert (
            await db.scalar(
                select(func.count())
                .select_from(PracticeRecord)
                .where(PracticeRecord.user_id == new_owner_id)
            )
            == 0
        )


@pytest.mark.asyncio
async def test_cancellation_purges_detached_identity_digests(binding):
    from app.services.account_erasure_service import _purge_user_rows

    _, factory, _, mini, _ = binding
    async with factory() as db:
        await detached_wechat_service.remember(
            db, mini.id, "wechat", "fixture", "retired-wechat"
        )
        await db.commit()
        assert await db.scalar(select(UserDetachedWechatIdentity.id))
        await _purge_user_rows(db, mini.id)
        await db.commit()
        assert await db.scalar(select(UserDetachedWechatIdentity.id)) is None


@pytest.mark.asyncio
async def test_unlink_during_wechat_resolution_cannot_issue_new_session(
    binding, monkeypatch
):
    _, factory, mini, wechat, _ = await detach(binding)
    async with factory() as db:

        async def stale_resolution(*args, **kwargs):
            user = await db.get(User, mini.id)
            identity = await db.get(UserAuthIdentity, wechat.id)
            await identity_service.unbind_identity(
                db, user_id=mini.id, identity_id=wechat.id
            )
            return user, identity

        monkeypatch.setattr(user_service, "resolve_wechat_identity", stale_resolution)
        with pytest.raises(ValueError, match="微信登录方式已解除"):
            await user_service.wechat_login(db, "fresh")


@pytest.mark.asyncio
@pytest.mark.parametrize("union", [False, True])
async def test_final_registration_boundary_rechecks_detach_after_initial_preflight(
    binding, monkeypatch, union
):
    _, factory, mini, wechat, _ = await detach(binding)
    monkeypatch.setattr(
        settings, "WECHAT_OPEN_PLATFORM_NAMESPACE", "platform" if union else ""
    )
    async with factory() as db:
        if union:
            db.add(
                UserWechatUnionBinding(
                    user_id=mini.id, namespace="platform", unionid="fixture-union"
                )
            )
            await db.commit()
        await identity_service.unbind_identity(
            db, user_id=mini.id, identity_id=wechat.id
        )
        if union:
            from app.services.wechat_union_service import resolve_verified_wechat

            operation = resolve_verified_wechat(
                db,
                provider="wechat",
                app_id="mini-user-test",
                openid="wx-owner",
                unionid="fixture-union",
                allow_register=True,
            )
        else:
            operation = user_service._resolve_openid_identity(
                db, "wx-owner", allow_register=True
            )
        with pytest.raises(
            detached_wechat_service.DetachedWechatRegistrationRequiredError
        ):
            await operation
        assert await db.scalar(select(func.count()).select_from(User)) == 2


@pytest.mark.asyncio
@pytest.mark.parametrize("code", list(_PUBLIC_ACCOUNT_MESSAGES))
async def test_public_error_handler_preserves_fixed_account_codes_without_private_text(
    code,
):
    request = Request(
        {"type": "http", "method": "POST", "path": "/synthetic", "headers": []}
    )
    response = await http_exception_handler(
        request,
        HTTPException(409, {"error_code": code, "message": "private SQL fixture"}),
    )
    import json

    body = json.loads(response.body)
    assert body["error"]["code"] == code
    assert body["error"]["message"] == _PUBLIC_ACCOUNT_MESSAGES[code]
    assert b"SQL" not in response.body
