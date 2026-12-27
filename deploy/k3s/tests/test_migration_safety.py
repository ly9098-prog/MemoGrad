"""Fault-injected safety regressions for offline Docker-to-K3s data copying."""

import json
import os
import shutil
import socket
import stat
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[3]
TOOL_DIR = ROOT / "deploy/k3s"
sys.path.insert(0, str(TOOL_DIR))
import migrate_data  # noqa: E402
import render  # noqa: E402


def source_record(tmp_path):
    record = {
        "hostname": socket.gethostname(),
        "project": "deploy",
        "volumes": {},
        "absent_volumes": {},
    }
    for name in render.VOLUMES:
        source = tmp_path / f"source-{name}"
        source.mkdir(mode=0o750)
        (source / "content").write_bytes(b"synthetic data")
        (source / "content").chmod(0o640)
        record["volumes"][name] = {"name": f"deploy_{name}", "source": str(source)}
    return record


def permit_copy(monkeypatch):
    monkeypatch.setattr(migrate_data.os, "geteuid", lambda: 0)
    monkeypatch.setattr(migrate_data, "require_stopped", lambda record: None)
    monkeypatch.setattr(
        migrate_data.shutil,
        "disk_usage",
        lambda path: SimpleNamespace(free=100 * 1024**3),
    )


def compose_config():
    return {
        "name": "deploy",
        "volumes": {name: {"name": f"deploy_{name}"} for name in render.VOLUMES},
    }


def test_dangling_root_marker_symlink_is_rejected(monkeypatch, tmp_path):
    permit_copy(monkeypatch)
    record = source_record(tmp_path)
    source = Path(record["volumes"]["pgdata_prod"]["source"])
    outside = tmp_path / "outside-marker-target"
    (source / render.MARKER).symlink_to(outside)
    destination = tmp_path / "destination"

    with pytest.raises(ValueError, match="prior migration marker"):
        migrate_data.copy_volumes(record, destination)

    assert not outside.exists()
    assert not destination.exists()


def test_manifest_only_excludes_regular_root_marker(monkeypatch, tmp_path):
    root = tmp_path / "volume"
    nested = root / "nested"
    nested.mkdir(parents=True)
    (root / "data").write_text("payload")
    (root / render.MARKER).write_text("verified offline copy\n")
    nested_marker = nested / render.MARKER
    nested_marker.write_text("nested marker")

    full = migrate_data.manifest_tree(root)
    allowed = migrate_data.manifest_tree(root, allow_marker=True)
    assert render.MARKER in full
    assert f"nested/{render.MARKER}" in full
    assert render.MARKER not in allowed
    assert f"nested/{render.MARKER}" in allowed

    nested_marker.write_text("changed nested marker")
    assert migrate_data.manifest_tree(root, allow_marker=True) != allowed

    (root / render.MARKER).unlink()
    (root / render.MARKER).symlink_to(tmp_path / "dangling")
    with pytest.raises(ValueError, match="regular non-symlink"):
        migrate_data.manifest_tree(root, allow_marker=True)

    (root / render.MARKER).unlink()
    outside = tmp_path / "outside"
    outside.write_text("external")
    (root / render.MARKER).symlink_to(outside)
    with pytest.raises(ValueError, match="regular non-symlink"):
        migrate_data.manifest_tree(root, allow_marker=True)

    (root / render.MARKER).unlink()
    nested_marker.unlink()
    nested_marker.symlink_to(outside)
    with pytest.raises(ValueError, match="external symbolic link"):
        migrate_data.manifest_tree(root, allow_marker=True)


def test_source_root_symlink_is_rejected(monkeypatch, tmp_path):
    permit_copy(monkeypatch)
    record = source_record(tmp_path)
    source = Path(record["volumes"]["pgdata_prod"]["source"])
    actual = tmp_path / "actual-source"
    actual.mkdir()
    (actual / "content").write_text("payload")
    shutil.rmtree(source)
    source.symlink_to(actual, target_is_directory=True)
    destination = tmp_path / "destination"

    with pytest.raises(ValueError, match="symlink ancestors"):
        migrate_data.copy_volumes(record, destination)

    assert not destination.exists()
    assert not (actual / render.MARKER).exists()


def test_source_symlink_ancestor_is_rejected(monkeypatch, tmp_path):
    permit_copy(monkeypatch)
    record = source_record(tmp_path)
    real_parent = tmp_path / "real-parent"
    volume = real_parent / "volume"
    volume.mkdir(parents=True)
    alias = tmp_path / "alias-parent"
    alias.symlink_to(real_parent, target_is_directory=True)
    record["volumes"]["pgdata_prod"]["source"] = str(alias / "volume")
    destination = tmp_path / "destination"

    with pytest.raises(ValueError, match="symlink ancestors"):
        migrate_data.copy_volumes(record, destination)

    assert not destination.exists()


def test_copied_volume_must_remain_a_real_directory(monkeypatch, tmp_path):
    permit_copy(monkeypatch)
    record = source_record(tmp_path)
    destination = tmp_path / "destination"
    decoy = tmp_path / "decoy"
    decoy.mkdir()
    (decoy / "content").write_bytes(b"synthetic data")
    original_run = subprocess.run

    def replace_copy_with_symlink(command, **kwargs):
        result = original_run(command, **kwargs)
        if command[0] == "cp":
            copied = Path(command[-1])
            shutil.rmtree(copied)
            copied.symlink_to(decoy, target_is_directory=True)
        return result

    monkeypatch.setattr(migrate_data.subprocess, "run", replace_copy_with_symlink)
    with pytest.raises(ValueError, match="symlink ancestors"):
        migrate_data.copy_volumes(record, destination)
    assert not list(destination.rglob(render.MARKER))


def inventory_docker(tmp_path, existing, calls, fail_inspect=None):
    def docker(*args):
        calls.append(args)
        if args[:2] == ("volume", "ls"):
            if isinstance(existing, Exception):
                raise existing
            return "\n".join(sorted(existing))
        if args[:2] == ("volume", "inspect"):
            if args[2] == fail_inspect:
                raise subprocess.CalledProcessError(1, ["docker", *args])
            return json.dumps(
                [
                    {
                        "Driver": "local",
                        "Options": None,
                        "Mountpoint": str(tmp_path / args[2]),
                    }
                ]
            )
        if args[:2] == ("ps", "-aq"):
            prefix = "label=com.docker.compose.service="
            service = next(arg[len(prefix) :] for arg in args if arg.startswith(prefix))
            return f"container-{service}"
        if args[:1] == ("inspect",):
            return json.dumps([{"Image": args[1]}])
        if args[:2] == ("image", "inspect"):
            service = args[2].removeprefix("container-")
            digest = {"postgres": "a", "redis": "c", "nginx": "e"}[service] * 64
            return json.dumps(
                [{"RepoDigests": [f"registry.test/{service}@sha256:{digest}"]}]
            )
        raise AssertionError(args)

    return docker


def test_inventory_lists_volumes_before_any_inspect(monkeypatch, tmp_path):
    calls = []
    failure = subprocess.CalledProcessError(1, ["docker", "volume", "ls"])
    monkeypatch.setattr(
        migrate_data, "docker", inventory_docker(tmp_path, failure, calls)
    )

    with pytest.raises(subprocess.CalledProcessError):
        migrate_data.inventory(compose_config())

    assert calls == [("volume", "ls", "--format", "{{.Name}}")]


def test_inventory_only_marks_listed_missing_backup_as_absent(monkeypatch, tmp_path):
    calls = []
    existing = {f"deploy_{name}" for name in render.VOLUMES if name != "backup_data"}
    monkeypatch.setattr(
        migrate_data, "docker", inventory_docker(tmp_path, existing, calls)
    )

    result = migrate_data.inventory(compose_config())

    assert result["volumes"]["backup_data"] is None
    assert result["absent_volumes"] == {"backup_data": "deploy_backup_data"}
    assert not any(
        args[:2] == ("volume", "inspect") and args[2] == "deploy_backup_data"
        for args in calls
    )


def test_inventory_backup_inspect_failure_is_fatal(monkeypatch, tmp_path):
    calls = []
    existing = {f"deploy_{name}" for name in render.VOLUMES}
    monkeypatch.setattr(
        migrate_data,
        "docker",
        inventory_docker(tmp_path, existing, calls, fail_inspect="deploy_backup_data"),
    )

    with pytest.raises(subprocess.CalledProcessError):
        migrate_data.inventory(compose_config())


def test_copy_rejects_previously_absent_volume_that_appeared(monkeypatch, tmp_path):
    permit_copy(monkeypatch)
    record = source_record(tmp_path)
    record["volumes"]["backup_data"] = None
    record["absent_volumes"] = {"backup_data": "deploy_backup_data"}

    def docker(*args):
        assert args[:2] == ("volume", "ls")
        return "deploy_backup_data\n"

    monkeypatch.setattr(migrate_data, "docker", docker)
    destination = tmp_path / "destination"
    with pytest.raises(ValueError, match="previously absent source volume now exists"):
        migrate_data.copy_volumes(record, destination)
    assert not destination.exists()


@pytest.mark.parametrize("change", ["content", "mode"])
def test_final_recheck_detects_change_after_earlier_volume_copy(
    monkeypatch, tmp_path, change
):
    record = source_record(tmp_path)
    source = Path(record["volumes"]["pgdata_prod"]["source"]) / "content"
    calls = 0

    def mutate_after_first_volume(record):
        nonlocal calls
        calls += 1
        if calls == 2:
            if change == "content":
                source.write_bytes(b"changed after copy")
            else:
                source.chmod(0o600)

    monkeypatch.setattr(migrate_data.os, "geteuid", lambda: 0)
    monkeypatch.setattr(migrate_data, "require_stopped", mutate_after_first_volume)
    monkeypatch.setattr(
        migrate_data.shutil,
        "disk_usage",
        lambda path: SimpleNamespace(free=100 * 1024**3),
    )
    destination = tmp_path / "destination"

    with pytest.raises(ValueError, match="pgdata_prod changed after copy"):
        migrate_data.copy_volumes(record, destination)

    assert not list(destination.rglob(render.MARKER))
    assert not (destination / render.STATE_DIR).exists()


@pytest.mark.parametrize("fail_at", [6, len(render.VOLUMES) + 1])
def test_atomic_marker_publish_failure_rolls_back_created_markers(
    monkeypatch, tmp_path, fail_at
):
    permit_copy(monkeypatch)
    record = source_record(tmp_path)
    destination = tmp_path / "destination"
    original_link = os.link
    linked = []

    def fail_link(source, target, **kwargs):
        linked.append(Path(target))
        if len(linked) == fail_at:
            raise FileExistsError("synthetic atomic publication failure")
        return original_link(source, target, **kwargs)

    monkeypatch.setattr(migrate_data.os, "link", fail_link)
    with pytest.raises(FileExistsError, match="synthetic"):
        migrate_data.copy_volumes(record, destination)

    expected_failure = (
        render.COMPLETION_MARKER
        if fail_at == len(render.VOLUMES) + 1
        else render.MARKER
    )
    assert linked[-1].name == expected_failure
    assert not list(destination.rglob(render.MARKER))
    assert not (destination / render.STATE_DIR / render.COMPLETION_MARKER).exists()
    assert not list(destination.rglob(f".{render.MARKER}.*"))
    assert not list(destination.rglob(f".{render.COMPLETION_MARKER}.*"))
    for name in render.VOLUMES:
        assert (destination / name / "content").read_bytes() == b"synthetic data"


def test_success_publishes_completion_last_with_nonroot_traversable_state(
    monkeypatch, tmp_path
):
    permit_copy(monkeypatch)
    record = source_record(tmp_path)
    destination = tmp_path / "destination"
    original_link = os.link
    linked = []

    def record_link(source, target, **kwargs):
        linked.append(Path(target))
        return original_link(source, target, **kwargs)

    monkeypatch.setattr(migrate_data.os, "link", record_link)
    old_umask = os.umask(0o077)
    try:
        migrate_data.copy_volumes(record, destination)
    finally:
        os.umask(old_umask)

    state = destination / render.STATE_DIR
    assert linked[-1] == state / render.COMPLETION_MARKER
    assert all(path.name == render.MARKER for path in linked[:-1])
    assert stat.S_IMODE(state.stat().st_mode) == 0o755
    assert (state / render.COMPLETION_MARKER).read_text() == (
        migrate_data.COMPLETION_CONTENT.decode()
    )
    assert stat.S_IMODE((state / render.COMPLETION_MARKER).stat().st_mode) == 0o444
    for name in render.VOLUMES:
        marker = destination / name / render.MARKER
        assert marker.read_text() == migrate_data.MARKER_CONTENT.decode()
        assert stat.S_IMODE(marker.stat().st_mode) == 0o444


def test_atomic_marker_publication_never_follows_existing_symlink(tmp_path):
    directory = tmp_path / "volume"
    directory.mkdir()
    outside = tmp_path / "outside"
    marker = directory / render.MARKER
    marker.symlink_to(outside)

    with pytest.raises(FileExistsError):
        migrate_data._publish_atomic(directory, render.MARKER, b"content")

    assert marker.is_symlink()
    assert not outside.exists()
    assert not list(directory.glob(f".{render.MARKER}.*"))


def test_cli_copy_requires_host_writer_confirmation(monkeypatch, tmp_path):
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "migrate_data.py",
            "copy",
            "--inventory",
            str(tmp_path / "inventory.json"),
        ],
    )
    with pytest.raises(SystemExit) as raised:
        migrate_data.main()
    assert raised.value.code == 2
