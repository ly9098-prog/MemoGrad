#!/usr/bin/env python3
"""Fixed SSH command for uploading data and running the installed publisher."""

import json
import os
from pathlib import Path
import re
import resource
import shutil
import stat
import subprocess
import sys
import tarfile

ROOT = Path("/opt/22408-ai/deploy/k3s")
FILES = {"request.json", "backend.oci.tar", "frontend.oci.tar"}
MAX_ARCHIVE = 2 * 1024**3
RESERVE = 4 * 1024**3


def private_root(path):
    info = path.lstat()
    if (
        not stat.S_ISDIR(info.st_mode)
        or path.resolve() != path
        or info.st_uid != 0
        or info.st_mode & 0o077
    ):
        raise ValueError("protected deployment directory required")


def upload(directory, stream):
    private_root(directory.parent)
    directory.mkdir(mode=0o700)
    try:
        received = set()
        total = 0
        with tarfile.open(fileobj=stream, mode="r|") as archive:
            for member in archive:
                if (
                    member.name not in FILES
                    or member.name in received
                    or not member.isfile()
                ):
                    raise ValueError("unexpected package member")
                limit = 64 * 1024 if member.name == "request.json" else MAX_ARCHIVE
                total += member.size
                if (
                    member.size < 1
                    or member.size > limit
                    or total > 2 * MAX_ARCHIVE + 65536
                ):
                    raise ValueError("package exceeds size limit")
                if shutil.disk_usage(directory).free < member.size + RESERVE:
                    raise ValueError("insufficient disk reserve")
                source = archive.extractfile(member)
                with (directory / member.name).open("xb") as target:
                    shutil.copyfileobj(source, target, length=1024 * 1024)
                    target.flush()
                    os.fsync(target.fileno())
                received.add(member.name)
        if received != FILES:
            raise ValueError("incomplete package")
        (directory / "UPLOADED").touch(mode=0o600, exist_ok=False)
    except BaseException:
        shutil.rmtree(directory, ignore_errors=True)
        raise


def start(directory, release_id):
    private_root(directory)
    if not (directory / "UPLOADED").is_file():
        raise ValueError("complete upload required")
    subprocess.run(
        [
            "systemd-run",
            "--no-block",
            "--unit=memograd-release-" + release_id,
            "--property=Type=oneshot",
            "--property=TimeoutStartSec=1800",
            "--property=TimeoutStopSec=180",
            "--property=RemainAfterExit=yes",
            "--property=MemoryMax=512M",
            "--property=MemorySwapMax=0",
            "--property=TasksMax=128",
            "--property=CPUQuota=100%",
            "/usr/bin/python3",
            "-I",
            str(ROOT / "release.py"),
            "--request",
            str(directory / "request.json"),
            "--execute",
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def unit_state(release_id):
    result = subprocess.run(
        [
            "systemctl",
            "show",
            "memograd-release-" + release_id + ".service",
            "--property=LoadState,ActiveState,SubState,Result,ExecMainCode,ExecMainStatus,ExecMainStartTimestampMonotonic",
        ],
        text=True,
        capture_output=True,
        check=True,
    )
    state = dict(
        line.split("=", 1) for line in result.stdout.splitlines() if "=" in line
    )
    return state


def status(directory, release_id):
    state = unit_state(release_id)
    if state.get("ActiveState") == "failed":
        return 20
    if (
        state.get("LoadState") != "loaded"
        or int(state.get("ExecMainStartTimestampMonotonic", "0")) == 0
    ):
        return 0
    if (state.get("ActiveState"), state.get("SubState")) not in (
        ("active", "exited"),
        ("inactive", "dead"),
    ):
        return 0
    if (
        state.get("Result"),
        state.get("ExecMainCode"),
        state.get("ExecMainStatus"),
    ) != ("success", "1", "0"):
        return 20
    data = json.loads((directory / "result.json").read_text())
    if data.get("status") != "succeeded" or data.get("release_id") != release_id:
        return 20
    print(
        json.dumps(
            {
                key: data[key]
                for key in (
                    "status",
                    "stage",
                    "release_id",
                    "new_writers_started",
                    "recovered",
                )
            }
        )
    )
    return 10


def main():
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_AS, (256 * 1024**2, 256 * 1024**2))
    resource.setrlimit(resource.RLIMIT_CPU, (120, 120))
    resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_ARCHIVE, MAX_ARCHIVE))
    os.environ.clear()
    os.environ.update(
        PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
        LANG="C.UTF-8",
    )
    if os.geteuid() != 0 or len(sys.argv) != 2:
        return 2
    match = re.fullmatch(r"(upload|start|status) ([0-9]{1,20}-[0-9]{1,6})", sys.argv[1])
    if not match:
        return 2
    operation, release_id = match.groups()
    directory = ROOT / ".generated" / ("actions-" + release_id)
    try:
        if operation == "upload":
            upload(directory, sys.stdin.buffer)
        elif operation == "start":
            start(directory, release_id)
        else:
            return status(directory, release_id)
    except (
        OSError,
        ValueError,
        KeyError,
        tarfile.TarError,
        subprocess.SubprocessError,
        MemoryError,
    ):
        print("Deployment gateway operation failed.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
