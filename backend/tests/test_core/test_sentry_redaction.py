"""Sentry 脱敏回调与初始化参数契约测试。"""

import logging
from unittest.mock import Mock

import pytest

from app.core import sentry
from app.core.sentry import (
    _redact_sentry_breadcrumb,
    _redact_sentry_event,
    _redact_sentry_span,
    resolve_sentry_options,
)


def test_sentry_event_redacts_request_and_log_context():
    event = {
        "request": {
            "cookies": "session=secret",
            "data": {"prompt": "private"},
            "query_string": "token=secret",
            "headers": {
                "Authorization": "Bearer secret",
                "Cookie": "session=secret",
                "X-Request-ID": "req-1",
            },
        },
        "tags": {
            "log.user_id": "42",
            "log.source_file": "private.pdf",
            "upload.filename": "private.pdf",
            "request_id": "req-1",
        },
        "user": {"id": "42"},
    }

    redacted = _redact_sentry_event(event, {})

    assert redacted is event
    assert event["request"] == {"headers": {"X-Request-ID": "req-1"}}
    assert event["tags"] == {"request_id": "req-1"}
    assert "user" not in event


def test_sentry_breadcrumb_redacts_sensitive_data():
    breadcrumb = {
        "message": "request",
        "data": {
            "user_id": 42,
            "source_file": "private.pdf",
            "method": "POST",
        },
    }

    redacted = _redact_sentry_breadcrumb(breadcrumb, {})

    assert redacted["data"] == {
        "user_id": "[REDACTED]",
        "source_file": "[REDACTED]",
        "method": "POST",
    }


def test_sentry_scrubs_wechat_provider_query_in_breadcrumbs_and_transaction_spans():
    url = "https://api.weixin.qq.com/sns/oauth2/access_token?secret=private-secret&code=private-code"
    event = {"spans": [{"description": f"GET {url}", "data": {"url": url}}]}
    breadcrumb = {"message": url, "data": {"url": url}}
    span = {"name": f"GET {url}", "attributes": {"url": url}}
    redacted_event = _redact_sentry_event(event, {})
    redacted_breadcrumb = _redact_sentry_breadcrumb(breadcrumb, {})
    redacted_span = _redact_sentry_span(span, {})
    for result in (redacted_event, redacted_breadcrumb, redacted_span):
        assert "private-secret" not in str(result)
        assert "private-code" not in str(result)
        assert "[REDACTED]" in str(result)


@pytest.mark.parametrize(
    "app_env",
    ["development", "dev", "local", "test", "testing", "TEST", " test "],
)
def test_sentry_is_disabled_for_local_and_test_runs(app_env):
    assert (
        resolve_sentry_options(
            app_env,
            "development",
            "https://example.invalid/1",
        )
        is None
    )


def test_sentry_requires_a_dsn():
    assert resolve_sentry_options("staging", "staging", "") is None


def test_sentry_keeps_staging_sampling():
    assert resolve_sentry_options(
        "staging",
        "",
        "https://example.invalid/1",
    ) == ("staging", 0.5, 0.1)


def test_sentry_disables_test_even_if_sentry_env_is_staging():
    assert (
        resolve_sentry_options(
            "test",
            "staging",
            "https://example.invalid/1",
        )
        is None
    )


def test_sentry_keeps_production_sampling():
    assert resolve_sentry_options(
        "production",
        "",
        "https://example.invalid/1",
    ) == ("production", 0.1, 0.05)


def test_init_sentry_does_not_call_sdk_during_tests(monkeypatch):
    import sentry_sdk

    monkeypatch.setattr(sentry.settings, "APP_ENV", "test")
    monkeypatch.setattr(sentry.settings, "SENTRY_DSN", "https://example.invalid/1")
    monkeypatch.setattr(sentry.settings, "SENTRY_ENV", "development")
    init = Mock()
    monkeypatch.setattr(sentry_sdk, "init", init)

    sentry.init_sentry()

    init.assert_not_called()


def _configure_production_sentry(monkeypatch):
    monkeypatch.setattr(sentry.settings, "APP_ENV", "production")
    monkeypatch.setattr(
        sentry.settings, "SENTRY_DSN", "https://public@example.invalid/1"
    )
    monkeypatch.setattr(sentry.settings, "SENTRY_ENV", "")


def test_init_sentry_maps_profile_sampling_to_sdk3_options(monkeypatch):
    import sentry_sdk

    _configure_production_sentry(monkeypatch)
    init = Mock()
    monkeypatch.setattr(sentry_sdk, "init", init)

    sentry.init_sentry()

    init.assert_called_once()
    kwargs = init.call_args.kwargs
    options = resolve_sentry_options(
        "production",
        "",
        "https://public@example.invalid/1",
    )
    assert options == ("production", 0.1, 0.05)
    assert "profiles_sample_rate" not in kwargs
    assert kwargs["dsn"] == "https://public@example.invalid/1"
    assert kwargs["environment"] == options[0]
    assert kwargs["traces_sample_rate"] == options[1]
    assert kwargs["profile_session_sample_rate"] == options[2]
    assert kwargs["profile_lifecycle"] == "trace"
    assert kwargs["trace_lifecycle"] == "stream"
    assert kwargs["data_collection"] == sentry._PII_OFF_DATA_COLLECTION
    assert kwargs["data_collection"]["http_bodies"] == []
    assert "send_default_pii" not in kwargs
    assert kwargs["before_send"] is _redact_sentry_event
    assert kwargs["before_send_span"] is _redact_sentry_span
    assert "before_send_transaction" not in kwargs
    assert kwargs["before_breadcrumb"] is _redact_sentry_breadcrumb


def test_init_sentry_starts_real_sdk_with_production_options(monkeypatch, caplog):
    import sentry_sdk
    from sentry_sdk.profiler.continuous_profiler import teardown_continuous_profiler
    from sentry_sdk.transport import HttpTransport

    _configure_production_sentry(monkeypatch)
    monkeypatch.setattr(HttpTransport, "capture_envelope", lambda *args, **kwargs: None)
    caplog.set_level(logging.INFO)

    try:
        sentry.init_sentry()

        client = sentry_sdk.get_client()
        assert sentry_sdk.is_initialized()
        assert client.options["environment"] == "production"
        assert client.options["traces_sample_rate"] == 0.1
        assert client.options["profile_session_sample_rate"] == 0.05
        assert client.options["profile_lifecycle"] == "trace"
        assert client.options["trace_lifecycle"] == "stream"
        assert client.options["data_collection"]["user_info"] is False
        assert client.options["data_collection"]["http_bodies"] == []
        assert client.options["before_send"] is _redact_sentry_event
        assert client.options["before_send_span"] is _redact_sentry_span
        assert client.options["before_breadcrumb"] is _redact_sentry_breadcrumb
        if int(sentry_sdk.VERSION.split(".")[0]) >= 3:
            assert "profiles_sample_rate" not in client.options
            assert "send_default_pii" not in client.options
            assert "before_send_transaction" not in client.options
            assert client.options["data_collection"]["gen_ai"] == {
                "inputs": False,
                "outputs": False,
            }
        assert "Sentry initialized" in caplog.text
        assert "Unknown option" not in caplog.text
        assert "Sentry init failed" not in caplog.text
        errors = [r for r in caplog.records if r.levelno >= logging.ERROR]
        assert errors == []
    finally:
        client = sentry_sdk.get_client()
        sentry_sdk.get_global_scope().set_client(None)
        client.close()
        teardown_continuous_profiler()
