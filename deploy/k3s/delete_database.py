#!/usr/bin/env python3
"""Back up and remove exactly one unused temporary database, without FORCE."""

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

PROTECTED = {"postgraduate", "postgres", "template0", "template1"}


def validate_target(name):
    if name in PROTECTED or not re.fullmatch(r"[a-z][a-z0-9_]{0,62}", name):
        raise ValueError("protected or invalid database")
    if "_verify_" not in name and not name.startswith("adminmini_restore_"):
        raise ValueError("explicit temporary database name required")


def export_backup(prefix, name, target):
    with (target / "database.dump").open("xb") as dump:
        subprocess.run(
            prefix
            + [
                'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dump -U "$POSTGRES_USER" -Fc -d "$1"',
                "sh",
                name,
            ],
            check=True,
            stdout=dump,
            stderr=subprocess.DEVNULL,
            timeout=600,
        )
    with (target / "database.dump").open("rb") as dump:
        subprocess.run(
            prefix
            + [
                '''umask 077; input=$(mktemp); trap 'rm -f -- "$input"' EXIT; cat > "$input"; pg_restore --file=/dev/null "$input"'''
            ],
            stdin=dump,
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=600,
        )
    encrypted = target / "database.dump.age"
    subprocess.run(
        [
            "age",
            "--encrypt",
            "--recipients-file",
            "/etc/memograd-backup/recipients",
            "--output",
            str(encrypted),
            str(target / "database.dump"),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        timeout=600,
    )
    (target / "database.dump").unlink()
    return encrypted


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("name")
    parser.add_argument("--execute", action="store_true")
    args = parser.parse_args()
    validate_target(args.name)
    if not args.execute or os.geteuid() != 0:
        raise ValueError("root and --execute required")
    os.umask(0o077)
    root = Path("/var/backups/memograd-database-cleanup")
    root.mkdir(mode=0o700, exist_ok=True)
    if root.is_symlink() or root.resolve() != root or root.stat().st_mode & 0o077:
        raise ValueError("private backup directory required")
    target = Path(tempfile.mkdtemp(prefix=args.name + "-", dir=root))
    prefix = [
        "k3s",
        "kubectl",
        "-n",
        "memograd",
        "exec",
        "-i",
        "deployment/postgres",
        "--",
        "sh",
        "-ec",
    ]

    def psql(query):
        result = subprocess.run(
            prefix
            + [
                'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -U "$POSTGRES_USER" -d postgres -XAt -v ON_ERROR_STOP=1 -f -'
            ],
            input=query,
            text=True,
            capture_output=True,
            check=True,
            timeout=30,
        )
        return result.stdout.strip()

    count = psql(
        "SELECT count(*) FROM pg_stat_activity WHERE datname='" + args.name + "';"
    )
    if count != "0":
        raise ValueError("database still has connections")
    encrypted = export_backup(prefix, args.name, target)
    psql('DROP DATABASE "' + args.name + '";')
    print(json.dumps({"dropped": args.name, "verified_backup": str(encrypted)}))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ValueError, OSError, subprocess.SubprocessError):
        print(
            "Database cleanup stopped; inspect the private backup directory.",
            file=sys.stderr,
        )
        raise SystemExit(1)
