"""Connection budgets, bounded retries and truthful AI fallback behavior."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.core.config import Settings, settings
from app.core.database_policy import (
    database_connection_budget,
    postgres_server_settings,
)
from app.services import task_retry_policy
from app.services.ai.advice_snapshot import advice_fallback_response
from app.services.ai.analysis_provider_failure import build_provider_failure_response
from app.services.production_config_validator import (
    _check_ai_runtime_guard,
    _check_db_pool_budget,
)


@pytest.mark.parametrize(
    "role,expected", [("web", 15000), ("worker", 180000), ("scheduler", 60000)]
)
def test_postgres_budgets_are_role_scoped_and_preserve_utc(role, expected):
    config = Settings(_env_file=None)
    result = postgres_server_settings(config, role)
    assert result == {
        "timezone": "UTC",
        "statement_timeout": str(expected),
        "lock_timeout": "3000",
        "idle_in_transaction_session_timeout": "300000",
    }


def test_replica_budget_counts_every_role_and_maintenance_reserve(monkeypatch):
    for name, value in {
        "GUNICORN_WORKERS": 2,
        "DB_WEB_REPLICAS": 2,
        "DB_WORKER_REPLICAS": 3,
        "DB_SCHEDULER_REPLICAS": 2,
        "DB_CONNECTION_RESERVE": 10,
        "DB_POOL_SIZE_WEB": 3,
        "DB_MAX_OVERFLOW_WEB": 5,
        "DB_POOL_SIZE_WORKER": 2,
        "DB_MAX_OVERFLOW_WORKER": 3,
        "DB_POOL_SIZE_SCHEDULER": 1,
        "DB_MAX_OVERFLOW_SCHEDULER": 2,
        "MAX_CONNECTIONS": 62,
    }.items():
        monkeypatch.setattr(settings, name, value)
    assert database_connection_budget(settings) == 63
    errors = []
    _check_db_pool_budget(errors)
    assert len(errors) == 1 and "63" in errors[0]


@pytest.mark.parametrize(
    "name,value",
    [
        ("DB_STATEMENT_TIMEOUT_WEB_MS", 0),
        ("DB_LOCK_TIMEOUT_MS", -1),
        ("DB_IDLE_TRANSACTION_TIMEOUT_MS", 0),
        ("AI_GLOBAL_MAX_CONCURRENCY", 0),
        ("AI_HTTP_POOL_IDLE_SEC", 0),
        ("TASK_RETRY_JITTER_RATIO", 1.1),
    ],
)
def test_invalid_runtime_budgets_are_rejected(name, value):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **{name: value})


def test_background_cannot_reserve_all_provider_capacity(monkeypatch):
    monkeypatch.setattr(settings, "AI_GLOBAL_MAX_CONCURRENCY", 2)
    monkeypatch.setattr(settings, "AI_INTERACTIVE_RESERVED_SLOTS", 2)
    errors = []
    _check_ai_runtime_guard(errors)
    assert any("AI_INTERACTIVE_RESERVED_SLOTS" in error for error in errors)


def test_retry_growth_is_bounded_and_jitter_is_configurable(monkeypatch):
    monkeypatch.setattr(settings, "TASK_RETRY_MAX_DELAY_SEC", 60)
    monkeypatch.setattr(settings, "TASK_RETRY_JITTER_RATIO", 0.2)
    bounds = []

    def choose_lower(lower, upper):
        bounds.append((lower, upper))
        return lower

    monkeypatch.setattr(task_retry_policy.random, "uniform", choose_lower)
    assert [
        task_retry_policy.task_retry_delay(10, attempt) for attempt in [1, 2, 3, 999]
    ] == [8, 16, 32, 48]
    assert bounds == [(8, 10), (16, 20), (32, 40), (48, 60)]


def test_rule_advice_never_claims_model_usage():
    result = advice_fallback_response({"overall_assessment": "规则建议"})
    assert result["from_fallback"] is True
    assert result["from_cache"] is False
    assert result["model"] == "fallback" and result["tokens_used"] == 0


def test_failed_force_regeneration_keeps_cache_and_truthful_failure():
    previous = {"content": {"analysis": "已有结果"}, "from_cache": True}
    failure = build_provider_failure_response(
        wrong_question=SimpleNamespace(),
        requires_visual=False,
        input_signature="input",
        model_signature="model",
        effective_force=True,
        image_data_urls=[],
        cached_response=lambda *args, **kwargs: previous.copy(),
    )
    result = failure(
        error_code="ai_overloaded", retryable=True, failure_model="fallback"
    )
    assert result["content"] == previous["content"]
    assert result["from_cache"] and result["cache_preserved"]
    assert result["force_regenerated"] is False
    assert result["error_code"] == "ai_overloaded" and result["retryable"]
