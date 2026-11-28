"""Run in the API image; all writes target a connection-private temporary table."""

import asyncio
import json
import sys
from types import SimpleNamespace

from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import engine
from app.models.admin import AuditLog
from app.services.admin_audit_service import write_admin_audit


async def main():
    expect_old_failure = "--before" in sys.argv
    results = {"expect_old_failure": expect_old_failure}
    async with engine.connect() as connection:
        # LIKE deliberately omits foreign keys and production defaults/sequences.
        await connection.execute(
            text(
                "CREATE TEMP TABLE audit_logs "
                "(LIKE public.audit_logs INCLUDING CONSTRAINTS) ON COMMIT PRESERVE ROWS"
            )
        )
        await connection.execute(
            text(
                "ALTER TABLE pg_temp.audit_logs ALTER COLUMN id "
                "ADD GENERATED ALWAYS AS IDENTITY"
            )
        )
        await connection.commit()
        async with AsyncSession(bind=connection, expire_on_commit=False) as db:
            namespace = await db.scalar(
                text(
                    "SELECT relnamespace = pg_my_temp_schema() "
                    "FROM pg_class WHERE oid = 'audit_logs'::regclass"
                )
            )
            assert namespace is True, "Refuse to test against a non-temporary table"
            # Confirm real PostgreSQL still enforces the original schema.
            try:
                await db.execute(
                    text(
                        "INSERT INTO pg_temp.audit_logs (action, user_agent) "
                        "VALUES ('regression.raw', :ua)"
                    ),
                    {"ua": "x" * 257},
                )
                raise AssertionError("Expected PostgreSQL SQLSTATE 22001")
            except DBAPIError as error:
                assert error.orig.sqlstate == "22001"
                results["raw_sql_overflow"] = error.orig.sqlstate
                await db.rollback()
            if expect_old_failure:
                await write_admin_audit(
                    db,
                    None,
                    "regression.before",
                    "test",
                    1,
                    request=SimpleNamespace(
                        client=None,
                        headers={"user-agent": "MicroMessenger/" + "x" * 1000},
                    ),
                )
                try:
                    await db.scalar(select(AuditLog))
                    raise AssertionError("Expected the old ORM writer to fail")
                except DBAPIError as error:
                    assert error.orig.sqlstate == "22001"
                    results["old_writer_autoflush_overflow"] = error.orig.sqlstate
                    await db.rollback()
            else:
                agents = [
                    None,
                    "",
                    "x" * 255,
                    "x" * 256,
                    "x" * 257,
                    "MicroMessenger/" + "x" * 1000,
                    "微信🚀" * 300,
                ]
                ids = []
                for agent in agents:
                    row = await write_admin_audit(
                        db,
                        None,
                        "regression.after",
                        "test",
                        1,
                        request=SimpleNamespace(
                            client=None, headers={"user-agent": agent}
                        ),
                        detail={"access_token": "must-be-redacted"},
                    )
                    await db.scalar(select(AuditLog.id).limit(1))  # autoflush
                    ids.append((row.id, agent))
                await db.commit()
                db.expunge_all()
                for row_id, agent in ids:
                    saved = await db.get(AuditLog, row_id)
                    assert saved.user_agent == (
                        agent[:256] if agent is not None else None
                    )
                    assert saved.detail == {"access_token": "[REDACTED]"}
                results["orm_roundtrips"] = len(ids)
                results["unicode_characters_not_bytes"] = True
                from app.api.v1.admin_formulas import _log_audit
                from app.core.admin_security import AdminPrincipal
                from app.models.admin import AdminUser

                await _log_audit(
                    db,
                    AdminPrincipal(AdminUser(id=1, username="regression"), {}),
                    SimpleNamespace(client=None, headers={"user-agent": "x" * 1000}),
                    "formula.regression",
                    "test",
                    "1",
                    {"access_token": "secret"},
                )
                await db.commit()
                formula = await db.scalar(
                    select(AuditLog).where(AuditLog.action == "formula.regression")
                )
                assert formula.user_agent == "x" * 256
                assert formula.detail == {"access_token": "[REDACTED]"}
                results["formula_shared_writer"] = True
            await db.rollback()
        if not expect_old_failure:
            from app.core import database
            from app.services.admin_audit_service import write_failed_admin_audit_safely

            original = database.async_session
            database.async_session = lambda: AsyncSession(
                bind=connection, expire_on_commit=False
            )
            try:
                failed = await write_failed_admin_audit_safely(
                    None,
                    "regression.failed",
                    "test",
                    1,
                    request=SimpleNamespace(
                        client=None, headers={"user-agent": "x" * 1000}
                    ),
                    detail={"access_token": "secret"},
                    error_message="original error",
                )
                assert failed is not None and failed.status == "failed"
                assert failed.user_agent == "x" * 256
                assert failed.detail == {"access_token": "[REDACTED]"}
                results["failed_independent_writer"] = True
            finally:
                database.async_session = original
    await engine.dispose()
    results["business_tables_written"] = False
    print("POSTGRES_AUDIT_OK " + json.dumps(results))


asyncio.run(main())
