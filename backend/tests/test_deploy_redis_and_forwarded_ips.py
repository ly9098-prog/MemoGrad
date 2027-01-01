"""Deployment guards: Compose Redis authentication and proxy trust scope.

Both are defence-in-depth boundaries that only exist in configuration, so they
are pinned here: the fallback Compose Redis must not be reachable without a
credential (it holds the JWT blacklist/nbf keys), and the application must not
trust `X-Forwarded-For` from an arbitrary peer.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
COMPOSE = ROOT / "deploy" / "docker-compose.prod.yml"
DOCKERFILE = ROOT / "backend" / "docker" / "Dockerfile"


@pytest.fixture(scope="module")
def compose() -> dict:
    return yaml.safe_load(COMPOSE.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def redis_service(compose: dict) -> dict:
    return compose["services"]["redis"]


# ── Compose Redis authentication (mirrors the K3s ACL profile) ──


def test_redis_service_requires_a_password(redis_service: dict):
    env = redis_service["environment"]
    assert "REDIS_PASSWORD" in env
    # Required, not defaulted: an empty Redis password would silently disable
    # authentication instead of failing the deployment.
    assert ":?" in env["REDIS_PASSWORD"]


def test_redis_start_script_disables_default_user_and_pins_aclfile(
    redis_service: dict,
):
    command = redis_service["command"]
    assert command[0] == "sh"
    script = command[2]
    assert "user default off" in script
    assert "--aclfile /tmp/users.acl" in script
    # The digest is what lands in the ACL file, so the plaintext Password never
    # reaches disk or the server's process arguments.
    assert "sha256sum" in script
    assert "umask 077" in script
    # Denied administrative commands match deploy/k3s/hardening.py.
    for denied in ("-config", "-flushall", "-flushdb", "-shutdown", "-acl"):
        assert denied in script, denied


def test_redis_defines_a_maintenance_user_for_backup_and_restore(
    redis_service: dict,
):
    """`app` cannot run CONFIG/BGSAVE, so backups need a separate full account."""
    script = redis_service["command"][2]
    assert "user maintenance on #%s ~* &* +@all" in script
    env = redis_service["environment"]
    assert "${REDIS_MAINTENANCE_PASSWORD:?" in env["REDIS_MAINTENANCE_PASSWORD"]
    # redis-cli inside the container (docker compose exec) reads the credential
    # from the environment instead of a command-line argument.
    assert env["REDISCLI_AUTH"].startswith("${REDIS_MAINTENANCE_PASSWORD:?")
    assert env["REDIS_USERNAME"] == "maintenance"
    # The maintenance digest must be derived from its own secret, never reused
    # from REDIS_PASSWORD.
    assert "$$REDIS_MAINTENANCE_PASSWORD" in script
    assert "REDISCLI_AUTH" not in script


def test_redis_healthcheck_authenticates_as_the_app_user(redis_service: dict):
    test = redis_service["healthcheck"]["test"]
    assert test[0] == "CMD-SHELL"
    assert "--user app" in test[1]
    assert "--no-auth-warning" in test[1]
    assert "ping" in test[1]


def test_every_backend_service_requires_an_explicit_redis_url(compose: dict):
    for name in ("app", "worker", "scheduler"):
        value = compose["services"][name]["environment"]["REDIS_URL"]
        assert value.startswith("${REDIS_URL:?"), name


def test_passwordless_redis_url_is_gone_from_the_compose_profile():
    text = COMPOSE.read_text(encoding="utf-8")
    assert "redis://redis:6379/0" not in text


# ── Proxy trust scope ──
#
# These cases are static: they pin the configured value, not uvicorn's parsing.
# The local dev interpreter may carry uvicorn 0.29, whose ProxyHeadersMiddleware
# compares `trusted_hosts` as literal strings (`'10.42.0.7' in {'10.42.0.0/16'}`
# is False), while production pins uvicorn 0.54 where `_TrustedHosts` parses CIDR
# ranges. Do not draw behaviour conclusions from a local X-Forwarded-For
# assertion; the lock file version decides production behaviour.


def test_dockerfile_does_not_trust_every_forwarding_peer():
    text = DOCKERFILE.read_text(encoding="utf-8")
    assert "--forwarded-allow-ips=*" not in text

    match = re.search(r"--forwarded-allow-ips=\$\{FORWARDED_ALLOW_IPS:-([^}]+)\}", text)
    assert match, "forwarded-allow-ips must keep an overridable default"
    cidrs = match.group(1).split(",")
    assert cidrs[0] == "127.0.0.1/32"
    # Only concrete hops may be trusted: the Docker bridge pool Compose assigns
    # from, plus the k3s pod/service CIDRs.
    assert set(cidrs) == {
        "127.0.0.1/32",
        "172.16.0.0/12",
        "10.42.0.0/16",
        "10.43.0.0/16",
    }
    # RFC1918 wholesale is gone: 10.0.0.0/8 also covers corporate VPN clients and
    # 192.168.0.0/16 covers ordinary LANs, so trusting them would let any host on
    # those networks rewrite X-Forwarded-For and skew the IP-keyed limits.
    assert "10.0.0.0/8" not in cidrs
    assert "192.168.0.0/16" not in cidrs
