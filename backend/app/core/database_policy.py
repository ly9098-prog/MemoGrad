"""Connection-scoped PostgreSQL budgets, independent of migration engines."""

from __future__ import annotations

from app.core.config import Settings


def postgres_server_settings(config: Settings, role: str) -> dict[str, str]:
    statement_timeout = {
        "web": config.DB_STATEMENT_TIMEOUT_WEB_MS,
        "worker": config.DB_STATEMENT_TIMEOUT_WORKER_MS,
        "scheduler": config.DB_STATEMENT_TIMEOUT_SCHEDULER_MS,
        "all": config.DB_STATEMENT_TIMEOUT_WORKER_MS,
    }.get(role, config.DB_STATEMENT_TIMEOUT_WEB_MS)
    return {
        "timezone": "UTC",
        "statement_timeout": str(statement_timeout),
        "lock_timeout": str(config.DB_LOCK_TIMEOUT_MS),
        "idle_in_transaction_session_timeout": str(
            config.DB_IDLE_TRANSACTION_TIMEOUT_MS
        ),
    }


def database_connection_budget(config: Settings) -> int:
    web = config.DB_POOL_SIZE_WEB + config.DB_MAX_OVERFLOW_WEB
    worker = config.DB_POOL_SIZE_WORKER + config.DB_MAX_OVERFLOW_WORKER
    scheduler = config.DB_POOL_SIZE_SCHEDULER + config.DB_MAX_OVERFLOW_SCHEDULER
    return (
        web * config.GUNICORN_WORKERS * config.DB_WEB_REPLICAS
        + worker * config.DB_WORKER_REPLICAS
        + scheduler * config.DB_SCHEDULER_REPLICAS
        + config.DB_CONNECTION_RESERVE
    )
