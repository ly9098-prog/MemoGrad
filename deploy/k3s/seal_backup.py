#!/usr/bin/env python3
"""Encrypt completed backup sets with an off-host age recovery identity."""

import argparse
from datetime import datetime, timedelta, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile

NAME = re.compile(r"(?:host-)?\d{8}T\d{6}Z-[A-Za-z0-9_]{6,8}")
SEALED_FILES = {"backup.tar.age", "manifest.json", "COMPLETE"}
PARTIAL_FILES = {"backup.tar.age.partial", "backup.tar.age", "manifest.json"}
TEMP_PREFIX = ".seal-tmp-"


def fsync_directory(path):
    descriptor = os.open(path, os.O_RDONLY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def write_private(path, content):
    with path.open("x") as stream:
        stream.write(content)
        stream.flush()
        os.fsync(stream.fileno())
    path.chmod(0o600)


def source_entries(source):
    if not NAME.fullmatch(source.name) or source.is_symlink() or not source.is_dir():
        raise ValueError("native backup directory required")
    entries = list(source.iterdir())
    if not (source / "COMPLETE").is_file() or any(
        not stat.S_ISREG(path.lstat().st_mode) for path in entries
    ):
        raise ValueError("complete regular backup files required")
    info = source.stat()
    if info.st_mode & 0o077 or info.st_uid != os.geteuid():
        raise ValueError("private owned backup directory required")
    return entries


def private_directory(path):
    info = path.lstat()
    if (
        not stat.S_ISDIR(info.st_mode)
        or path.is_symlink()
        or info.st_uid != os.geteuid()
        or info.st_mode & 0o077
    ):
        raise ValueError("private owned backup directory required")
    return info


def remove_stale_temporary(path):
    if not path.name.startswith(TEMP_PREFIX):
        raise ValueError("unexpected temporary directory")
    if not path.exists():
        return
    private_directory(path)
    entries = list(path.iterdir())
    if any(not stat.S_ISREG(entry.lstat().st_mode) for entry in entries) or not {
        entry.name for entry in entries
    }.issubset(SEALED_FILES):
        raise ValueError("unexpected encrypted temporary contents require review")
    shutil.rmtree(path)


def already_sealed(root, source):
    encrypted = root / ("sealed-" + source.name)
    if not encrypted.exists():
        return False
    private_directory(encrypted)
    entries = list(encrypted.iterdir())
    names = {entry.name for entry in entries}
    if any(not stat.S_ISREG(entry.lstat().st_mode) for entry in entries):
        raise ValueError("encrypted backup must contain regular files")
    if names != SEALED_FILES:
        if names.issubset(PARTIAL_FILES):
            shutil.rmtree(encrypted)
            return False
        raise ValueError("existing encrypted set requires review before retry")
    manifest = json.loads((encrypted / "manifest.json").read_text())
    with (encrypted / "backup.tar.age").open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if manifest.get("source") != source.name or manifest.get("sha256") != digest:
        raise ValueError("existing encrypted set failed integrity verification")
    return True


def encrypt_files(entries, recipients, archive):
    process = subprocess.Popen(
        [
            "age",
            "--encrypt",
            "--recipients-file",
            str(recipients),
            "--output",
            str(archive),
        ],
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        with tarfile.open(fileobj=process.stdin, mode="w|") as content:
            for path in entries:
                content.add(path, arcname=path.name, recursive=False)
        process.stdin.close()
        if process.wait(timeout=1200) != 0:
            raise ValueError("age encryption failed")
    except BaseException:
        process.stdin.close()
        process.kill()
        process.wait()
        raise


def seal(source, recipients):
    entries = source_entries(source)
    encrypted = source.parent / ("sealed-" + source.name)
    metadata = {p.name: {"bytes": p.stat().st_size} for p in entries}
    for path in entries:
        with path.open("rb") as stream:
            metadata[path.name]["sha256"] = hashlib.file_digest(
                stream, "sha256"
            ).hexdigest()
    temporary = Path(tempfile.mkdtemp(prefix=TEMP_PREFIX, dir=source.parent))
    archive = temporary / "backup.tar.age"
    try:
        encrypt_files(entries, recipients, archive)
        archive.chmod(0o600)
        with archive.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
            os.fsync(stream.fileno())
        manifest = {"source": source.name, "sha256": digest, "files": metadata}
        write_private(
            temporary / "manifest.json", json.dumps(manifest, indent=2) + "\n"
        )
        write_private(temporary / "COMPLETE", "Encrypted backup completed.\n")
        fsync_directory(temporary)
        temporary.rename(encrypted)
        fsync_directory(source.parent)
    except BaseException:
        shutil.rmtree(temporary, ignore_errors=True)
        raise
    return encrypted


def prune(root, now=None):
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(days=14)
    groups = {False: [], True: []}
    for directory in root.iterdir():
        native_name = directory.name.removeprefix("sealed-")
        if (
            directory.name == native_name
            or not NAME.fullmatch(native_name)
            or directory.is_symlink()
            or not directory.is_dir()
        ):
            continue
        if {p.name for p in directory.iterdir()} != {
            "backup.tar.age",
            "manifest.json",
            "COMPLETE",
        }:
            continue
        if any(not stat.S_ISREG(p.lstat().st_mode) for p in directory.iterdir()):
            continue
        timestamp = datetime.strptime(
            native_name.removeprefix("host-")[:16], "%Y%m%dT%H%M%SZ"
        ).replace(tzinfo=timezone.utc)
        groups[native_name.startswith("host-")].append((timestamp, directory))
    for group in groups.values():
        for timestamp, directory in sorted(group, reverse=True)[3:]:
            if timestamp < cutoff:
                shutil.rmtree(directory)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "root", type=Path, nargs="?", default=Path("/var/backups/memograd-k3s")
    )
    parser.add_argument(
        "--recipients", type=Path, default=Path("/etc/memograd-backup/recipients")
    )
    parser.add_argument("--remove-plaintext", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    try:
        if (
            not args.root.is_absolute()
            or args.root.resolve() != args.root
            or args.root.stat().st_mode & 0o077
        ):
            raise ValueError("private real backup root required")
        if not args.recipients.is_file():
            raise ValueError("off-host recovery recipient required")
        with (args.root / ".seal.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            for candidate in args.root.iterdir():
                if candidate.name.startswith(TEMP_PREFIX):
                    remove_stale_temporary(candidate)
            for source in sorted(args.root.iterdir()):
                if (
                    NAME.fullmatch(source.name)
                    and source.is_dir()
                    and not source.is_symlink()
                    and (source / "COMPLETE").is_file()
                ):
                    source_entries(source)
                    if not already_sealed(args.root, source):
                        seal(source, args.recipients)
                    if args.remove_plaintext:
                        shutil.rmtree(source)
            prune(args.root)
    except (OSError, ValueError, tarfile.TarError, subprocess.SubprocessError):
        print(
            "Backup encryption failed; original backups retained for review.",
            file=sys.stderr,
        )
        return 1
    print("Completed backups encrypted with the off-host recovery recipient.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
