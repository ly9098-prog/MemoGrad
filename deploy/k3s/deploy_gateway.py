#!/usr/bin/env python3
"""Fixed SSH command for uploading data and running the installed publisher."""

import hashlib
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
from typing import BinaryIO

ROOT = Path("/opt/22408-ai/deploy/k3s")
ARCHIVES = ("backend.oci.tar", "frontend.oci.tar")
FILES = {"request.json", *ARCHIVES}
MAX_ARCHIVE = 2 * 1024**3
RESERVE = 4 * 1024**3
MAX_LAYERS = 256
PUBLIC_STAGES = {
    "preflight",
    "import-and-verify-images",
    "server-dry-run-and-schema-check",
    "pause-maintenance-timers",
    "stop-edge-and-writers",
    "backup-with-writers-stopped",
    "apply-candidate-deployments",
    "start-candidate-writers",
    "restore-public-edge",
    "restore-maintenance-timers",
    "record-release",
    "complete",
}


def private_root(path):
    info = path.lstat()
    if (
        not stat.S_ISDIR(info.st_mode)
        or path.resolve() != path
        or info.st_uid != 0
        or info.st_mode & 0o077
    ):
        raise ValueError("protected deployment directory required")


def layer_offsets(handle: BinaryIO) -> dict[str, tuple[int, int]]:
    layers = {}
    with tarfile.open(fileobj=handle, mode="r:") as archive:
        for member in archive:
            digest = re.fullmatch(
                r"blobs/sha256/([0-9a-f]{64})", member.name.removeprefix("./")
            )
            if (
                digest
                and member.isreg()
                and not member.issparse()
                and member.size >= 1024**2
            ):
                layers[digest[1]] = (member.offset_data, member.size)
                if len(layers) == MAX_LAYERS:
                    break
    return layers


def current_package(generated: Path) -> Path:
    private_root(generated)
    record = json.loads((generated / "CURRENT_IMAGE_RELEASE").read_text())
    directory = Path(record["directory"])
    match = re.fullmatch(r"actions-([0-9]{1,20}-[0-9]{1,6})", directory.name)
    if not match or directory.parent != generated:
        raise ValueError("invalid baseline directory")
    private_root(directory)
    if public_result(directory, match[1])["status"] != "succeeded":
        raise ValueError("baseline release incomplete")
    for name in ARCHIVES:
        info = (directory / name).lstat()
        if (
            not stat.S_ISREG(info.st_mode)
            or info.st_uid != os.geteuid()
            or info.st_mode & 0o077
            or not 0 < info.st_size <= MAX_ARCHIVE
        ):
            raise ValueError("invalid baseline archive")
    return directory


def layer_inventory(generated: Path) -> dict[str, list[str]]:
    directory = current_package(generated)
    request = json.loads((directory / "request.json").read_text())
    inventory = {}
    for name in ARCHIVES:
        expected = request["archives"][name.split(".")[0]]["sha256"]
        with (directory / name).open("rb") as handle:
            if hashlib.file_digest(handle, "sha256").hexdigest() != expected:
                raise ValueError("invalid baseline checksum")
            handle.seek(0)
            inventory[name] = list(layer_offsets(handle))
    return inventory


def copy_exact(source: BinaryIO, target: BinaryIO, count: int) -> None:
    if count < 0:
        raise ValueError("overlapping layers")
    while count:
        chunk = source.read(min(count, 1024**2))
        if not chunk:
            raise ValueError("truncated archive")
        target.write(chunk)
        count -= len(chunk)


def restore_archive(
    directory: Path, source: BinaryIO, member: tarfile.TarInfo, baseline: Path
) -> None:
    header = source.readline(65536)
    plan = json.loads(header)
    if (
        not header.endswith(b"\n")
        or not isinstance(plan, list)
        or len(plan) > MAX_LAYERS
    ):
        raise ValueError("invalid reuse plan")
    request = json.loads((directory / "request.json").read_text())
    expected = request["archives"][member.name.split(".")[0]]["sha256"]
    with (baseline / member.name).open("rb") as original:
        layers = layer_offsets(original)
        size = member.size - len(header) + sum(layers[key][1] for _, key in plan)
        if (
            not 0 < size <= MAX_ARCHIVE
            or shutil.disk_usage(directory).free < size + RESERVE
        ):
            raise ValueError("insufficient space for reconstructed archive")
        with (directory / member.name).open("xb+") as target:
            for offset, key in plan:
                if type(offset) is not int or offset > size:
                    raise ValueError("invalid layer offset")
                copy_exact(source, target, offset - target.tell())
                position, length = layers[key]
                original.seek(position)
                copy_exact(original, target, length)
            copy_exact(source, target, size - target.tell())
            target.flush()
            os.fsync(target.fileno())
            target.seek(0)
            if hashlib.file_digest(target, "sha256").hexdigest() != expected:
                raise ValueError("reconstructed archive checksum mismatch")


def upload(directory, stream, *, incremental=False):
    private_root(directory.parent)
    baseline = current_package(directory.parent) if incremental else None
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
                if incremental and member.name in ARCHIVES:
                    restore_archive(directory, source, member, baseline)
                else:
                    with (directory / member.name).open("xb") as target:
                        shutil.copyfileobj(source, target, length=1024 * 1024)
                        target.flush()
                        os.fsync(target.fileno())
                received.add(member.name)
        request = json.loads((directory / "request.json").read_text())
        if not isinstance(request, dict):
            raise ValueError("invalid release request")
        transport = request.get("transport", "offline")
        if transport not in ("offline", "registry") or (
            incremental and transport != "offline"
        ):
            raise ValueError("unknown image transport")
        expected = {"request.json"} if transport == "registry" else FILES
        if received != expected:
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
            "--property=Type=notify",
            "--property=NotifyAccess=main",
            "--property=TimeoutStartSec=1800",
            "--property=RuntimeMaxSec=1800",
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


def public_result(directory, release_id):
    data = json.loads((directory / "result.json").read_text())
    if (
        not isinstance(data, dict)
        or data["release_id"] != release_id
        or data["status"] not in {"running", "succeeded", "failed"}
        or data["stage"] not in PUBLIC_STAGES
        or type(data["new_writers_started"]) is not bool
        or type(data["recovered"]) is not bool
    ):
        raise ValueError("invalid public release result")
    result = {
        key: data[key]
        for key in (
            "status",
            "stage",
            "release_id",
            "new_writers_started",
            "recovered",
        )
    }
    if "failed_stage" in data:
        failed_stage = data["failed_stage"]
        if not isinstance(failed_stage, str) or failed_stage not in PUBLIC_STAGES:
            raise ValueError("invalid public failure stage")
        result["failed_stage"] = failed_stage
    if "elapsed_seconds" in data:
        elapsed = data["elapsed_seconds"]
        durations = data["stage_durations"]
        if (
            type(elapsed) is not int
            or not 0 <= elapsed <= 86400
            or not isinstance(durations, dict)
            or any(
                stage not in PUBLIC_STAGES
                or type(seconds) is not int
                or not 0 <= seconds <= 86400
                for stage, seconds in durations.items()
            )
        ):
            raise ValueError("invalid public release timings")
        result.update(elapsed_seconds=elapsed, stage_durations=durations)
    return result


def status(directory, release_id):
    state = unit_state(release_id)
    if state.get("ActiveState") == "failed":
        if (directory / "result.json").is_file():
            print(json.dumps(public_result(directory, release_id)))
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
        if (directory / "result.json").is_file():
            print(json.dumps(public_result(directory, release_id)))
        return 0
    if (
        state.get("Result"),
        state.get("ExecMainCode"),
        state.get("ExecMainStatus"),
    ) != ("success", "1", "0"):
        return 20
    data = public_result(directory, release_id)
    if data["status"] != "succeeded":
        return 20
    print(json.dumps(data))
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
    match = re.fullmatch(
        r"(layers|upload-delta|upload|start|status) ([0-9]{1,20}-[0-9]{1,6})",
        sys.argv[1],
    )
    if not match:
        return 2
    operation, release_id = match.groups()
    directory = ROOT / ".generated" / ("actions-" + release_id)
    try:
        if operation == "layers":
            print(json.dumps(layer_inventory(directory.parent)))
        elif operation in ("upload", "upload-delta"):
            upload(directory, sys.stdin.buffer, incremental=operation == "upload-delta")
        elif operation == "start":
            start(directory, release_id)
        else:
            return status(directory, release_id)
    except (
        OSError,
        ValueError,
        TypeError,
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
