#!/usr/bin/env python3
"""Inventory Docker state, then copy stopped volumes into a NEW K3s data root.

Never stops containers, deletes a volume, or overwrites a destination. Run the
copy command only during the authorized production maintenance window.
"""

import argparse
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
from datetime import datetime, timezone

from render import (
    COMPLETION_MARKER,
    MARKER,
    SERVICES,
    STATE_DIR,
    VOLUMES,
    image_ref,
    private_json,
)

MARKER_CONTENT = b"verified offline copy\n"
COMPLETION_CONTENT = b"all volumes verified offline\n"


def docker(*args):
    return subprocess.check_output(
        ["docker", *args], text=True, stderr=subprocess.DEVNULL
    ).strip()


def config_hash(config):
    return hashlib.sha256(json.dumps(config, sort_keys=True).encode()).hexdigest()


def _docker_volume_names():
    output = docker("volume", "ls", "--format", "{{.Name}}")
    return {line for line in output.splitlines() if line}


def _local_node_addresses():
    """Addresses this host answers on, for the proxy-trust list (render.py).

    The edge Nginx runs with hostNetwork, so the app container sees the node
    address as its peer; capturing the addresses here (the inventory step runs
    on the node itself) lets ``render.py`` build ``--forwarded-allow-ips``
    without a manual step. Link-local and unspecified values are skipped, and a
    lookup failure only leaves the list empty: ``render.py`` then falls back to
    its defaults, which must be verified before the first deploy.
    """
    found = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None):
            found.add(info[4][0])
    except OSError:
        pass
    addresses = []
    for value in sorted(found):
        try:
            address = ipaddress.ip_address(value)
        except ValueError:
            continue
        if address.is_loopback or address.is_link_local or address.is_unspecified:
            continue
        addresses.append(address.compressed)
    return addresses


def inventory(config):
    result = {
        "hostname": socket.gethostname(),
        "node_addresses": _local_node_addresses(),
        "compose_sha256": config_hash(config),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "volumes": {},
        "absent_volumes": {},
        "images": {},
    }
    existing = _docker_volume_names()
    for name in VOLUMES:
        actual = config["volumes"][name]["name"]
        if actual not in existing:
            if name == "backup_data":
                result["volumes"][name] = None
                result["absent_volumes"][name] = actual
                continue
            raise ValueError(f"required source volume is missing: {name}")
        info = json.loads(docker("volume", "inspect", actual))[0]
        if info["Driver"] != "local" or info.get("Options"):
            raise ValueError("only ordinary local Docker volumes are supported")
        result["volumes"][name] = {"name": actual, "source": info["Mountpoint"]}
    for name in ("postgres", "redis", "nginx"):
        ids = docker(
            "ps",
            "-aq",
            "--filter",
            f"label=com.docker.compose.project={config['name']}",
            "--filter",
            f"label=com.docker.compose.service={name}",
        ).splitlines()
        if len(ids) != 1:
            raise ValueError(
                "expected exactly one source container for each stateful/edge service"
            )
        container = json.loads(docker("inspect", ids[0]))[0]
        details = json.loads(docker("image", "inspect", container["Image"]))[0]
        digests = details.get("RepoDigests") or []
        if not digests:
            raise ValueError("source dependency images must have registry digests")
        result["images"][name] = image_ref(digests[0])
    return result


def _require_real_directory(path, label):
    path = Path(path)
    if not path.is_absolute() or ".." in path.parts:
        raise ValueError(f"{label} must be an absolute normalized path")
    parts = path.parts
    current = Path(parts[0])
    try:
        info = current.lstat()
    except OSError as exc:
        raise ValueError(f"{label} must exist without symlink ancestors") from exc
    if not stat.S_ISDIR(info.st_mode):
        raise ValueError(f"{label} must be a real directory")
    for part in parts[1:]:
        current /= part
        try:
            info = current.lstat()
        except OSError as exc:
            raise ValueError(f"{label} must exist without symlink ancestors") from exc
        if stat.S_ISLNK(info.st_mode):
            raise ValueError(f"{label} must not contain symlink ancestors")
        if not stat.S_ISDIR(info.st_mode):
            raise ValueError(f"{label} must be a real directory")
    return path


def _reject_source_marker(source):
    try:
        (source / MARKER).lstat()
    except FileNotFoundError:
        return
    raise ValueError("source contains a prior migration marker; manual review required")


def _matches_identity(path, identity):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return False
    return stat.S_ISREG(info.st_mode) and (info.st_dev, info.st_ino) == identity


def _fsync_directory(directory):
    flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0)
    fd = os.open(directory, flags)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def _publish_atomic(directory, filename, content):
    directory = _require_real_directory(directory, "marker directory")
    target = directory / filename
    try:
        target.lstat()
    except FileNotFoundError:
        pass
    else:
        raise FileExistsError(f"marker already exists: {target}")
    fd, temp_name = tempfile.mkstemp(prefix=f".{filename}.", dir=directory)
    temp = Path(temp_name)
    identity = None
    try:
        with os.fdopen(fd, "wb", closefd=True) as out:
            fd = -1
            out.write(content)
            out.flush()
            os.fchmod(out.fileno(), 0o444)
            os.fsync(out.fileno())
            temp_info = os.fstat(out.fileno())
        identity = (temp_info.st_dev, temp_info.st_ino)
        os.link(temp, target, follow_symlinks=False)
        info = target.lstat()
        if not stat.S_ISREG(info.st_mode) or (info.st_dev, info.st_ino) != identity:
            raise ValueError("published marker does not match its temporary file")
        temp.unlink()
        _fsync_directory(directory)
        return target, identity
    except BaseException:
        if fd >= 0:
            os.close(fd)
        if identity is not None and _matches_identity(target, identity):
            target.unlink()
        try:
            temp.unlink()
        except FileNotFoundError:
            pass
        raise


def _rollback_markers(created):
    directories = set()
    for path, identity in reversed(created):
        if _matches_identity(path, identity):
            path.unlink()
            directories.add(path.parent)
    for directory in directories:
        _fsync_directory(directory)


def manifest_tree(root, allow_marker=False):
    """Check data, modes and ownership; reject unsupported special/external files."""
    root = _require_real_directory(root, "volume root")
    marker = root / MARKER
    records = {}
    for path in [root, *sorted(root.rglob("*"))]:
        info = path.lstat()
        if allow_marker and path == marker:
            if stat.S_ISLNK(info.st_mode) or not stat.S_ISREG(info.st_mode):
                raise ValueError("migration marker must be a regular non-symlink file")
            continue
        record = [stat.S_IMODE(info.st_mode), info.st_uid, info.st_gid]
        if stat.S_ISLNK(info.st_mode):
            try:
                path.resolve(strict=True).relative_to(root)
            except (OSError, RuntimeError) as exc:
                raise ValueError(
                    "volume contains a broken or cyclic symbolic link"
                ) from exc
            except ValueError as exc:
                raise ValueError("volume contains an external symbolic link") from exc
            record.extend(["link", os.readlink(path)])
        elif stat.S_ISDIR(info.st_mode):
            record.append("dir")
        elif stat.S_ISREG(info.st_mode):
            digest = hashlib.sha256()
            flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
            try:
                fd = os.open(path, flags)
            except OSError as exc:
                raise ValueError("volume file changed during verification") from exc
            try:
                opened = os.fstat(fd)
                if (
                    not stat.S_ISREG(opened.st_mode)
                    or (opened.st_dev, opened.st_ino) != (info.st_dev, info.st_ino)
                    or (opened.st_size, opened.st_mtime_ns, opened.st_ctime_ns)
                    != (info.st_size, info.st_mtime_ns, info.st_ctime_ns)
                ):
                    raise ValueError("volume file changed during verification")
                with os.fdopen(fd, "rb", closefd=False) as source:
                    for block in iter(lambda: source.read(1024 * 1024), b""):
                        digest.update(block)
                after = os.fstat(fd)
                if (after.st_size, after.st_mtime_ns, after.st_ctime_ns) != (
                    opened.st_size,
                    opened.st_mtime_ns,
                    opened.st_ctime_ns,
                ):
                    raise ValueError("volume file changed during verification")
            finally:
                os.close(fd)
            record.extend(["file", opened.st_size, digest.hexdigest()])
        else:
            raise ValueError("volume contains unsupported special files")
        records[str(path.relative_to(root))] = record
    return records


def require_stopped(record):
    for item in record["volumes"].values():
        if not item:
            continue
        current = json.loads(docker("volume", "inspect", item["name"]))[0]
        if current["Mountpoint"] != item["source"]:
            raise ValueError("source volume changed since inventory")
        if docker("ps", "-q", "--filter", f"volume={item['name']}"):
            raise ValueError(
                "source volumes are still mounted by running Docker containers"
            )
    for name in SERVICES:
        if docker(
            "ps",
            "-q",
            "--filter",
            f"label=com.docker.compose.project={record['project']}",
            "--filter",
            f"label=com.docker.compose.service={name}",
        ):
            raise ValueError(
                "all source business services must be stopped before copying"
            )


def _require_absent_volumes_still_absent(record):
    absent = []
    for name in VOLUMES:
        if record["volumes"][name] is not None:
            continue
        mapping = record.get("absent_volumes")
        if not isinstance(mapping, dict) or not mapping.get(name):
            raise ValueError(
                f"inventory lacks the recorded Docker name for absent volume {name}"
            )
        absent.append(mapping[name])
    if not absent:
        return
    existing = _docker_volume_names()
    appeared = sorted(name for name in absent if name in existing)
    if appeared:
        raise ValueError(
            f"previously absent source volume now exists: {', '.join(appeared)}"
        )


def copy_volumes(record, data_root):
    if os.geteuid() != 0:
        raise ValueError("copy requires root to preserve numeric ownership")
    if record["hostname"] != socket.gethostname():
        raise ValueError("inventory belongs to a different host")
    if not data_root.is_absolute() or ".." in data_root.parts or data_root == Path("/"):
        raise ValueError("a dedicated absolute destination is required")
    try:
        data_root.lstat()
    except FileNotFoundError:
        pass
    else:
        raise ValueError("destination already exists; it will never be overwritten")
    parent = _require_real_directory(data_root.parent, "destination parent")
    sources = {}
    for name, item in record["volumes"].items():
        if not item:
            continue
        source = _require_real_directory(item["source"], f"source volume {name}")
        _reject_source_marker(source)
        sources[name] = source
        if data_root.resolve().is_relative_to(source):
            raise ValueError("destination must not be inside any source volume")
    _require_absent_volumes_still_absent(record)
    require_stopped(record)
    size = 0
    for source in sources.values():
        size += int(
            subprocess.check_output(
                ["du", "-sb", "--", str(source)], text=True
            ).split()[0]
        )
    if shutil.disk_usage(parent).free < size + 8 * 1024**3:
        raise ValueError("insufficient free space for a full copy plus 8 GiB reserve")
    data_root.mkdir(mode=0o700)
    source_manifests = {}
    for name in VOLUMES:
        item = record["volumes"][name]
        destination = data_root / name
        if item:
            source = sources[name]
            _reject_source_marker(source)
            before = manifest_tree(source)
            source_manifests[name] = before
            subprocess.run(
                ["cp", "-a", "--reflink=auto", "--", str(source), str(destination)],
                check=True,
            )
            destination = _require_real_directory(destination, f"copied volume {name}")
            if manifest_tree(destination) != before or manifest_tree(source) != before:
                raise ValueError("copy verification failed or source data changed")
        else:
            destination.mkdir(mode=0o700)
            _require_real_directory(destination, f"empty volume {name}")
        require_stopped(record)
        print(f"Verified {name}")
    require_stopped(record)
    for name, before in source_manifests.items():
        _reject_source_marker(sources[name])
        if manifest_tree(sources[name]) != before:
            raise ValueError(f"source volume {name} changed after copy")
    _require_absent_volumes_still_absent(record)
    # All volumes must pass before any migration readiness marker is published.
    private_json(data_root / "migration-inventory.json", record)
    state_directory = data_root / STATE_DIR
    state_directory.mkdir(mode=0o755)
    state_directory = _require_real_directory(
        state_directory, "migration state directory"
    )
    state_directory.chmod(0o755)
    _fsync_directory(data_root)
    created = []
    try:
        for name in VOLUMES:
            created.append(_publish_atomic(data_root / name, MARKER, MARKER_CONTENT))
        created.append(
            _publish_atomic(state_directory, COMPLETION_MARKER, COMPLETION_CONTENT)
        )
    except BaseException:
        _rollback_markers(created)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    inv = sub.add_parser("inventory")
    inv.add_argument("--compose-json", type=Path, required=True)
    inv.add_argument("--output", type=Path, required=True)
    cp = sub.add_parser("copy")
    cp.add_argument("--inventory", type=Path, required=True)
    cp.add_argument("--data-root", type=Path, default=Path("/var/lib/memograd-k3s"))
    cp.add_argument(
        "--confirm-host-writers-stopped", action="store_true", required=True
    )
    args = parser.parse_args()
    try:
        if args.command == "inventory":
            config = json.loads(args.compose_json.read_text())
            record = inventory(config)
            record["project"] = config["name"]
            private_json(args.output, record)
            print("Inventory recorded. No containers or data were changed.")
        else:
            copy_volumes(json.loads(args.inventory.read_text()), args.data_root)
    except (ValueError, KeyError, OSError, subprocess.SubprocessError):
        print(
            "Migration preparation failed. Check source services, inventory, space and NEW destination; "
            "existing data was not removed. Do not retry against a partial destination.",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
