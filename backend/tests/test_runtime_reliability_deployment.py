"""Production role configuration and gateway budgets agree."""

from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
COMPOSE = yaml.safe_load((ROOT / "deploy/docker-compose.prod.yml").read_text())


@pytest.mark.parametrize("role", ["app", "worker", "scheduler"])
def test_every_backend_role_receives_the_shared_runtime_policy(role):
    policy = COMPOSE["x-runtime-reliability"]
    environment = COMPOSE["services"][role]["environment"]
    assert policy
    assert {key: environment[key] for key in policy} == policy
    assert environment["OBSERVABILITY_TOKEN"] == "${OBSERVABILITY_TOKEN:-}"
    assert (
        environment["AI_RATE_LIMIT_FAIL_CLOSED"] == "${AI_RATE_LIMIT_FAIL_CLOSED:-true}"
    )


def test_gateway_and_backend_receive_the_same_ai_timeout():
    gateway = COMPOSE["services"]["nginx"]["environment"]
    assert (
        gateway["AI_PROXY_READ_TIMEOUT_SEC"]
        == COMPOSE["x-runtime-reliability"]["AI_PROXY_READ_TIMEOUT_SEC"]
    )
    config = (ROOT / "deploy/nginx/nginx.conf.template").read_text()
    for location in ("/api/v1/ai/", "/api/v1/ai-import/"):
        blocks = config.split(f"location ^~ {location} {{")[1:]
        assert len(blocks) == 2
        for item in blocks:
            block = item.split("\n    }", 1)[0]
            assert "proxy_next_upstream off;" in block
            assert "proxy_read_timeout ${AI_PROXY_READ_TIMEOUT_SEC" in block
            assert "proxy_set_header X-Forwarded-For $remote_addr;" in block
    admin = config.split("server_name admin.${PRODUCTION_DOMAIN};")[1].split(
        "# API host:"
    )[0]
    assert "location ^~ /api/v1/ai" not in admin
    assert "location ^~ /api/v1/ {" in admin


def test_gateway_records_latency_without_duplicating_app_access_logs():
    config = (ROOT / "deploy/nginx/nginx.conf.template").read_text()
    for variable in [
        "$request_time",
        "$upstream_connect_time",
        "$upstream_header_time",
        "$upstream_response_time",
    ]:
        assert variable in config
    assert config.count("access_log /var/log/nginx/access.log runtime_timing;") == 3
