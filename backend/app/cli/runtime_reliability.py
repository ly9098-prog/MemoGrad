"""Read-only post-release verification without printing operational credentials."""

from __future__ import annotations

import asyncio
import http.client
import json
from urllib.parse import urlsplit

from sqlalchemy import text

from app.core.config import settings
from app.core.database_policy import (
    database_connection_budget,
    postgres_server_settings,
)


def check_http(path: str, *, authenticated: bool = False) -> dict:
    host = urlsplit(settings.PUBLIC_BASE_URL).hostname or "localhost"
    headers = {"Host": host}
    if authenticated:
        if not settings.OBSERVABILITY_TOKEN:
            return {"ok": False, "reason": "observability_token_not_configured"}
        headers["Authorization"] = f"Bearer {settings.OBSERVABILITY_TOKEN}"
    headers["Connection"] = "close"
    connection: http.client.HTTPConnection | None = None
    try:
        connection = http.client.HTTPConnection("127.0.0.1", 8000, timeout=10)
        connection.request("GET", path, headers=headers)
        response = connection.getresponse()
        status = response.status
        body = (
            response.read(2 * 1024 * 1024).decode()
            if authenticated and status == 200
            else ""
        )
    except Exception as exc:
        return {"ok": False, "reason": type(exc).__name__}
    finally:
        if connection is not None:
            connection.close()
    expected = 200 if authenticated or path == "/health/ready" else 404
    result = {"ok": status == expected, "status": status}
    if authenticated and status == 200:
        required = [
            "ai_in_flight ",
            "ai_provider_capacity_limit ",
            "ai_http_pool_open ",
            "db_pool_",
        ]
        result["metrics_present"] = all(name in body for name in required)
        result["ok"] = result["ok"] and result["metrics_present"]
    return result


async def check_database() -> dict:
    from app.core.database import engine

    expected = postgres_server_settings(settings, settings.PROCESS_ROLE)
    try:
        async with engine.connect() as connection:
            result = await connection.execute(
                text(
                    "SELECT name, setting FROM pg_settings WHERE name IN "
                    "('TimeZone', 'statement_timeout', 'lock_timeout', "
                    "'idle_in_transaction_session_timeout', 'max_connections')"
                )
            )
            actual = {name.lower(): value for name, value in result}
        capacity = int(actual["max_connections"])
        budget = database_connection_budget(settings)
        return {
            "ok": all(actual.get(name) == value for name, value in expected.items())
            and budget <= settings.MAX_CONNECTIONS <= capacity,
            "role": settings.PROCESS_ROLE,
            "timeouts_match": all(
                actual.get(name) == value for name, value in expected.items()
            ),
            "connection_budget": budget,
            "configured_capacity": settings.MAX_CONNECTIONS,
            "postgres_capacity": capacity,
        }
    except Exception as exc:
        return {"ok": False, "reason": type(exc).__name__}
    finally:
        await engine.dispose()


async def inspect_runtime() -> dict:
    result = {"database": await check_database()}
    if settings.PROCESS_ROLE == "web":
        result["readiness"] = await asyncio.to_thread(check_http, "/health/ready")
        result["metrics_anonymous"] = await asyncio.to_thread(
            check_http, "/health/metrics"
        )
        result["metrics_authenticated"] = await asyncio.to_thread(
            check_http,
            "/health/metrics",
            authenticated=True,
        )
    return {"ok": all(item["ok"] for item in result.values()), "checks": result}


def main() -> None:
    result = asyncio.run(inspect_runtime())
    print(json.dumps(result, ensure_ascii=False))
    raise SystemExit(0 if result["ok"] else 1)


if __name__ == "__main__":
    main()
