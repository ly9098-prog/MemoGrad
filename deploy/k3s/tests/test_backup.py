"""Exercise backup.sh with an isolated fake k3s; never contact a cluster."""

from dataclasses import dataclass
import json
from pathlib import Path
import stat
import subprocess
import sys

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "backup.sh"
DUMP = b"PGDMP\x00synthetic-database\xff"
RDB = b"REDIS0011\x00synthetic-redis\xff"
SECRET = b"synthetic-backup-credential"
TEMP = "/tmp/memograd-backup-A1b2C3"

FAKE_K3S = r"""
import json
import os
from pathlib import Path
import sys

state = Path(os.environ["FAKE_K3S_STATE"])
config = json.loads((state / "config.json").read_text())
dump = bytes.fromhex(config["dump"])
rdb = bytes.fromhex(config["rdb"])
args = sys.argv[1:]
with (state / "calls.jsonl").open("a") as log:
    log.write(json.dumps(args) + "\n")
if args[:4] != ["kubectl", "--namespace", config["namespace"], "exec"]:
    sys.exit(90)
command = args[4:]
interactive = command[:1] == ["-i"]
if interactive:
    command = command[1:]
resource, separator, *command = command
if separator != "--":
    sys.exit(91)
if resource == "deployment/postgres" and command[:2] == ["sh", "-ec"] and "pg_dumpall" in command[-1]:
    stage = "pg_globals"
elif resource == "deployment/postgres" and command[:2] == ["sh", "-ec"] and "pg_dump" in command[-1]:
    stage = "pg_dump"
elif resource == "deployment/postgres" and command[:2] == ["sh", "-ec"] and "pg_restore --file=/dev/null" in command[-1]:
    stage = "pg_restore"
elif resource == "deployment/redis":
    if command[:2] == ["sh", "-ec"] and "redis-cli" in command[2]:
        command = ["redis-cli", "-h", "127.0.0.1", "--rdb", command[-1]]
    stage = {"mktemp": "mktemp", "redis-cli": "redis",
             "redis-check-rdb": "redis_check", "cat": "redis_copy",
             "rm": "cleanup"}.get(command[0])
else:
    sys.exit(92)
if not stage:
    sys.exit(93)
# Deliberately noisy tools: diagnostics must never reach the caller verbatim.
sys.stderr.buffer.write(config["secret"].encode() + b"\n" + dump + rdb)
failed = config.get("failure") == stage or (
    stage == "cleanup" and config.get("cleanup_failure") == "1")
remote = state / "remote"
if stage == "pg_globals":
    sys.stdout.buffer.write(b"-- PostgreSQL database cluster dump\n-- synthetic roles\n")
elif stage == "pg_dump":
    sys.stdout.buffer.write(dump[:5] if failed else dump)
elif stage == "pg_restore":
    if not interactive or sys.stdin.buffer.read() != dump:
        sys.exit(94)
    sys.stdout.buffer.write(dump)
elif stage == "mktemp":
    name = config.get("temp_output", config["temp"])
    if not failed and "temp_output" not in config:
        (remote / Path(name).name).touch(mode=0o600, exist_ok=False)
    sys.stdout.write(name + "\n")
elif stage == "redis":
    if command != ["redis-cli", "-h", "127.0.0.1", "--rdb", config["temp"]]:
        sys.exit(95)
    (remote / Path(command[-1]).name).write_bytes(rdb[:5] if failed else rdb)
    sys.stdout.buffer.write(rdb)
elif stage == "redis_check":
    if (remote / Path(command[-1]).name).read_bytes() != rdb:
        sys.exit(96)
    sys.stdout.buffer.write(rdb)
elif stage == "redis_copy":
    data = (remote / Path(command[-1]).name).read_bytes()
    sys.stdout.buffer.write(data[:5] if failed else data)
elif stage == "cleanup":
    if command[:3] != ["rm", "-f", "--"] or len(command) != 4:
        sys.exit(97)
    if not failed:
        (remote / Path(command[-1]).name).unlink(missing_ok=True)
    sys.stdout.buffer.write(rdb)
sys.exit(42 if failed else 0)
"""


@dataclass
class BackupHarness:
    state: Path
    root: Path
    env: dict[str, str]

    def run(
        self, *, namespace: str = "backup-review-42", **options: str
    ) -> subprocess.CompletedProcess[bytes]:
        config = {
            "namespace": namespace,
            "dump": DUMP.hex(),
            "rdb": RDB.hex(),
            "secret": SECRET.decode(),
            "temp": TEMP,
            **options,
        }
        (self.state / "config.json").write_text(json.dumps(config))
        return subprocess.run(
            ["bash", str(SCRIPT), namespace, str(self.root)],
            env=self.env,
            capture_output=True,
            timeout=10,
        )

    def calls(self) -> list[list[str]]:
        log = self.state / "calls.jsonl"
        return (
            [json.loads(line) for line in log.read_text().splitlines()]
            if log.exists()
            else []
        )

    def target(self) -> Path:
        targets = list(self.root.iterdir())
        assert len(targets) == 1
        return targets[0]


@pytest.fixture
def backup(tmp_path: Path) -> BackupHarness:
    state = tmp_path / "state"
    (state / "remote").mkdir(parents=True)
    (state / "remote/memograd-backup-unrelated").write_bytes(
        b"keep existing remote file"
    )
    fake_bin = tmp_path / "bin"
    fake_bin.mkdir()
    fake = fake_bin / "k3s"
    fake.write_text(f"#!{sys.executable}\n" + FAKE_K3S)
    fake.chmod(0o700)
    # No inherited credentials or kubeconfig; the only k3s is this local fake.
    env = {
        "PATH": f"{fake_bin}:/usr/bin:/bin",
        "FAKE_K3S_STATE": str(state),
        "KUBECONFIG": str(tmp_path / "no-kubeconfig"),
        "LANG": "C",
    }
    return BackupHarness(state, tmp_path / "backup directory", env)


def assert_no_leak(result: subprocess.CompletedProcess[bytes]) -> None:
    output = result.stdout + result.stderr
    # Boolean assertion avoids echoing even synthetic binary/credentials on failure.
    assert all(value not in output for value in (DUMP[:5], RDB[:5], SECRET)), (
        "tool output leaked"
    )


def assert_private_tree(root: Path) -> None:
    for path in [root, *root.rglob("*")]:
        assert stat.S_IMODE(path.stat().st_mode) == (0o700 if path.is_dir() else 0o600)


def assert_cleanup(backup: BackupHarness) -> None:
    calls = backup.calls()
    cleanups = [
        call for call in calls if call[4:8] == ["deployment/redis", "--", "rm", "-f"]
    ]
    assert cleanups == [
        [
            "kubectl",
            "--namespace",
            "backup-review-42",
            "exec",
            "deployment/redis",
            "--",
            "rm",
            "-f",
            "--",
            TEMP,
        ]
    ]
    assert sorted(path.name for path in (backup.state / "remote").iterdir()) == [
        "memograd-backup-unrelated"
    ]


def test_success_checks_formats_and_keeps_outputs_private(
    backup: BackupHarness,
) -> None:
    result = backup.run()
    assert result.returncode == 0
    assert_no_leak(result)
    target = backup.target()
    assert sorted(path.name for path in target.iterdir()) == [
        "COMPLETE",
        "postgres-globals.sql",
        "postgres.dump",
        "redis.rdb",
    ]
    assert (target / "postgres.dump").read_bytes() == DUMP
    assert (target / "redis.rdb").read_bytes() == RDB
    assert (target / "COMPLETE").stat().st_size > 0
    assert_private_tree(backup.root)
    assert_cleanup(backup)
    calls = backup.calls()
    assert all(
        call[:4] == ["kubectl", "--namespace", "backup-review-42", "exec"]
        for call in calls
    )
    assert calls[0][4:] == [
        "deployment/postgres",
        "--",
        "sh",
        "-ec",
        'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc',
    ]
    assert calls[1][4:9] == ["-i", "deployment/postgres", "--", "sh", "-ec"]
    check_script = calls[1][9]
    assert check_script.index('cat > "$input"') < check_script.index("pg_restore")
    assert 'pg_restore --file=/dev/null "$input"' in check_script
    assert "mktemp /tmp/memograd-verify-XXXXXX" in check_script
    assert 'rm -f -- "$input"' in check_script
    assert calls[2][4:] == [
        "deployment/redis",
        "--",
        "mktemp",
        "/tmp/memograd-backup-XXXXXX",
    ]
    assert calls[4][4:] == ["deployment/redis", "--", "redis-check-rdb", TEMP]
    assert calls[5][4:] == ["deployment/redis", "--", "cat", TEMP]
    assert len(calls) == 8
    assert all(SECRET.decode() not in argument for call in calls for argument in call)


def test_global_role_backup_failure_keeps_set_incomplete(backup: BackupHarness) -> None:
    result = backup.run(failure="pg_globals")
    assert result.returncode == 42
    assert not (backup.target() / "COMPLETE").exists()
    assert (backup.target() / "postgres-globals.sql.partial").is_file()
    assert_no_leak(result)
    assert_cleanup(backup)


@pytest.mark.parametrize(
    "failure", ["pg_dump", "pg_restore", "mktemp", "redis", "redis_check", "redis_copy"]
)
def test_failure_never_publishes_complete(backup: BackupHarness, failure: str) -> None:
    result = backup.run(failure=failure)
    assert result.returncode == 42
    assert_no_leak(result)
    assert not (backup.target() / "COMPLETE").exists()
    assert_private_tree(backup.root)
    assert (
        len(backup.calls())
        == {
            "pg_dump": 1,
            "pg_restore": 2,
            "mktemp": 3,
            "redis": 5,
            "redis_check": 6,
            "redis_copy": 7,
        }[failure]
    )
    if failure.startswith("redis"):
        assert_cleanup(backup)
    else:
        assert not any("rm" in call for call in backup.calls())
    if failure == "pg_dump":
        assert len(backup.calls()) == 1
        assert not (backup.target() / "postgres.dump").exists()


@pytest.mark.parametrize(
    "temp_output",
    [
        "/tmp/memograd-backup-../../unrelated",
        "/tmp/memograd-backup-unrelated\n/tmp/another-file",
        "/tmp/somebody-elses-file",
    ],
)
def test_rejected_temp_path_is_never_cleaned(
    backup: BackupHarness, temp_output: str
) -> None:
    result = backup.run(temp_output=temp_output)
    assert result.returncode != 0
    assert_no_leak(result)
    assert not (backup.target() / "COMPLETE").exists()
    assert not any("rm" in call for call in backup.calls())
    assert (
        backup.state / "remote/memograd-backup-unrelated"
    ).read_bytes() == b"keep existing remote file"


def test_failed_mktemp_output_does_not_authorize_deletion(
    backup: BackupHarness,
) -> None:
    result = backup.run(failure="mktemp", temp_output="/tmp/memograd-backup-unrelated")
    assert result.returncode != 0
    assert not any("rm" in call for call in backup.calls())
    assert (
        backup.state / "remote/memograd-backup-unrelated"
    ).read_bytes() == b"keep existing remote file"


def test_existing_backups_and_permissions_are_preserved(backup: BackupHarness) -> None:
    backup.root.mkdir(mode=0o755)
    backup.root.chmod(0o755)
    prior = backup.root / "previous-backup.partial"
    prior.write_bytes(b"keep previous backup")
    prior.chmod(0o640)
    first = backup.run(namespace="memograd")
    assert first.returncode == 0
    assert_no_leak(first)
    second = backup.run(namespace="memograd")
    assert second.returncode == 0
    assert_no_leak(second)
    assert prior.read_bytes() == b"keep previous backup"
    assert stat.S_IMODE(prior.stat().st_mode) == 0o640
    assert stat.S_IMODE(backup.root.stat().st_mode) == 0o755
    assert len(list(backup.root.glob("*/COMPLETE"))) == 2


@pytest.mark.parametrize(
    "namespace", ["", "-option", "trailing-", "Uppercase", "two words", "a" * 64]
)
def test_invalid_namespace_has_no_side_effects(
    backup: BackupHarness, namespace: str
) -> None:
    result = backup.run(namespace=namespace)
    assert result.returncode == 2
    assert not backup.root.exists()
    assert backup.calls() == []


@pytest.mark.parametrize("excess_argument", [False, True])
def test_invalid_arguments_are_rejected(
    backup: BackupHarness, excess_argument: bool
) -> None:
    arguments = (
        ["memograd", str(backup.root), "extra"]
        if excess_argument
        else ["memograd", "relative"]
    )
    result = subprocess.run(
        ["bash", str(SCRIPT), *arguments],
        env=backup.env,
        cwd=backup.state,
        capture_output=True,
        timeout=10,
    )
    assert result.returncode == 2
    assert backup.calls() == []


def test_marker_publication_failure_leaves_no_complete(backup: BackupHarness) -> None:
    fake_mv = Path(backup.env["PATH"].split(":", 1)[0]) / "mv"
    fake_mv.write_text(
        '#!/bin/sh\ncase "$1" in */COMPLETE.partial) exit 43;; esac\nexec /bin/mv "$@"\n'
    )
    fake_mv.chmod(0o700)
    result = backup.run()
    assert result.returncode == 43
    assert_no_leak(result)
    assert not (backup.target() / "COMPLETE").exists()
    assert (backup.target() / "COMPLETE.partial").stat().st_size > 0
    assert_private_tree(backup.root)
    assert_cleanup(backup)


def test_cleanup_failure_preserves_export_failure(backup: BackupHarness) -> None:
    result = backup.run(failure="redis", cleanup_failure="1")
    assert result.returncode == 42
    assert_no_leak(result)
    assert not (backup.target() / "COMPLETE").exists()
    assert backup.calls()[-1][4:] == ["deployment/redis", "--", "rm", "-f", "--", TEMP]
    assert (backup.state / "remote/memograd-backup-unrelated").is_file()
