"""Credential policy for the Compose Redis backup/restore scripts.

The production Redis disables the default user and only exposes a restricted
`app` user plus a full `maintenance` user (see `deploy/docker-compose.prod.yml`
and `deploy/k3s/hardening.py`). A bare `redis-cli` inside that container returns
NOAUTH and `app` is denied CONFIG/BGSAVE, so both scripts must address the
maintenance account. This guard is static (no docker) and also pins that the
password never appears in the command line.
"""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SCRIPTS = (
    ROOT / "deploy" / "scripts" / "redis_backup.sh",
    ROOT / "deploy" / "scripts" / "redis_restore.sh",
)


def _redis_cli_calls(path: Path) -> list[str]:
    return [
        line.strip()
        for line in path.read_text(encoding="utf-8").splitlines()
        if "redis-cli" in line and not line.lstrip().startswith("#")
    ]


def test_every_redis_cli_call_authenticates():
    for path in SCRIPTS:
        calls = _redis_cli_calls(path)
        assert calls, path.name
        for call in calls:
            if '-p "$HELPER_PORT"' in call:
                # The restore helper runs its own redis-server with the default
                # user enabled and no password; credentials there would
                # fail with WRONGPASS.
                continue
            assert '--user "$REDIS_MAINTENANCE_USER"' in call, (path.name, call)
            # The password comes from REDISCLI_AUTH inside the container.
            assert " -a " not in call, (path.name, call)
            assert "REDISCLI_AUTH=" not in call, (path.name, call)


def test_scripts_do_not_pin_a_maintenance_secret():
    for path in SCRIPTS:
        text = path.read_text(encoding="utf-8")
        assert "REDIS_MAINTENANCE_PASSWORD=" not in text, path.name


def test_ping_gate_matches_the_reply_not_the_exit_code():
    """`redis-cli` exits 0 on NOAUTH/WRONGPASS and prints the error text.

    Reproduced with redis 7.2.5: an unauthenticated `PING` prints
    ``NOAUTH Authentication required.`` and returns status 0, so a
    ``ping >/dev/null || error`` gate never fires on an authentication failure
    and every later LASTSAVE/CONFIG GET returns that text as data.
    """
    backup = SCRIPTS[0].read_text(encoding="utf-8")
    assert "redis_cli ping 2>/dev/null | grep -qx PONG" in backup
    assert "redis_cli ping >/dev/null" not in backup

    restore = SCRIPTS[1].read_text(encoding="utf-8")
    assert "until redis_cli PING 2>/dev/null | grep -qx PONG; do" in restore
    assert "until redis_cli PING >/dev/null" not in restore
