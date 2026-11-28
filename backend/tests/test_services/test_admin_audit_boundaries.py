"""Request metadata must never abort a business transaction or mask its failure."""

from types import SimpleNamespace

import pytest
import pytest_asyncio
from sqlalchemy import CheckConstraint, MetaData, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.admin_security import AdminPrincipal
from app.models.admin import AdminUser, AuditLog, Role
from app.services import admin_audit_service as audit


@pytest_asyncio.fixture
async def audit_db(tmp_path, monkeypatch):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'audit.db'}")
    metadata = MetaData()
    for model in (Role, AdminUser, AuditLog):
        table = model.__table__.to_metadata(metadata)
        if model is AuditLog:
            # SQLite ignores VARCHAR(n); explicitly enforce the production limit.
            table.append_constraint(CheckConstraint("length(user_agent) <= 256"))
    async with engine.begin() as connection:
        await connection.run_sync(metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr("app.core.database.async_session", factory)
    try:
        yield factory
    finally:
        await engine.dispose()


def request(agent):
    return SimpleNamespace(
        client=SimpleNamespace(host="2001:db8::1"), headers={"user-agent": agent}
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "agent",
    [None, "", "x" * 255, "x" * 256, "x" * 257, "微信🚀" * 300],
    ids=["missing", "empty", "below-limit", "at-limit", "over-limit", "unicode"],
)
async def test_request_metadata_survives_query_autoflush(audit_db, agent):
    async with audit_db() as db:
        await audit.write_admin_audit(
            db,
            None,
            "admin_profile.wechat_bind",
            "app_user",
            42,
            request=request(agent),
            detail={"access_token": "must-be-redacted"},
        )
        # Reproduce the failing ordering: querying flushes the pending audit.
        saved = await db.scalar(select(AuditLog))
        assert saved.user_agent == (agent[:256] if agent is not None else None)
        assert saved.ip == "2001:db8::1"
        assert saved.detail == {"access_token": "[REDACTED]"}
        await db.commit()


@pytest.mark.asyncio
async def test_direct_model_writers_share_the_same_length_boundary(audit_db):
    async with audit_db() as db:
        row = AuditLog(action="system.init", user_agent="x" * 1000)
        db.add(row)
        await db.commit()
    async with audit_db() as db:
        assert (await db.scalar(select(AuditLog))).user_agent == "x" * 256


@pytest.mark.asyncio
async def test_failed_audit_retains_independent_commit_and_redaction(audit_db):
    async with audit_db() as business_db:
        await audit.write_admin_audit(business_db, None, "rolled.back", "test", 1)
        result = await audit.write_failed_admin_audit_safely(
            None,
            "failed.action",
            "test",
            2,
            request=request("WeChat/" + "x" * 1000),
            detail={"access_token": "must-be-redacted"},
            error_message="original error",
        )
        assert result is not None
        await business_db.rollback()
    async with audit_db() as db:
        rows = (await db.scalars(select(AuditLog))).all()
        assert len(rows) == 1
        assert rows[0].status == "failed"
        assert rows[0].error_message == "original error"
        assert rows[0].user_agent == ("WeChat/" + "x" * 1000)[:256]
        assert rows[0].detail == {"access_token": "[REDACTED]"}


@pytest.mark.asyncio
async def test_failed_audit_does_not_mask_original_error_when_redaction_fails(
    audit_db, monkeypatch
):
    def broken_redaction(_detail):
        raise ValueError("redaction failed")

    monkeypatch.setattr(audit, "_sanitize_detail", broken_redaction)
    result = await audit.write_failed_admin_audit_safely(
        None, "failed.action", "test", 2, detail={"reason": "original"}
    )
    assert result is None
    async with audit_db() as db:
        assert await db.scalar(select(AuditLog)) is None


@pytest.mark.asyncio
async def test_formula_audit_reuses_redaction_and_metadata_boundary(audit_db):
    from app.api.v1.admin_formulas import _log_audit

    principal = AdminPrincipal(AdminUser(id=1, username="editor"), {})
    async with audit_db() as db:
        await _log_audit(
            db,
            principal,
            request("WeChat/" + "x" * 1000),
            "formula.update",
            "formula",
            "42",
            {"access_token": "secret"},
        )
        await db.commit()
        row = await db.scalar(select(AuditLog))
        assert row.operator_name == "editor"
        assert row.detail == {"access_token": "[REDACTED]"}
        assert row.user_agent == ("WeChat/" + "x" * 1000)[:256]
