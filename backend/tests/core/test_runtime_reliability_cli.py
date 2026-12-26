"""Release diagnostics check authentication without returning tokens or raw errors."""

from __future__ import annotations

from unittest.mock import AsyncMock

import pytest

from app.cli import runtime_reliability as verifier
from app.core.config import settings


def test_missing_token_fails_without_sending_a_request(monkeypatch):
    monkeypatch.setattr(settings, "OBSERVABILITY_TOKEN", "")
    monkeypatch.setattr(
        verifier.http.client,
        "HTTPConnection",
        lambda *args, **kwargs: pytest.fail("request must not be created"),
    )
    assert verifier.check_http("/health/metrics", authenticated=True) == {
        "ok": False,
        "reason": "observability_token_not_configured",
    }


def test_anonymous_metrics_are_hidden(monkeypatch):
    observed = {}

    class Response:
        status = 404

        def read(self, limit):
            return b"hidden"

    class Connection:
        def __init__(self, host, port, timeout):
            observed["target"] = (host, port, timeout)

        def request(self, method, path, headers):
            observed["request"] = (method, path, headers)

        def getresponse(self):
            return Response()

        def close(self):
            observed["closed"] = True

    monkeypatch.setattr(verifier.http.client, "HTTPConnection", Connection)
    assert verifier.check_http("/health/metrics") == {"ok": True, "status": 404}
    assert observed["target"] == ("127.0.0.1", 8000, 10)
    assert observed["request"][:2] == ("GET", "/health/metrics")
    assert "Authorization" not in observed["request"][2]
    assert observed["closed"] is True


def test_authenticated_metrics_require_the_new_samples(monkeypatch):
    monkeypatch.setattr(settings, "OBSERVABILITY_TOKEN", "synthetic-operational-token")
    monkeypatch.setattr(settings, "PUBLIC_BASE_URL", "https://api.example.test")
    monkeypatch.setenv("HTTP_PROXY", "http://proxy.invalid:8080")
    monkeypatch.setenv("NO_PROXY", "")
    observed = {}

    class Response:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def read(self, limit):
            return b"ai_in_flight 0\nai_provider_capacity_limit 3\nai_http_pool_open 0\ndb_pool_size 3\n"

    class Connection:
        def __init__(self, host, port, timeout):
            observed["target"] = (host, port, timeout)

        def request(self, method, path, headers):
            observed["headers"] = headers

        def getresponse(self):
            return Response()

        def close(self):
            observed["closed"] = True

    monkeypatch.setattr(verifier.http.client, "HTTPConnection", Connection)
    result = verifier.check_http("/health/metrics", authenticated=True)
    assert result == {"ok": True, "status": 200, "metrics_present": True}
    assert observed["target"] == ("127.0.0.1", 8000, 10)
    assert observed["headers"]["Host"] == "api.example.test"
    assert (
        observed["headers"]["Authorization"]
        == "Bearer synthetic-operational-token"
    )
    assert observed["headers"]["Connection"] == "close"
    assert observed["closed"] is True
    assert "synthetic-operational-token" not in str(result)


def test_network_error_does_not_expose_exception_text(monkeypatch):
    class Connection:
        def __init__(self, host, port, timeout):
            pass

        def request(self, method, path, headers):
            raise OSError("synthetic-private-details")

        def close(self):
            pass

    monkeypatch.setattr(verifier.http.client, "HTTPConnection", Connection)
    assert verifier.check_http("/health/ready") == {"ok": False, "reason": "OSError"}


@pytest.mark.asyncio
async def test_standalone_roles_verify_database_without_http(monkeypatch):
    monkeypatch.setattr(settings, "PROCESS_ROLE", "worker")
    monkeypatch.setattr(
        verifier, "check_database", AsyncMock(return_value={"ok": True})
    )
    assert await verifier.inspect_runtime() == {
        "ok": True,
        "checks": {"database": {"ok": True}},
    }
