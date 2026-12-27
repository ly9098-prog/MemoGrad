#!/usr/bin/env python3
"""Private host backup: online SQLite snapshot, keys, configuration and media."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import stat
import sys
import tarfile
import tempfile
from contextlib import closing
from datetime import datetime, timedelta, timezone

K3S_SERVER = Path("/var/lib/rancher/k3s/server")
DATA_ROOT = Path("/var/lib/memograd-k3s")
CONFIG_FILES = {
    "k3s-config.yaml": Path("/etc/rancher/k3s/config.yaml"),
    "server-token": K3S_SERVER / "token",
    "encryption-config.json": K3S_SERVER / "cred/encryption-config.json",
    "backend.env": Path("/opt/22408-ai/backend/.env"),
    "security.json": Path("/opt/22408-ai/deploy/k3s/.generated/security.json"),
    "docker-compose.prod.yml": Path("/opt/22408-ai/deploy/docker-compose.prod.yml"),
    "nginx.conf.template": Path("/opt/22408-ai/deploy/nginx/nginx.conf.template"),
}
MEDIA_VOLUMES = (
    "staging_data",
    "exports_data",
    "question_assets_data",
    "formulas_data",
    "avatars_data",
    "notification_images_data",
)
CERTIFICATES = Path("/opt/22408-ai/cert")
BACKUP_NAME = re.compile(r"^(host-)?(\d{8}T\d{6}Z)-[A-Za-z0-9_]{6,8}$")


def prune_completed(backup_root, now=None):
    """Retain 14 days and at least three complete sets of each backup type."""
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(days=14)
    groups = {"host": [], "database": []}
    for path in backup_root.iterdir():
        match = BACKUP_NAME.fullmatch(path.name)
        if not match or path.is_symlink() or not path.is_dir():
            continue
        marker = path / "COMPLETE"
        try:
            if not stat.S_ISREG(marker.lstat().st_mode):
                continue
            timestamp = datetime.strptime(match[2], "%Y%m%dT%H%M%SZ").replace(
                tzinfo=timezone.utc
            )
        except (FileNotFoundError, ValueError):
            continue
        kind = "host" if match[1] else "database"
        expected = (
            {"state.db", "files.tar.gz", "manifest.json", "COMPLETE", *CONFIG_FILES}
            if kind == "host"
            else {"postgres.dump", "redis.rdb", "COMPLETE"}
        )
        # Leave incomplete sets, foreign files and symlink entries untouched.
        entries = list(path.iterdir())
        accepted = (
            [expected]
            if kind == "host"
            else [expected, expected | {"postgres-globals.sql"}]
        )
        if {entry.name for entry in entries} not in accepted or any(
            not stat.S_ISREG(entry.lstat().st_mode) for entry in entries
        ):
            continue
        groups[kind].append((timestamp, path))
    removed = 0
    for entries in groups.values():
        for timestamp, path in sorted(entries, reverse=True)[3:]:
            if timestamp < cutoff:
                shutil.rmtree(path)
                removed += 1
    return removed


def snapshot(backup_root):
    if os.geteuid() != 0:
        raise ValueError("root required")
    if not backup_root.is_absolute():
        raise ValueError("absolute backup directory required")
    os.umask(0o077)
    backup_root.mkdir(mode=0o700, parents=True, exist_ok=True)
    if backup_root.is_symlink() or backup_root.stat().st_mode & 0o077:
        raise ValueError("backup root must be private")
    timestamp = datetime.now(timezone.utc).strftime("host-%Y%m%dT%H%M%SZ-")
    target = Path(tempfile.mkdtemp(prefix=timestamp, dir=backup_root))
    # SQLite's backup API includes committed WAL data without stopping K3s.
    source_path = K3S_SERVER / "db/state.db"
    with closing(
        sqlite3.connect(source_path.as_uri() + "?mode=ro", uri=True)
    ) as source:
        with closing(sqlite3.connect(target / "state.db")) as destination:
            source.backup(destination)
            if destination.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                raise ValueError("SQLite backup check failed")
            # A sqlite3 context manager commits but does not close connections.
            # Finish destination WAL/checkpoint work before hashing any files.
            if destination.execute("PRAGMA journal_mode=DELETE").fetchone() != (
                "delete",
            ):
                raise ValueError("SQLite backup must be a standalone database")
    for name, source in CONFIG_FILES.items():
        shutil.copyfile(source, target / name)
        (target / name).chmod(0o600)
    # Media and database backups are distinct time points, not an atomic set.
    with tarfile.open(target / "files.tar.gz", "x:gz", compresslevel=1) as archive:
        for name in MEDIA_VOLUMES:
            archive.add(DATA_ROOT / name, arcname=name)
        archive.add(CERTIFICATES, arcname="certificates")
    manifest = {}
    for path in sorted(target.iterdir()):
        path.chmod(0o600)
        with path.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        manifest[path.name] = {"sha256": digest, "bytes": path.stat().st_size}
    (target / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    (target / "COMPLETE.partial").write_text("Host backup completed.\n")
    (target / "COMPLETE.partial").rename(target / "COMPLETE")
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "backup_root", type=Path, nargs="?", default=Path("/var/backups/memograd-k3s")
    )
    args = parser.parse_args()
    try:
        target = snapshot(args.backup_root)
        removed = prune_completed(args.backup_root)
    except (OSError, ValueError, sqlite3.Error, tarfile.TarError):
        print(
            "Host backup failed; incomplete output retained without COMPLETE.",
            file=sys.stderr,
        )
        return 1
    print(f"Private host backup created: {target}")
    print(f"Expired complete backup sets removed: {removed}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
