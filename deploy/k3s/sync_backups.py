#!/usr/bin/env python3
"""Copy encrypted backups to a configured SSH host with pinned host identity."""

import hashlib
import json
from pathlib import Path
import re
import shlex
import stat
import subprocess
import sys

CONFIG = Path("/etc/memograd-backup/offsite.json")
ROOT = Path("/var/backups/memograd-k3s")


def ssh_command():
    ssh = [
        "ssh",
        "-F",
        "/dev/null",
        "-oBatchMode=yes",
        "-oStrictHostKeyChecking=yes",
        "-oIdentitiesOnly=yes",
        "-oIdentityAgent=none",
        "-oForwardAgent=no",
        "-oClearAllForwardings=yes",
        "-oConnectTimeout=10",
        "-oGlobalKnownHostsFile=/dev/null",
        "-oUserKnownHostsFile=/etc/memograd-backup/known_hosts",
        "-i",
        "/etc/memograd-backup/offsite_key",
    ]
    return ssh


def completed_backups():
    directories = []
    for path in sorted(ROOT.glob("sealed-*")):
        if path.is_symlink() or not path.is_dir() or not (path / "COMPLETE").is_file():
            continue
        entries = list(path.iterdir())
        if {p.name for p in entries} != {
            "backup.tar.age",
            "manifest.json",
            "COMPLETE",
        } or any(not stat.S_ISREG(p.lstat().st_mode) for p in entries):
            raise ValueError("regular encrypted backup files required")
        expected = json.loads((path / "manifest.json").read_text())["sha256"]
        with (path / "backup.tar.age").open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() != expected:
                raise ValueError("encrypted backup checksum mismatch")
        directories.append(path)
    if not directories:
        raise ValueError("completed encrypted backups required")
    return directories


def copy_backups(directories, destination):
    base = [
        "rsync",
        "-a",
        "--protect-args",
        "--chmod=D700,F600",
        "-e",
        shlex.join(ssh_command()),
    ]
    sources = [*map(str, directories), destination]
    for filters in (
        ["--exclude=COMPLETE"],
        ["--include=*/", "--include=COMPLETE", "--exclude=*"],
    ):
        subprocess.run(
            base + filters + sources,
            check=True,
            timeout=1800,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


def main():
    try:
        if CONFIG.is_symlink() or CONFIG.stat().st_mode & 0o077:
            raise ValueError("private configuration required")
        config = json.loads(CONFIG.read_text())
        host, user, target = (config[k] for k in ("host", "user", "path"))
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]*", host) or not re.fullmatch(
            r"[a-z_][a-z0-9_-]*", user
        ):
            raise ValueError("invalid SSH destination")
        if (
            not re.fullmatch(r"/[A-Za-z0-9_./-]+", target)
            or ".." in target.split("/")
            or target == "/"
        ):
            raise ValueError("dedicated destination directory required")
        copy_backups(completed_backups(), f"{user}@{host}:{target.rstrip('/')}/")
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        print(
            "Encrypted off-site backup failed; inspect private host configuration.",
            file=sys.stderr,
        )
        return 1
    print("Encrypted backups copied off-site.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
