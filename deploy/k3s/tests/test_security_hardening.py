"""Exercise credential boundaries and constrained upload with synthetic inputs."""

import copy
import hashlib
import io
import json
import shutil
import subprocess
from pathlib import Path
import sys
import tarfile
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import deploy_gateway  # noqa: E402
import hardening  # noqa: E402
import harden_host  # noqa: E402
import seal_backup  # noqa: E402
import delete_database  # noqa: E402
import sync_backups  # noqa: E402
import release  # noqa: E402

from test_bundle import SECURITY, bundle, objects, source  # noqa: E402, F401


def test_redis_acl_and_separate_store_identities(source):  # noqa: F811
    output = bundle(source)
    configs = objects(output, "Secret")
    acl = configs["redis-acl"]["stringData"]["users.acl"]
    assert "user default off" in acl
    assert "-flushall -flushdb" in acl
    assert SECURITY["redis_app_password"] not in acl
    assert hashlib.sha256(SECURITY["redis_app_password"].encode()).hexdigest() in acl
    for role in hardening.BACKENDS:
        env = configs[role + "-env"]["stringData"]
        assert env["DATABASE_URL"] == SECURITY["database_url"]
        assert "@redis:6379/0" in env["REDIS_URL"]
    assert set(configs["schema-probe-env"]["stringData"]) == {"DATABASE_URL"}
    assert (
        configs["schema-migration-env"]["stringData"]["DATABASE_URL"]
        != SECURITY["database_url"]
    )
    assert (
        configs["schema-migration-env"]["stringData"]["REDIS_URL"]
        == configs["app-env"]["stringData"]["REDIS_URL"]
    )
    job = objects(output, "Job")["schema-migration"]["spec"]["template"]
    assert job["spec"]["containers"][0]["envFrom"] == [
        {"secretRef": {"name": "schema-migration-env"}}
    ]


def test_data_network_isolation_and_nonroot_application_containers(source):  # noqa: F811
    output = bundle(source)
    policies = objects(output, "NetworkPolicy")
    assert policies["default-deny-ingress"]["spec"]["ingress"] == []
    clients = policies["allow-redis"]["spec"]["ingress"][0]["from"]
    assert {
        p["podSelector"]["matchLabels"][hardening.ROLE_LABEL] for p in clients
    } == set(hardening.BACKENDS)
    for role in (*hardening.BACKENDS, "admin", "web"):
        context = objects(output, "Deployment")[role]["spec"]["template"]["spec"][
            "containers"
        ][0]["securityContext"]
        assert context["runAsNonRoot"] is True
        assert context["capabilities"]["drop"] == ["ALL"]


def test_schema_migration_job_inherits_hardened_app_security(source):  # noqa: F811
    output = bundle(source)
    app = objects(output, "Deployment")["app"]["spec"]["template"]["spec"]
    job = objects(output, "Job")["schema-migration"]["spec"]["template"]
    assert job["metadata"]["labels"] == {"app.kubernetes.io/name": "schema-migration"}
    assert job["spec"]["automountServiceAccountToken"] is False
    assert (
        job["spec"]["containers"][0]["securityContext"]
        == app["containers"][0]["securityContext"]
    )
    assert (
        job["spec"]["initContainers"][0]["securityContext"]
        == app["initContainers"][0]["securityContext"]
    )
    assert job["spec"]["containers"][0]["envFrom"] == [
        {"secretRef": {"name": "schema-migration-env"}}
    ]


@pytest.mark.parametrize("kind", ["missing", "short", "shared", "admin-db"])
def test_incomplete_or_privileged_credentials_are_rejected(kind):
    security = copy.deepcopy(SECURITY)
    if kind == "missing":
        security.pop("schema_probe_url")
    elif kind == "short":
        security["redis_app_password"] = "short"
    elif kind == "shared":
        security["redis_app_password"] = security["redis_admin_password"]
    else:
        security["database_url"] = (
            "postgresql://postgres:synthetic@postgres/postgraduate"
        )
    with pytest.raises(ValueError):
        hardening.validate_security(security)


@pytest.mark.parametrize(
    "member", ["release.py", "../request.json", "duplicate", "symlink", "oversize"]
)
def test_gateway_rejects_executable_traversal_duplicate_symlink_and_oversized_upload(
    tmp_path, monkeypatch, member
):
    monkeypatch.setattr(deploy_gateway, "private_root", lambda path: None)
    monkeypatch.setattr(
        deploy_gateway.shutil,
        "disk_usage",
        lambda path: SimpleNamespace(free=100 * 1024**3),
    )
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode="w") as archive:
        for name in (
            "request.json",
            "request.json" if member == "duplicate" else member,
        ):
            entry = tarfile.TarInfo("backend.oci.tar" if name == "oversize" else name)
            entry.size = deploy_gateway.MAX_ARCHIVE + 1 if name == "oversize" else 0
            if name == "symlink":
                entry.name, entry.type, entry.linkname = (
                    "backend.oci.tar",
                    tarfile.SYMTYPE,
                    "/etc/passwd",
                )
            if name == "request.json":
                entry.size = 2
                archive.addfile(entry, io.BytesIO(b"{}"))
            else:
                archive.addfile(entry)
    data.seek(0)
    with pytest.raises(ValueError):
        deploy_gateway.upload(tmp_path / "actions-1-1", data)
    assert not (tmp_path / "actions-1-1").exists()


def test_gateway_accepts_only_complete_data_package_in_a_new_private_directory(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(deploy_gateway, "private_root", lambda path: None)
    monkeypatch.setattr(
        deploy_gateway.shutil,
        "disk_usage",
        lambda path: SimpleNamespace(free=100 * 1024**3),
    )
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode="w") as archive:
        for name in sorted(deploy_gateway.FILES):
            entry = tarfile.TarInfo(name)
            entry.size = 2
            archive.addfile(entry, io.BytesIO(b"{}"))
    stream.seek(0)
    destination = tmp_path / "actions-1-1"
    deploy_gateway.upload(destination, stream)
    assert {p.name for p in destination.iterdir()} == deploy_gateway.FILES | {
        "UPLOADED"
    }
    assert destination.stat().st_mode & 0o077 == 0
    stream.seek(0)
    with pytest.raises(FileExistsError):
        deploy_gateway.upload(destination, stream)


@pytest.mark.parametrize(
    "transport,include_images,valid",
    [
        ("registry", False, True),
        ("registry", True, False),
        ("offline", False, False),
        ("unknown", False, False),
    ],
)
def test_registry_upload_restricts_package_to_request_only(
    tmp_path, monkeypatch, transport, include_images, valid
):
    monkeypatch.setattr(deploy_gateway, "private_root", lambda path: None)
    monkeypatch.setattr(
        deploy_gateway.shutil,
        "disk_usage",
        lambda path: SimpleNamespace(free=100 * 1024**3),
    )
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode="w") as archive:
        request = json.dumps({"transport": transport, "archives": {}}).encode()
        entry = tarfile.TarInfo("request.json")
        entry.size = len(request)
        archive.addfile(entry, io.BytesIO(request))
        if include_images:
            for name in ("backend.oci.tar", "frontend.oci.tar"):
                entry = tarfile.TarInfo(name)
                entry.size = 2
                archive.addfile(entry, io.BytesIO(b"{}"))
    data.seek(0)
    destination = tmp_path / "actions-1-1"
    if valid:
        deploy_gateway.upload(destination, data)
        assert {item.name for item in destination.iterdir()} == {
            "request.json",
            "UPLOADED",
        }
    else:
        with pytest.raises(ValueError):
            deploy_gateway.upload(destination, data)
        assert not destination.exists()


def test_probe_role_receives_only_alembic_select_and_cannot_create_roles():
    command = harden_host.database_roles(
        "postgraduate", "synthetic-one", "synthetic-two", "owner"
    )
    assert "NOSUPERUSER NOCREATEDB NOCREATEROLE" in command
    assert "GRANT SELECT ON TABLE public.alembic_version TO memograd_probe" in command
    assert (
        "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO memograd_probe"
        not in command
    )


def test_failed_age_retains_original_without_complete_marker(tmp_path, monkeypatch):
    source_dir = tmp_path / "20261227T000000Z-abcdef"
    source_dir.mkdir(mode=0o700)
    (source_dir / "COMPLETE").touch()
    (source_dir / "postgres.dump").write_bytes(b"synthetic")

    class FailedAge:
        stdin = io.BytesIO()

        def wait(self, **kwargs):
            return 1

        def kill(self):
            pass

    monkeypatch.setattr(
        seal_backup.subprocess, "Popen", lambda *args, **kwargs: FailedAge()
    )
    with pytest.raises(ValueError, match="encryption failed"):
        seal_backup.seal(source_dir, tmp_path / "recipient")
    assert (source_dir / "postgres.dump").is_file()
    assert not (tmp_path / ("sealed-" + source_dir.name) / "COMPLETE").exists()
    assert not (tmp_path / ("sealed-" + source_dir.name)).exists()
    assert not list(tmp_path.glob(".seal-tmp-*"))


def test_github_actions_are_pinned_to_full_commits():
    import re

    for name in ("ci", "deploy", "publish-images"):
        text = (
            Path(__file__).resolve().parents[3] / ".github/workflows" / (name + ".yml")
        ).read_text()
        for action in re.findall(r"uses: ([^\s]+)", text):
            if not action.startswith("./"):
                assert re.fullmatch(r"[^@]+@[0-9a-f]{40}", action)


@pytest.mark.parametrize(
    "name",
    [
        "postgraduate",
        "postgres",
        "template0",
        "template1",
        "production",
        "../postgres",
        'x"; DROP DATABASE postgraduate;',
    ],
)
def test_database_cleanup_protects_business_and_system_databases(name):
    with pytest.raises(ValueError):
        delete_database.validate_target(name)


@pytest.mark.skipif(
    not shutil.which("age"), reason="age binary required for encryption round trip"
)
def test_age_encryption_roundtrip_restores_exact_native_backup(tmp_path):
    identity = tmp_path / "identity"
    subprocess.run(["age-keygen", "-o", str(identity)], check=True, capture_output=True)
    public = subprocess.run(
        ["age-keygen", "-y", str(identity)], check=True, capture_output=True, text=True
    ).stdout
    recipients = tmp_path / "recipients"
    recipients.write_text(public)
    source_dir = tmp_path / "host-20261227T000000Z-abcdef"
    source_dir.mkdir(mode=0o700)
    (source_dir / "COMPLETE").touch()
    (source_dir / "state.db").write_bytes(b"synthetic state")
    (source_dir / "server-token").write_bytes(b"synthetic recovery token")
    encrypted = seal_backup.seal(source_dir, recipients)
    restored = subprocess.run(
        ["age", "-d", "-i", str(identity), str(encrypted / "backup.tar.age")],
        check=True,
        capture_output=True,
    ).stdout
    with tarfile.open(fileobj=io.BytesIO(restored)) as archive:
        assert archive.extractfile("state.db").read() == b"synthetic state"
        assert archive.extractfile("server-token").read() == b"synthetic recovery token"
    assert not list(encrypted.glob("*.partial"))


@pytest.mark.skipif(
    not shutil.which("age"), reason="age binary required for encryption retry"
)
def test_failed_encryption_can_retry_without_stale_partial(tmp_path, monkeypatch):
    identity = tmp_path / "identity"
    subprocess.run(["age-keygen", "-o", str(identity)], check=True, capture_output=True)
    recipients = tmp_path / "recipients"
    recipients.write_text(
        subprocess.run(
            ["age-keygen", "-y", str(identity)],
            check=True,
            capture_output=True,
            text=True,
        ).stdout
    )
    source_dir = tmp_path / "20261227T000000Z-abcdef"
    source_dir.mkdir(mode=0o700)
    (source_dir / "COMPLETE").touch()
    (source_dir / "postgres.dump").write_bytes(b"private data")
    original = seal_backup.encrypt_files
    calls = 0

    def flaky(entries, target_recipients, archive):
        nonlocal calls
        calls += 1
        if calls == 1:
            archive.write_bytes(b"partial")
            raise ValueError("transient encryption failure")
        return original(entries, target_recipients, archive)

    monkeypatch.setattr(seal_backup, "encrypt_files", flaky)
    with pytest.raises(ValueError, match="transient encryption failure"):
        seal_backup.seal(source_dir, recipients)
    assert not (tmp_path / ("sealed-" + source_dir.name)).exists()
    assert not list(tmp_path.glob(".seal-tmp-*"))
    encrypted = seal_backup.seal(source_dir, recipients)
    assert set(path.name for path in encrypted.iterdir()) == {
        "backup.tar.age",
        "manifest.json",
        "COMPLETE",
    }


@pytest.mark.skipif(
    not shutil.which("age"), reason="age binary required for legacy retry"
)
def test_incomplete_sealed_directory_recovers_and_removes_verified_plaintext(
    tmp_path, monkeypatch
):
    identity = tmp_path / "identity"
    subprocess.run(["age-keygen", "-o", str(identity)], check=True, capture_output=True)
    recipients = tmp_path / "recipients"
    recipients.write_text(
        subprocess.run(
            ["age-keygen", "-y", str(identity)],
            check=True,
            capture_output=True,
            text=True,
        ).stdout
    )
    source_dir = tmp_path / "host-20261227T000000Z-abcdef"
    source_dir.mkdir(mode=0o700)
    (source_dir / "COMPLETE").touch()
    (source_dir / "state.db").write_bytes(b"private state")
    sealed = tmp_path / ("sealed-" + source_dir.name)
    sealed.mkdir(mode=0o700)
    (sealed / "backup.tar.age.partial").write_bytes(b"partial")
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "seal_backup.py",
            str(tmp_path),
            "--recipients",
            str(recipients),
            "--remove-plaintext",
        ],
    )
    assert seal_backup.main() == 0
    assert not source_dir.exists()
    assert set(path.name for path in sealed.iterdir()) == {
        "backup.tar.age",
        "manifest.json",
        "COMPLETE",
    }


@pytest.mark.skipif(
    not shutil.which("age"), reason="age binary required for idempotent sealing"
)
def test_complete_sealed_backup_is_idempotent_and_removes_plaintext(
    tmp_path, monkeypatch
):
    identity = tmp_path / "identity"
    subprocess.run(["age-keygen", "-o", str(identity)], check=True, capture_output=True)
    recipients = tmp_path / "recipients"
    recipients.write_text(
        subprocess.run(
            ["age-keygen", "-y", str(identity)],
            check=True,
            capture_output=True,
            text=True,
        ).stdout
    )
    source_dir = tmp_path / "20261227T010000Z-abcdef"
    source_dir.mkdir(mode=0o700)
    (source_dir / "COMPLETE").touch()
    (source_dir / "postgres.dump").write_bytes(b"private data")
    encrypted = seal_backup.seal(source_dir, recipients)
    archive_stat = (encrypted / "backup.tar.age").stat()
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "seal_backup.py",
            str(tmp_path),
            "--recipients",
            str(recipients),
            "--remove-plaintext",
        ],
    )
    assert seal_backup.main() == 0
    assert not source_dir.exists()
    assert (encrypted / "COMPLETE").is_file()
    assert (encrypted / "backup.tar.age").stat().st_ino == archive_stat.st_ino


@pytest.mark.parametrize("failure", ["pause", "stop-nginx", "activate"])
def test_hardening_restores_timers_and_handles_partial_stop(
    tmp_path, monkeypatch, failure
):
    calls = []
    monkeypatch.setattr(harden_host, "GENERATED", tmp_path)
    monkeypatch.setattr(sys, "argv", ["harden_host.py", "--execute"])
    monkeypatch.setattr(harden_host.os, "geteuid", lambda: 0)
    monkeypatch.setattr(harden_host, "capture_state", lambda: (tmp_path, {}, [], {}))
    monkeypatch.setattr(harden_host, "load_security", lambda envs: {})
    monkeypatch.setattr(harden_host, "hardened_objects", lambda *args: ({}, []))
    monkeypatch.setattr(harden_host, "network_policies", lambda: [])
    monkeypatch.setattr(harden_host, "apply", lambda *args, **kwargs: None)
    monkeypatch.setattr(
        harden_host.subprocess,
        "run",
        lambda *args, **kwargs: SimpleNamespace(returncode=0),
    )

    def run(args):
        calls.append(args)
        if failure == "pause" and args[:2] == ["systemctl", "stop"]:
            raise RuntimeError("synthetic")

    def scale(roles, count):
        calls.append((roles, count))
        if failure == "stop-nginx":
            raise RuntimeError("synthetic")

    def activate(*args):
        raise RuntimeError("synthetic")

    monkeypatch.setattr(harden_host, "run", run)
    monkeypatch.setattr(harden_host, "scale", scale)
    monkeypatch.setattr(harden_host, "activate", activate)
    monkeypatch.setattr(
        harden_host, "restore_config", lambda *args: calls.append("restored")
    )
    with pytest.raises(RuntimeError):
        harden_host.main()
    assert ("restored" in calls) is (failure != "pause")
    assert ["systemctl", "start", "memograd-backup.timer"] in calls
    assert ["systemctl", "start", "memograd-backup-offsite.timer"] in calls
    assert ["systemctl", "start", "certbot-renew.timer"] in calls


def test_hardening_registers_signal_handlers_and_restores_backend_env(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(harden_host, "GENERATED", tmp_path)
    env_file = tmp_path / "backend.env"
    env_file.write_text("ORIGINAL=1\n")
    monkeypatch.setattr(harden_host, "BACKEND_ENV", env_file)
    recovery = tmp_path / "recovery"
    recovery.mkdir()
    (recovery / "backend.env").write_text("ORIGINAL=1\n")
    env_file.write_text("NEW=1\n")
    monkeypatch.setattr(sys, "argv", ["harden_host.py", "--execute"])
    monkeypatch.setattr(harden_host.os, "geteuid", lambda: 0)
    monkeypatch.setattr(harden_host, "capture_state", lambda: (recovery, {}, [], {}))
    monkeypatch.setattr(harden_host, "load_security", lambda envs: {})
    monkeypatch.setattr(harden_host, "hardened_objects", lambda *args: ({}, []))
    monkeypatch.setattr(harden_host, "network_policies", lambda: [])
    monkeypatch.setattr(harden_host, "apply", lambda *args, **kwargs: None)
    monkeypatch.setattr(harden_host, "run", lambda args: None)
    monkeypatch.setattr(
        harden_host.subprocess,
        "run",
        lambda *args, **kwargs: SimpleNamespace(returncode=0),
    )
    calls = []

    def scale(roles, count):
        calls.append((roles, count))
        raise InterruptedError("termination signal")

    def restore_config(deployments, source_secrets, policies, snapshot):
        harden_host.restore_environment(snapshot)
        calls.append("restored")

    monkeypatch.setattr(harden_host, "scale", scale)
    monkeypatch.setattr(harden_host, "restore_config", restore_config)
    signals = []
    monkeypatch.setattr(harden_host.signal, "getsignal", lambda signum: "old")
    monkeypatch.setattr(
        harden_host.signal,
        "signal",
        lambda signum, handler: signals.append((signum, handler)),
    )
    with pytest.raises(InterruptedError):
        harden_host.main()
    expected = {
        harden_host.signal.SIGTERM,
        harden_host.signal.SIGHUP,
        harden_host.signal.SIGINT,
    }
    assert expected.issubset({signum for signum, _ in signals})
    assert expected.issubset(
        {signum for signum, handler in signals if handler == "old"}
    )
    handler = next(
        registered
        for signum, registered in signals
        if signum == harden_host.signal.SIGTERM and callable(registered)
    )
    with pytest.raises(InterruptedError):
        handler(harden_host.signal.SIGTERM, None)
    assert env_file.read_text() == "ORIGINAL=1\n"
    assert "restored" in calls


def test_hardening_rollback_restores_existing_network_policies(tmp_path, monkeypatch):
    old = hardening.network_policies()[0]
    (tmp_path / "original-network.json").write_text(json.dumps([old]))
    calls = []
    applied = []
    monkeypatch.setattr(harden_host, "scale", lambda *args: None)
    monkeypatch.setattr(harden_host, "kubectl", lambda *args: calls.append(args))
    monkeypatch.setattr(harden_host, "apply", lambda value: applied.append(value))
    harden_host.restore_config({}, [], hardening.network_policies(), tmp_path)
    assert any(value == [old] for value in applied)
    deleted = next(args for args in calls if args[0] == "delete")
    assert old["metadata"]["name"] not in deleted


def test_offsite_completion_markers_follow_successful_data_transfer(
    tmp_path, monkeypatch
):
    calls = []
    monkeypatch.setattr(
        sync_backups.subprocess, "run", lambda args, **kwargs: calls.append(args)
    )
    sync_backups.copy_backups(
        [tmp_path / "sealed-example"], "backup@backup.example:/private/"
    )
    assert len(calls) == 2
    assert "--exclude=COMPLETE" in calls[0]
    assert "--include=COMPLETE" in calls[1]
    assert all("--delete" not in call for call in calls)

    def fail(args, **kwargs):
        raise subprocess.CalledProcessError(1, args)

    monkeypatch.setattr(sync_backups.subprocess, "run", fail)
    with pytest.raises(subprocess.CalledProcessError):
        sync_backups.copy_backups([tmp_path], "backup@backup.example:/private/")


def test_offsite_sync_does_not_force_duplicate_backup_and_is_paused_with_release():
    unit = (
        Path(__file__).resolve().parents[1] / "memograd-backup-offsite.service"
    ).read_text()
    assert "Requires=memograd-backup.service" not in unit
    assert "After=memograd-backup.service network-online.target" in unit
    assert "memograd-backup-offsite.timer" in release.TIMERS
    assert "memograd-backup-offsite.service" in release.SERVICES
