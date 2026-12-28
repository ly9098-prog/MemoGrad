"""Local liveness markers for standalone worker and scheduler event loops."""

import argparse
import asyncio
import json
import logging
import os
import time
from contextlib import asynccontextmanager, suppress
from pathlib import Path

ROLE_HEALTH_PROTOCOL = 1
HEARTBEAT_INTERVAL_SEC = 10
logger = logging.getLogger("app.role_health")


def _process_start(pid: int) -> str:
    return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[19]


def write_role_health(path: Path, role: str, healthy: bool) -> None:
    value = {
        "protocol": ROLE_HEALTH_PROTOCOL,
        "pid": os.getpid(),
        "started_at": _process_start(os.getpid()),
        "updated_at": time.monotonic(),
        "role": role,
        "healthy": healthy,
    }
    temporary = path.with_suffix(".tmp")
    try:
        descriptor = os.open(
            temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600
        )
        with os.fdopen(descriptor, "w") as output:
            json.dump(value, output)
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def check_role_health(role: str) -> bool:
    try:
        data = json.loads(Path(os.environ["ROLE_HEALTH_FILE"]).read_text())
        return (
            data["protocol"] == ROLE_HEALTH_PROTOCOL
            and data["role"] == role
            and data["healthy"] is True
            and 0 <= time.monotonic() - data["updated_at"] < 45
            and _process_start(data["pid"]) == data["started_at"]
        )
    except (OSError, ValueError, KeyError, TypeError, IndexError):
        return False


async def _heartbeat(path: Path, role: str, registry) -> None:
    failed = False
    while True:
        try:
            write_role_health(path, role, registry.healthy)
        except OSError as error:
            if not failed:
                logger.warning(
                    "Role heartbeat write failed role=%s error_type=%s",
                    role,
                    type(error).__name__,
                )
            failed = True
        else:
            if failed:
                logger.info("Role heartbeat write recovered role=%s", role)
            failed = False
        await asyncio.sleep(HEARTBEAT_INTERVAL_SEC)


@asynccontextmanager
async def monitor_role_health(role: str, registry):
    configured = os.environ.get("ROLE_HEALTH_FILE")
    if not configured:
        yield
        return
    path = Path(configured)
    task = asyncio.create_task(
        _heartbeat(path, role, registry), name="role-health-heartbeat"
    )
    try:
        await asyncio.sleep(0)
        yield
    finally:
        task.cancel()
        try:
            with suppress(asyncio.CancelledError):
                await task
        finally:
            try:
                path.unlink(missing_ok=True)
            except OSError as error:
                logger.warning(
                    "Role heartbeat cleanup failed role=%s error_type=%s",
                    role,
                    type(error).__name__,
                )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", choices=("worker", "scheduler"), required=True)
    args = parser.parse_args()
    return 0 if check_role_health(args.check) else 1


if __name__ == "__main__":
    raise SystemExit(main())
