"""Exercise private host snapshots using synthetic SQLite WAL and media."""

import hashlib
import json
from pathlib import Path
import sqlite3
import stat
import sys
import tarfile
from datetime import datetime, timezone

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import snapshot_host  # noqa: E402


@pytest.fixture
def host(tmp_path, monkeypatch):
    monkeypatch.setattr(snapshot_host.os, "geteuid", lambda: 0)
    server = tmp_path / "server"
    (server / "db").mkdir(parents=True)
    monkeypatch.setattr(snapshot_host, "K3S_SERVER", server)
    database = sqlite3.connect(server / "db/state.db")
    database.execute("PRAGMA journal_mode=WAL")
    database.execute("CREATE TABLE values_for_test (value TEXT)")
    database.execute("INSERT INTO values_for_test VALUES ('committed synthetic value')")
    database.commit()
    config = tmp_path / "config"
    config.write_text("synthetic-private-config")
    monkeypatch.setattr(snapshot_host, "CONFIG_FILES", {"config": config})
    data = tmp_path / "data"
    media = data / "avatars_data"
    media.mkdir(parents=True)
    (media / "image").write_bytes(b"synthetic media")
    monkeypatch.setattr(snapshot_host, "DATA_ROOT", data)
    monkeypatch.setattr(snapshot_host, "MEDIA_VOLUMES", ("avatars_data",))
    cert = tmp_path / "cert"
    cert.mkdir()
    (cert / "key").write_text("synthetic-key")
    monkeypatch.setattr(snapshot_host, "CERTIFICATES", cert)
    old_umask = snapshot_host.os.umask(0o077)
    yield tmp_path, database
    database.close()
    snapshot_host.os.umask(old_umask)


def test_snapshot_captures_committed_wal_and_can_restore_files(host):
    root, source = host
    source.execute("INSERT INTO values_for_test VALUES ('uncommitted value')")
    target = snapshot_host.snapshot(root / "backups")
    # Validate immediately, before opening the restored DB could recreate WAL
    # sidecars and accidentally mask an invalid manifest from an open handle.
    assert not list(target.glob("state.db-*"))
    manifest = json.loads((target / "manifest.json").read_text())
    assert not any(name.startswith("state.db-") for name in manifest)
    for name, metadata in manifest.items():
        assert (
            hashlib.sha256((target / name).read_bytes()).hexdigest()
            == metadata["sha256"]
        )
    assert source.execute("PRAGMA journal_mode").fetchone() == ("wal",)
    with sqlite3.connect(target / "state.db") as restored:
        assert restored.execute("PRAGMA journal_mode").fetchone() == ("delete",)
        assert restored.execute("SELECT * FROM values_for_test").fetchall() == [
            ("committed synthetic value",)
        ]
    with tarfile.open(target / "files.tar.gz") as archive:
        assert archive.extractfile("avatars_data/image").read() == b"synthetic media"
        assert archive.extractfile("certificates/key").read() == b"synthetic-key"
    assert (target / "COMPLETE").is_file()
    assert stat.S_IMODE(target.stat().st_mode) == 0o700
    manifest = json.loads((target / "manifest.json").read_text())
    for name, metadata in manifest.items():
        path = target / name
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
        assert hashlib.sha256(path.read_bytes()).hexdigest() == metadata["sha256"]


def test_missing_key_retains_incomplete_snapshot(host, monkeypatch):
    root, _ = host
    monkeypatch.setattr(snapshot_host, "CONFIG_FILES", {"missing": root / "absent"})
    with pytest.raises(FileNotFoundError):
        snapshot_host.snapshot(root / "backups")
    assert not list((root / "backups").rglob("COMPLETE"))
    assert len(list((root / "backups").glob("*/state.db"))) == 1


def test_nonprivate_backup_root_is_rejected(host):
    root, _ = host
    backups = root / "backups"
    backups.mkdir(mode=0o755)
    backups.chmod(0o755)
    with pytest.raises(ValueError, match="private"):
        snapshot_host.snapshot(backups)
    assert not list(backups.iterdir())


def test_retention_keeps_three_sets_and_preserves_foreign_or_incomplete_files(host):
    root, _ = host
    backups = root / "backups"
    backups.mkdir(mode=0o700)
    native_names = {"postgres.dump", "redis.rdb", "COMPLETE"}
    host_names = {
        "state.db",
        "files.tar.gz",
        "manifest.json",
        "COMPLETE",
        *snapshot_host.CONFIG_FILES,
    }
    for prefix, names in [("", native_names), ("host-", host_names)]:
        for day in range(1, 5):
            path = backups / f"{prefix}2026120{day}T000000Z-abcdef"
            path.mkdir()
            for name in names:
                (path / name).write_bytes(b"synthetic backup")
    foreign = backups / "20261205T000000Z-abcdef"
    foreign.mkdir()
    for name in native_names | {"user-note"}:
        (foreign / name).touch()
    incomplete = backups / "20261206T000000Z-abcdef"
    incomplete.mkdir()
    (incomplete / "postgres.dump.partial").touch()
    outside = root / "outside"
    outside.mkdir()
    (outside / "keep").touch()
    (backups / "20261207T000000Z-abcdef").symlink_to(outside, target_is_directory=True)

    removed = snapshot_host.prune_completed(
        backups, datetime(2026, 12, 27, tzinfo=timezone.utc)
    )
    assert removed == 2
    assert not (backups / "20261201T000000Z-abcdef").exists()
    assert not (backups / "host-20261201T000000Z-abcdef").exists()
    assert foreign.exists() and incomplete.exists() and (outside / "keep").exists()
    assert len(list(backups.glob("host-*"))) == 3


def test_retention_preserves_recent_sets_even_if_more_than_three(host):
    root, _ = host
    backups = root / "backups"
    backups.mkdir(mode=0o700)
    for day in range(20, 25):
        path = backups / f"202612{day}T000000Z-abcdef"
        path.mkdir()
        for name in ["postgres.dump", "redis.rdb", "COMPLETE"]:
            (path / name).touch()
    assert (
        snapshot_host.prune_completed(
            backups, datetime(2026, 12, 27, tzinfo=timezone.utc)
        )
        == 0
    )
    assert len(list(backups.iterdir())) == 5
