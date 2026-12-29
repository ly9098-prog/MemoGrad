"""Failure-injected K3s release contract tests; no cluster or real credentials."""

import copy
import hashlib
import io
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import tarfile

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import release  # noqa: E402


@pytest.mark.parametrize("operation", ["fsync", "replace"])
def test_atomic_json_failure_preserves_record_and_does_not_block_retry(
    tmp_path, monkeypatch, operation
):
    record = tmp_path / "CURRENT_IMAGE_RELEASE"
    release.private_json(record, {"revision": "previous"})
    original = getattr(release.os, operation)
    failures = []

    def fail_once(*args, **kwargs):
        if not failures:
            failures.append(True)
            raise OSError("temporary storage failure")
        return original(*args, **kwargs)

    monkeypatch.setattr(release.os, operation, fail_once)
    with pytest.raises(OSError):
        release.private_json(record, {"revision": "candidate"})
    assert json.loads(record.read_text()) == {"revision": "previous"}
    release.private_json(record, {"revision": "candidate"})
    assert json.loads(record.read_text()) == {"revision": "candidate"}
    assert list(tmp_path.iterdir()) == [record]
    assert record.stat().st_mode & 0o777 == 0o600


def test_exclusive_json_failure_does_not_publish_a_partial_marker(
    tmp_path, monkeypatch
):
    record = tmp_path / "PENDING_RELEASE"
    original = release.json.dump

    def fail_write(value, output, **kwargs):
        output.write("{")
        raise OSError("temporary write failure")

    monkeypatch.setattr(release.json, "dump", fail_write)
    with pytest.raises(OSError):
        release.private_json(record, {"directory": "candidate"}, exclusive=True)
    assert not record.exists()
    monkeypatch.setattr(release.json, "dump", original)
    release.private_json(record, {"directory": "candidate"}, exclusive=True)
    with pytest.raises(FileExistsError):
        release.private_json(record, {"directory": "another"}, exclusive=True)
    assert json.loads(record.read_text()) == {"directory": "candidate"}
    assert list(tmp_path.iterdir()) == [record]


@pytest.mark.parametrize("exclusive", [False, True])
def test_atomic_json_syncs_file_and_parent_directory(tmp_path, monkeypatch, exclusive):
    import stat

    synced = []
    original = release.os.fsync

    def sync(descriptor):
        synced.append(stat.S_ISDIR(os.fstat(descriptor).st_mode))
        original(descriptor)

    monkeypatch.setattr(release.os, "fsync", sync)
    release.private_json(tmp_path / "state.json", {}, exclusive=exclusive)
    assert synced == [False, True]


def test_atomic_json_ignores_legacy_temporary_file_without_overwriting_it(tmp_path):
    record = tmp_path / "CURRENT_IMAGE_RELEASE"
    stale = tmp_path / "CURRENT_IMAGE_RELEASE.tmp"
    stale.write_text("previous interrupted write")
    release.private_json(record, {"revision": "candidate"})
    assert json.loads(record.read_text()) == {"revision": "candidate"}
    assert stale.read_text() == "previous interrupted write"


BACKEND = "ghcr.io/test/backend@sha256:" + "a" * 64
FRONTEND = "ghcr.io/test/frontend@sha256:" + "b" * 64
REVISION = "c" * 40


@pytest.fixture
def request_file(tmp_path, monkeypatch):
    generated = tmp_path / ".generated"
    generated.mkdir(mode=0o700)
    monkeypatch.setattr(release, "GENERATED", generated)
    monkeypatch.setattr(release, "LOCK", generated / "release.lock")
    directory = generated / "actions-42-1"
    directory.mkdir(mode=0o700)
    request = {
        "release_id": "42-1",
        "revision": REVISION,
        "images": {"backend": BACKEND, "frontend": FRONTEND},
        "archives": {},
    }
    for role in request["images"]:
        path = directory / (role + ".oci.tar")
        with tarfile.open(path, "w") as archive:
            for name in ("index.json", "oci-layout"):
                entry = tarfile.TarInfo(name)
                content = b"{}"
                entry.size = len(content)
                archive.addfile(entry, io.BytesIO(content))
        path.chmod(0o600)
        request["archives"][role] = {
            "file": path.name,
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        }
    path = directory / "request.json"
    release.private_json(path, request, exclusive=True)
    return path


def change_request(path, change):
    request = json.loads(path.read_text())
    change(request)
    path.write_text(json.dumps(request))


def source_deployment(role):
    return {
        "apiVersion": "apps/v1",
        "kind": "Deployment",
        "metadata": {
            "name": role,
            "namespace": "memograd",
            "resourceVersion": "8",
            "uid": "old-id",
            "generation": 2,
            "annotations": {
                "kubectl.kubernetes.io/last-applied-configuration": "old",
                "keep": "yes",
            },
        },
        "status": {"availableReplicas": 1},
        "spec": {
            "replicas": 1,
            "strategy": {"type": "Recreate"},
            "selector": {"matchLabels": {"role": role}},
            "template": {
                "metadata": {
                    "labels": {"role": role},
                    "annotations": {"config": "stable"},
                },
                "spec": {
                    "nodeSelector": {"kubernetes.io/hostname": "memograd-1"},
                    "containers": [
                        {
                            "name": role,
                            "image": "registry.local/old@sha256:" + "d" * 64,
                            "envFrom": [{"secretRef": {"name": role + "-env"}}],
                            "command": ["original", role],
                            "volumeMounts": [
                                {"name": "existing", "mountPath": "/persistent"}
                            ],
                        }
                    ],
                    "initContainers": [
                        {"name": "require-migrated-data", "image": "original"}
                    ],
                    "volumes": [
                        {
                            "name": "existing",
                            "persistentVolumeClaim": {"claimName": "unchanged"},
                        }
                    ],
                },
            },
        },
    }


def test_request_requires_private_verified_immutable_inputs(request_file):
    data = release.validate_request(request_file)
    assert data["images"]["backend"] == BACKEND
    assert len(list(request_file.parent.iterdir())) == 3


@pytest.mark.parametrize(
    "transport,archives,valid",
    [
        ("registry", {}, True),
        ("offline", {}, False),
        ("unknown", {}, False),
        ("registry", {"backend": {}}, False),
    ],
)
def test_registry_request_preserves_immutable_images_without_archives(
    request_file, transport, archives, valid
):
    change_request(
        request_file, lambda data: data.update(transport=transport, archives=archives)
    )
    if valid:
        assert release.validate_request(request_file)["transport"] == "registry"
        change_request(
            request_file,
            lambda data: data["images"].update(backend="ghcr.io/test/backend:latest"),
        )
    with pytest.raises(ValueError):
        release.validate_request(request_file)


@pytest.mark.parametrize(
    "mismatch",
    [
        None,
        "revision",
        "origins",
        "pull",
        "disk-before",
        "disk-between",
        "disk-after",
        "agreement",
        "privacy",
        "missing-consent-label",
        "defaults",
    ],
)
def test_registry_pull_checks_candidate_labels_before_any_downtime(
    request_file, monkeypatch, mismatch
):
    import base64

    candidate = release.Release(request_file, json.loads(request_file.read_text()))
    candidate.request.update(transport="registry", archives={})
    origins = {
        "USER_WEB_BASE_URL": "https://web.test",
        "ADMIN_WEB_BASE_URL": "https://admin.test",
        "USER_AGREEMENT_VERSION": "2026-12-26",
        "PRIVACY_POLICY_VERSION": "2026-12-26",
    }
    if mismatch == "defaults":
        origins.pop("USER_AGREEMENT_VERSION")
        origins.pop("PRIVACY_POLICY_VERSION")
    calls = []
    gibibyte = 1024**3
    free = iter(
        {
            "disk-before": [12 * gibibyte - 1],
            "disk-between": [12 * gibibyte, 8 * gibibyte - 1],
            "disk-after": [12 * gibibyte, 8 * gibibyte, 4 * gibibyte - 1],
        }.get(mismatch, [12 * gibibyte, 8 * gibibyte, 4 * gibibyte])
    )
    monkeypatch.setattr(
        release.shutil,
        "disk_usage",
        lambda path: type("Usage", (), {"free": next(free)})(),
    )
    monkeypatch.setattr(
        candidate,
        "kubectl",
        lambda *args: json.dumps(
            {
                "data": {
                    key: base64.b64encode(value.encode()).decode()
                    for key, value in origins.items()
                },
            }
        ),
    )

    def run(command, **kwargs):
        calls.append(command)
        if mismatch == "pull":
            raise RuntimeError("registry unavailable")
        return subprocess.CompletedProcess(command, 0, "", "")

    monkeypatch.setattr(candidate, "run", run)
    monkeypatch.setattr(
        candidate,
        "image_config",
        lambda image: {
            "config": {
                "Labels": {
                    "org.opencontainers.image.revision": "d" * 40
                    if mismatch == "revision"
                    else REVISION,
                    "io.memograd.user-web-origin": "https://other.test"
                    if mismatch == "origins"
                    else origins["USER_WEB_BASE_URL"],
                    "io.memograd.admin-web-origin": origins["ADMIN_WEB_BASE_URL"],
                    "io.memograd.user-agreement-version": (
                        None
                        if mismatch == "missing-consent-label"
                        else "2026-11-20"
                        if mismatch == "agreement"
                        else "2026-12-26"
                    ),
                    "io.memograd.privacy-policy-version": (
                        "2026-11-20" if mismatch == "privacy" else "2026-12-26"
                    ),
                }
            }
        },
    )
    if mismatch not in (None, "defaults"):
        with pytest.raises((ValueError, RuntimeError)):
            candidate.import_images()
        if mismatch.startswith("disk-"):
            expected_pulls = {"disk-before": 0, "disk-between": 1, "disk-after": 2}
            assert len(calls) == expected_pulls[mismatch]
    else:
        candidate.import_images()
        assert calls == [
            ["k3s", "crictl", "pull", "--pull-timeout", "9m", image]
            for image in (BACKEND, FRONTEND)
        ]
    assert not candidate.quiesced and not candidate.new_writers_started


@pytest.mark.parametrize(
    "mutation",
    [
        lambda r: r["images"].update(backend="ghcr.io/test/backend:latest"),
        lambda r: r.update(revision="main"),
        lambda r: r.update(release_id="../42"),
        lambda r: r["archives"]["backend"].update(file="../backend.oci.tar"),
        lambda r: r["archives"]["backend"].update(sha256="e" * 64),
    ],
)
def test_bad_request_fails_before_deployment(request_file, mutation):
    change_request(request_file, mutation)
    with pytest.raises(ValueError):
        release.validate_request(request_file)
    assert not (release.GENERATED / "PENDING_RELEASE").exists()


def test_archive_tamper_and_symlink_are_rejected(request_file):
    archive = request_file.parent / "backend.oci.tar"
    archive.write_bytes(b"corrupt")
    with pytest.raises(ValueError, match="checksum"):
        release.validate_request(request_file)
    archive.unlink()
    archive.symlink_to(request_file.parent / "frontend.oci.tar")
    with pytest.raises(ValueError, match="symlink"):
        release.validate_request(request_file)


@pytest.mark.parametrize("kind", ["world-readable", "unsafe-path", "symlink-member"])
def test_archive_permissions_and_member_types(request_file, kind):
    archive = request_file.parent / "backend.oci.tar"
    if kind == "world-readable":
        archive.chmod(0o644)
    else:
        with tarfile.open(archive, "w") as content:
            entry = tarfile.TarInfo("../outside" if kind == "unsafe-path" else "link")
            if kind == "symlink-member":
                entry.type = tarfile.SYMTYPE
                entry.linkname = "/outside"
            content.addfile(entry)
        change_request(
            request_file,
            lambda r: r["archives"]["backend"].update(
                sha256=hashlib.sha256(archive.read_bytes()).hexdigest()
            ),
        )
    with pytest.raises(ValueError):
        release.validate_request(request_file)


@pytest.mark.parametrize("role", release.ROLES)
def test_image_change_preserves_live_config_and_data_bindings(role):
    original = source_deployment(role)
    before = copy.deepcopy(original)
    updated = release.deployment_document(original, BACKEND, REVISION)
    assert original == before
    pod = updated["spec"]["template"]["spec"]
    old_pod = original["spec"]["template"]["spec"]
    for field in ("envFrom", "command", "volumeMounts"):
        assert pod["containers"][0][field] == old_pod["containers"][0][field]
    assert pod["volumes"] == old_pod["volumes"]
    assert pod["initContainers"][0]["image"] == BACKEND
    assert "resourceVersion" not in updated["metadata"]
    assert "status" not in updated
    assert updated["metadata"]["annotations"] == {"keep": "yes"}


def test_database_and_unknown_init_cannot_be_upgraded_implicitly():
    with pytest.raises(ValueError):
        release.deployment_document(source_deployment("postgres"), BACKEND, REVISION)
    source = source_deployment("app")
    source["spec"]["template"]["spec"]["initContainers"][0]["name"] = "migrate-schema"
    with pytest.raises(ValueError):
        release.deployment_document(source, BACKEND, REVISION)


class SimulatedRelease(release.Release):
    def __init__(self, path, request, failure=None):
        super().__init__(path, request)
        self.failure = failure
        self.calls = []
        self.failed_once = False

    def action(self, name):
        self.calls.append((self.stage, name))
        if self.failure == (self.stage, name) and not self.failed_once:
            self.failed_once = True
            raise RuntimeError("synthetic-private-diagnostic")

    def preflight(self):
        self.action("preflight")
        self.previous = {
            r: release.deployment_document(source_deployment(r))
            for r in (*release.ROLES, "nginx")
        }

    def import_images(self):
        self.action("import")

    def apply(self, documents, *, dry_run=False):
        self.action("dry-run" if dry_run else "apply")
        assert len(documents) == 6
        assert all(d["spec"]["replicas"] == 0 for d in documents)
        assert not {"postgres", "redis"} & {d["metadata"]["name"] for d in documents}

    def probe_schema(self):
        self.action("schema")

    def pause_timers(self):
        self.paused_timers = ["memograd-backup.timer"]
        self.action("pause-timers")

    def scale(self, roles, replicas):
        if (
            roles == release.ROLES
            and replicas == 1
            and self.stage == "start-candidate-writers"
        ):
            assert json.loads((self.directory / "result.json").read_text())[
                "new_writers_started"
            ]
        self.action("scale:" + ",".join(roles) + ":" + str(replicas))

    def wait_no_pods(self, role):
        self.action("fully-stopped:" + role)

    def ready(self, roles):
        self.action("ready:" + ",".join(roles))

    def health(self):
        self.action("health")

    def run(self, args, **kwargs):
        self.action("command:" + " ".join(args))
        if args[:2] == ["systemctl", "show"]:
            return subprocess.CompletedProcess(
                args, 0, "ActiveState=inactive\nJob=0\n", ""
            )
        return subprocess.CompletedProcess(args, 0, "", "")


def simulated(path, failure=None):
    return SimulatedRelease(path, json.loads(path.read_text()), failure)


def make_request(generated, release_id, revision):
    directory = generated / ("actions-" + release_id)
    directory.mkdir(mode=0o700)
    request = {
        "release_id": release_id,
        "revision": revision,
        "images": {"backend": BACKEND, "frontend": FRONTEND},
        "archives": {},
    }
    for role in request["images"]:
        path = directory / (role + ".oci.tar")
        with tarfile.open(path, "w") as archive:
            for name in ("index.json", "oci-layout"):
                entry = tarfile.TarInfo(name)
                content = b"{}"
                entry.size = len(content)
                archive.addfile(entry, io.BytesIO(content))
        path.chmod(0o600)
        request["archives"][role] = {
            "file": path.name,
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        }
    path = directory / "request.json"
    release.private_json(path, request, exclusive=True)
    return path


def private_file(path, content):
    path.write_bytes(content)
    path.chmod(0o600)


def prepare_failed_release(request_file):
    directory = request_file.parent
    result_path = directory / "result.json"
    release.private_json(
        result_path,
        {
            "status": "failed",
            "stage": "restore-maintenance-timers",
            "release_id": "42-1",
            "new_writers_started": True,
            "recovered": False,
            "elapsed_seconds": 224,
            "stage_durations": {"start-candidate-writers": 180},
            "failed_stage": "start-candidate-writers",
        },
        exclusive=True,
    )
    return result_path


def write_sealed_backup(root, name, source_name, mtime):
    directory = root / name
    directory.mkdir(mode=0o700)
    archive = b"sealed backup payload"
    private_file(directory / "backup.tar.age", archive)
    private_file(directory / "COMPLETE", b"Encrypted backup completed.\n")
    release.private_json(
        directory / "manifest.json",
        {
            "source": source_name,
            "sha256": hashlib.sha256(archive).hexdigest(),
            "files": {"postgres.dump": {"bytes": 1}},
        },
        exclusive=True,
    )
    os.utime(directory, (mtime, mtime))
    return directory


def prepare_forward_recovery(request_file, monkeypatch, successor_revision):
    generated = request_file.parent.parent
    failed_request = json.loads(request_file.read_text())
    result_path = prepare_failed_release(request_file)
    request_time = 1_800_000_000
    result_time = request_time + 100
    os.utime(request_file, (request_time, request_time))
    os.utime(result_path, (result_time, result_time))
    backup_root = request_file.parent / "backups"
    backup_root.mkdir(mode=0o700)
    write_sealed_backup(
        backup_root,
        "sealed-20261229T094834Z-fbAGec",
        "20261229T094834Z-fbAGec",
        request_time + 50,
    )
    write_sealed_backup(
        backup_root,
        "sealed-host-20261229T094847Z-qlstsci1",
        "host-20261229T094847Z-qlstsci1",
        request_time + 51,
    )
    deployments = []
    for role in release.ALL_ROLES:
        document = source_deployment(role)
        container = document["spec"]["template"]["spec"]["containers"][0]
        container["image"] = (
            failed_request["images"]["backend"]
            if role in release.ROLES[:3]
            else failed_request["images"]["frontend"]
            if role in release.ROLES
            else "registry.local/" + role + "@sha256:" + "9" * 64
        )
        document["spec"]["template"]["metadata"].setdefault("annotations", {})[
            "memograd.io/source-revision"
        ] = failed_request["revision"]
        document["status"] = {
            "availableReplicas": 1,
            "readyReplicas": 1,
            "replicas": 1,
        }
        deployments.append(document)
    monkeypatch.setattr(
        release.Release,
        "kubectl",
        lambda self, *args, **kwargs: (
            json.dumps({"items": deployments})
            if args[:2] == ("get", "deployments")
            else pytest.fail("unexpected kubectl call")
        ),
    )
    monkeypatch.setattr(release.Release, "health", lambda self: None)
    monkeypatch.setattr(
        release.Release, "schema_versions", lambda self: ["v38_notification_channels"]
    )
    monkeypatch.setattr(release, "BACKUP_ROOT", backup_root)
    successor_path = make_request(generated, "43-1", successor_revision)
    release.private_json(
        release.GENERATED / "PENDING_RELEASE",
        {"directory": str(request_file.parent)},
        exclusive=True,
    )
    for name in ("ACTIVE", "CURRENT_RELEASE"):
        path = release.GENERATED / name
        path.write_text("private server path\n")
        path.chmod(0o600)
    return {
        "failed_request": failed_request,
        "result_path": result_path,
        "successor_path": successor_path,
        "backup_root": backup_root,
    }


class ForwardSimulatedRelease(SimulatedRelease):
    def preflight(self):
        self.action("preflight")
        release.Release.preflight(self)


@pytest.mark.parametrize(
    "mutation",
    [
        "valid",
        "missing",
        "version",
        "entrypoint",
        "always-healthy",
        "always-unhealthy",
        "no-heartbeat",
    ],
)
def test_candidate_health_protocol_is_checked_before_downtime(
    request_file, monkeypatch, mutation
):
    candidate_root = request_file.parent / "candidate"
    module_dir = candidate_root / "app" / "core"
    module_dir.mkdir(parents=True)
    (module_dir / "__init__.py").write_text("")
    (module_dir.parent / "__init__.py").write_text("")
    source = (
        Path(__file__).resolve().parents[3] / "backend/app/core/role_health.py"
    ).read_text()
    if mutation == "version":
        source += "\nROLE_HEALTH_PROTOCOL = 0\n"
    elif mutation == "entrypoint":
        source += "\nmonitor_role_health = None\n"
    elif mutation in {"always-healthy", "always-unhealthy"}:
        source = source.replace(
            "return 0 if check_role_health(args.check) else 1",
            "return 0" if mutation == "always-healthy" else "return 1",
        )
    elif mutation == "no-heartbeat":
        source = source.replace(
            '_heartbeat(path, role, registry), name="role-health-heartbeat"',
            'asyncio.Event().wait(), name="role-health-heartbeat"',
        )
    if mutation != "missing":
        (module_dir / "role_health.py").write_text(source)
    monkeypatch.setenv("PYTHONPATH", str(candidate_root))
    candidate = simulated(request_file)

    def probe():
        candidate.action("schema")
        subprocess.run(
            [sys.executable, "-B", "-O", "-c", release.ROLE_HEALTH_PROBE],
            cwd=candidate_root,
            capture_output=True,
            timeout=15,
            check=True,
        )

    monkeypatch.setattr(candidate, "probe_schema", probe)
    if mutation == "valid":
        candidate.deploy()
        assert candidate.new_writers_started
    else:
        with pytest.raises(subprocess.CalledProcessError):
            candidate.deploy()
        assert not candidate.new_writers_started
        assert not any(action.startswith("scale:") for _, action in candidate.calls)
        assert not any(action == "pause-timers" for _, action in candidate.calls)
        assert not (release.GENERATED / "PENDING_RELEASE").exists()
        result = json.loads((request_file.parent / "result.json").read_text())
        assert result["failed_stage"] == "server-dry-run-and-schema-check"


@pytest.mark.parametrize(
    "role,expected", [("app", 480), ("worker", 465), ("scheduler", 465)]
)
def test_rollout_budget_covers_startup_readiness_and_initialization(
    request_file, monkeypatch, role, expected
):
    candidate = release.Release(request_file, json.loads(request_file.read_text()))
    document = source_deployment(role)
    container = document["spec"]["template"]["spec"]["containers"][0]
    container["startupProbe"] = {
        "periodSeconds": 10,
        "timeoutSeconds": 5,
        "failureThreshold": 30,
    }
    container["readinessProbe"] = {
        "periodSeconds": 10 if role == "app" else 15,
        "timeoutSeconds": 5,
        "failureThreshold": 6 if role == "app" else 3,
    }
    candidate.previous = {role: document}
    calls = []

    def command(args, **kwargs):
        calls.append((args, kwargs))
        return subprocess.CompletedProcess(args, 0, "", "")

    monkeypatch.setattr(candidate, "run", command)
    candidate.ready((role,))
    args, kwargs = calls[0]
    assert args[-1] == f"--timeout={expected}s"
    assert f"--request-timeout={expected + 15}s" in args
    assert kwargs["timeout"] >= expected + 30


def test_rollout_budget_handles_delays_slow_probes_and_success_threshold():
    document = source_deployment("worker")
    container = document["spec"]["template"]["spec"]["containers"][0]
    assert release.rollout_timeout_seconds(document) == 180
    container["startupProbe"] = {
        "initialDelaySeconds": 20,
        "periodSeconds": 10,
        "timeoutSeconds": 15,
        "failureThreshold": 30,
    }
    container["readinessProbe"] = {
        "initialDelaySeconds": 15,
        "periodSeconds": 10,
        "failureThreshold": 3,
        "successThreshold": 5,
    }
    assert release.rollout_timeout_seconds(document) == 655


@pytest.mark.parametrize("signum", [signal.SIGTERM, signal.SIGINT])
@pytest.mark.parametrize(
    "stage", ["import-and-verify-images", "backup-with-writers-stopped"]
)
def test_signal_while_waiting_for_real_command_prevents_candidate_start(
    request_file, signum, stage
):
    script = r"""
import json, os, signal, sys
from pathlib import Path
from unittest.mock import patch
sys.path[:0] = sys.argv[1:3]
import release, test_release
path = Path(sys.argv[3])
signum, stage = int(sys.argv[4]), sys.argv[5]
release.GENERATED = path.parent.parent
release.LOCK = release.GENERATED / "release.lock"
candidate = test_release.simulated(path)
candidate.write_diagnostics = False
original_run = candidate.run
run_command = release.Release.run
sent = False
def blocking_command():
    global sent
    sent = True
    run_command(candidate, [sys.executable, "-B", "-c",
        f"import os,signal,time; time.sleep(0.1); os.kill(os.getppid(), {signum}); time.sleep(0.1)"], timeout=3)
def command(args, **kwargs):
    if args == ["systemctl", "start", "memograd-backup.service"]:
        blocking_command()
    return original_run(args, **kwargs)
if stage == "import-and-verify-images":
    candidate.import_images = blocking_command
else:
    candidate.run = command
with patch.object(release, "validate_request", return_value=candidate.request), \
     patch.object(release, "Release", return_value=candidate), \
     patch.object(release.os, "geteuid", return_value=0), \
     patch.dict(os.environ, {"NOTIFY_SOCKET": ""}), \
     patch.object(sys, "argv", ["release.py", "--execute", "--request", str(path)]):
    assert release.main() == 1
assert sent
assert candidate.interrupted
assert not candidate.new_writers_started
assert not (release.GENERATED / "CURRENT_IMAGE_RELEASE").exists()
assert (release.GENERATED / "PENDING_RELEASE").exists()
assert candidate.quiesced == (stage == "backup-with-writers-stopped")
assert candidate.recovered == candidate.quiesced
result = json.loads((path.parent / "result.json").read_text())
assert result["status"] == "failed"
assert result["failed_stage"] == stage
"""
    checked = subprocess.run(
        [
            sys.executable,
            "-B",
            "-c",
            script,
            str(Path(release.__file__).parent),
            str(Path(__file__).parent),
            str(request_file),
            str(signum),
            stage,
        ],
        text=True,
        capture_output=True,
        timeout=10,
    )
    assert checked.returncode == 0, checked.stderr


@pytest.mark.parametrize("query_error", [True, False])
def test_timer_snapshot_is_durable_before_any_timer_is_stopped(
    request_file, monkeypatch, query_error
):
    candidate = simulated(request_file)
    candidate.pause_timers = release.Release.pause_timers.__get__(candidate)
    stopped = []
    queried = []

    def command(args, **kwargs):
        if args[1] == "show":
            queried.append(args[-1])
            if query_error and args[-1] == release.TIMERS[-1]:
                raise RuntimeError("systemd query failed")
            active = "active" if args[-1] == release.TIMERS[0] else "inactive"
            return subprocess.CompletedProcess(
                args, 0, f"LoadState=loaded\nActiveState={active}\nJob=0\n", ""
            )
        if args[1] == "stop":
            snapshot = json.loads(
                (candidate.directory / "timer-state.json").read_text()
            )
            assert snapshot["paused_timers"] == [release.TIMERS[0]]
            assert set(release.TIMERS) <= set(queried)
            stopped.append(args[-1])
        return subprocess.CompletedProcess(args, 0, "", "")

    monkeypatch.setattr(candidate, "run", command)
    if query_error:
        with pytest.raises(RuntimeError, match="query failed"):
            candidate.pause_timers()
        assert stopped == []
    else:
        candidate.pause_timers()
        assert stopped == [release.TIMERS[0]]
        assert candidate.paused_timers == stopped


@pytest.mark.parametrize("abstract", [False, True])
def test_maintenance_budget_starts_after_preparation_before_stopping_writers(
    request_file, monkeypatch, tmp_path, abstract
):
    candidate = simulated(request_file)
    notification = str(tmp_path / "notify.sock")
    monkeypatch.setenv(
        "NOTIFY_SOCKET", "@" + notification if abstract else notification
    )
    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as receiver:
        receiver.bind("\0" + notification if abstract else notification)
        receiver.settimeout(1)
        original_scale = candidate.scale

        def scale(roles, replicas):
            if roles == ("nginx",) and replicas == 0:
                assert receiver.recv(128) == b"READY=1"
                assert candidate.calls[-1] == (
                    "pause-maintenance-timers",
                    "pause-timers",
                )
            original_scale(roles, replicas)

        monkeypatch.setattr(candidate, "scale", scale)
        candidate.deploy()


def test_notification_failure_restores_timers_without_stopping_writers(
    request_file, monkeypatch, tmp_path
):
    candidate = simulated(request_file)
    monkeypatch.setenv("NOTIFY_SOCKET", str(tmp_path / "missing.sock"))
    with pytest.raises(OSError):
        candidate.deploy()
    assert not any(action.startswith("scale:") for _, action in candidate.calls)
    assert (
        candidate.calls[-1][1]
        == "command:systemctl is-active --quiet memograd-backup.timer"
    )
    assert not (release.GENERATED / "PENDING_RELEASE").exists()


def test_release_remains_compatible_without_systemd_notification_socket(
    request_file, monkeypatch
):
    monkeypatch.delenv("NOTIFY_SOCKET", raising=False)
    candidate = simulated(request_file)
    candidate.deploy()
    assert (
        json.loads((request_file.parent / "result.json").read_text())["status"]
        == "succeeded"
    )


def test_stage_timings_include_elapsed_work_without_private_command_output(
    request_file, monkeypatch
):
    clock = [100.0]
    monkeypatch.setattr(release.time, "monotonic", lambda: clock[0])
    candidate = simulated(request_file)
    clock[0] = 102.0
    candidate.progress("import-and-verify-images")
    clock[0] = 112.0
    candidate.progress("server-dry-run-and-schema-check")
    clock[0] = 115.0
    candidate.result("failed")
    data = json.loads((request_file.parent / "result.json").read_text())
    assert data["elapsed_seconds"] == 15
    assert data["stage_durations"] == {
        "preflight": 2,
        "import-and-verify-images": 10,
        "server-dry-run-and-schema-check": 3,
    }
    clock[0] = 117.0
    candidate.result("failed")
    data = json.loads((request_file.parent / "result.json").read_text())
    assert data["stage_durations"]["server-dry-run-and-schema-check"] == 5


def test_success_orders_import_schema_stop_backup_and_edge(request_file):
    candidate = simulated(request_file)
    candidate.deploy()
    result = json.loads((request_file.parent / "result.json").read_text())
    assert result["status"] == "succeeded"
    assert not (release.GENERATED / "PENDING_RELEASE").exists()
    calls = candidate.calls

    def index(stage, action):
        return calls.index((stage, action))

    assert index("import-and-verify-images", "import") < index(
        "server-dry-run-and-schema-check", "schema"
    )
    assert index("server-dry-run-and-schema-check", "schema") < index(
        "stop-edge-and-writers", "scale:nginx:0"
    )
    assert index("stop-edge-and-writers", "fully-stopped:web") < index(
        "backup-with-writers-stopped", "command:systemctl start memograd-backup.service"
    )
    assert index("start-candidate-writers", "ready:" + ",".join(release.ROLES)) < index(
        "restore-public-edge", "scale:nginx:1"
    )
    assert calls[-1] == (
        "restore-maintenance-timers",
        "command:systemctl is-active --quiet memograd-backup.timer",
    )
    current = json.loads((release.GENERATED / "CURRENT_IMAGE_RELEASE").read_text())
    assert current["revision"] == REVISION
    assert not (release.GENERATED / "CURRENT_RELEASE").exists()


@pytest.mark.parametrize("transport", ["offline", "registry"])
def test_disk_loss_during_maintenance_wait_aborts_before_stopping_writers(
    request_file, monkeypatch, transport
):
    candidate = simulated(request_file)
    candidate.request["transport"] = transport
    free = [12 * 1024**3]
    original = candidate.pause_timers

    def pause():
        original()
        free[0] = release.DISK_RESERVE - 1

    monkeypatch.setattr(candidate, "pause_timers", pause)
    monkeypatch.setattr(
        release.shutil,
        "disk_usage",
        lambda path: type("Usage", (), {"free": free[0]})(),
    )
    with pytest.raises(ValueError, match="disk reserve"):
        candidate.deploy()
    assert not candidate.quiesced
    assert not any(action.startswith("scale:") for _, action in candidate.calls)
    assert (
        candidate.calls[-1][1]
        == "command:systemctl is-active --quiet memograd-backup.timer"
    )
    assert not (release.GENERATED / "PENDING_RELEASE").exists()
    assert (
        json.loads((request_file.parent / "result.json").read_text())["status"]
        == "failed"
    )


@pytest.mark.parametrize("fail", [False, True])
def test_timer_restoration_has_its_own_duration_and_preserves_failure(
    request_file, monkeypatch, fail
):
    clock = [100.0]
    monkeypatch.setattr(release.time, "monotonic", lambda: clock[0])
    candidate = simulated(request_file)
    original = candidate.run

    def command(args, **kwargs):
        if args == ["systemctl", "start", "memograd-backup.timer"]:
            clock[0] += 42
            if fail:
                raise RuntimeError("timer failed")
        return original(args, **kwargs)

    monkeypatch.setattr(candidate, "run", command)
    if fail:
        with pytest.raises(RuntimeError, match="timer"):
            candidate.deploy()
    else:
        candidate.deploy()
    data = json.loads((request_file.parent / "result.json").read_text())
    assert data["status"] == ("failed" if fail else "succeeded")
    assert data["stage_durations"]["restore-maintenance-timers"] == 42
    assert data["stage_durations"]["restore-public-edge"] == 0


@pytest.mark.parametrize(
    "failure",
    [
        ("import-and-verify-images", "import"),
        ("server-dry-run-and-schema-check", "dry-run"),
        ("server-dry-run-and-schema-check", "schema"),
        ("pause-maintenance-timers", "pause-timers"),
    ],
)
def test_preflight_failure_keeps_public_service_untouched(request_file, failure):
    candidate = simulated(request_file, failure)
    with pytest.raises(RuntimeError):
        candidate.deploy()
    assert not any(action.startswith("scale:") for _, action in candidate.calls)
    assert not candidate.new_writers_started
    assert not (release.GENERATED / "PENDING_RELEASE").exists()
    result = (request_file.parent / "result.json").read_text()
    assert "synthetic-private-diagnostic" not in result
    assert json.loads(result)["status"] == "failed"
    assert json.loads(result)["failed_stage"] == failure[0]
    candidate.result("failed")
    assert (
        json.loads((request_file.parent / "result.json").read_text())["failed_stage"]
        == failure[0]
    )


def test_timing_write_failure_still_restores_maintenance_timers(
    request_file, monkeypatch
):
    candidate = simulated(request_file)
    original = candidate.result

    def record(status):
        if candidate.stage == "restore-maintenance-timers" and status == "running":
            raise OSError("timing output unavailable")
        original(status)

    monkeypatch.setattr(candidate, "result", record)
    candidate.deploy()
    assert (
        candidate.calls[-1][1]
        == "command:systemctl is-active --quiet memograd-backup.timer"
    )
    assert (
        json.loads((request_file.parent / "result.json").read_text())["status"]
        == "succeeded"
    )


@pytest.mark.parametrize(
    "failure",
    [
        ("stop-edge-and-writers", "scale:nginx:0"),
        ("stop-edge-and-writers", "fully-stopped:worker"),
        (
            "backup-with-writers-stopped",
            "command:systemctl start memograd-backup.service",
        ),
        ("apply-candidate-deployments", "apply"),
    ],
)
def test_failure_before_new_writes_restores_previous_live_deployments(
    request_file, failure
):
    candidate = simulated(request_file, failure)
    with pytest.raises(RuntimeError):
        candidate.deploy()
    assert candidate.recovered
    assert not candidate.new_writers_started
    assert not (release.GENERATED / "PENDING_RELEASE").exists()
    # Recovery restores app readiness before the old edge is reopened.
    ready = candidate.calls.index((failure[0], "ready:" + ",".join(release.ROLES)))
    edge = candidate.calls.index((failure[0], "scale:nginx:1"))
    assert ready < edge
    assert json.loads((request_file.parent / "result.json").read_text())["recovered"]


@pytest.mark.parametrize(
    "failure",
    [
        ("start-candidate-writers", "scale:" + ",".join(release.ROLES) + ":1"),
        ("start-candidate-writers", "ready:" + ",".join(release.ROLES)),
        ("restore-public-edge", "health"),
    ],
)
def test_failure_after_new_writes_closes_edge_and_preserves_pending(
    request_file, failure
):
    candidate = simulated(request_file, failure)
    with pytest.raises(RuntimeError):
        candidate.deploy()
    result = json.loads((request_file.parent / "result.json").read_text())
    assert candidate.new_writers_started and not candidate.recovered
    assert result["new_writers_started"] and result["status"] == "failed"
    assert (release.GENERATED / "PENDING_RELEASE").is_file()
    edge_actions = [
        action for _, action in candidate.calls if action.startswith("scale:nginx:")
    ]
    assert edge_actions[-1] == "scale:nginx:0"
    assert (failure[0], "fully-stopped:nginx") in candidate.calls
    assert not (release.GENERATED / "CURRENT_IMAGE_RELEASE").exists()


def test_failed_recovery_does_not_clear_pending_marker(request_file, monkeypatch):
    candidate = simulated(request_file, ("apply-candidate-deployments", "apply"))
    monkeypatch.setattr(candidate, "recover_previous", lambda: None)
    with pytest.raises(RuntimeError):
        candidate.deploy()
    assert not candidate.recovered
    assert (release.GENERATED / "PENDING_RELEASE").exists()


def test_existing_pending_release_blocks_before_image_import(request_file, monkeypatch):
    candidate = release.Release(request_file, json.loads(request_file.read_text()))
    for marker in ("ACTIVE", "CURRENT_RELEASE"):
        path = release.GENERATED / marker
        path.write_text("private server path\n")
        path.chmod(0o600)
    release.private_json(
        release.GENERATED / "PENDING_RELEASE", {"directory": "previous"}, exclusive=True
    )
    monkeypatch.setattr(
        candidate, "health", lambda: pytest.fail("must fail before API calls")
    )
    with pytest.raises(ValueError, match="earlier release"):
        candidate.preflight()


@pytest.mark.parametrize("transport", ["offline", "registry"])
@pytest.mark.parametrize("enough_space", [True, False])
def test_preflight_does_not_request_secret_or_modify_k3s(
    request_file, monkeypatch, transport, enough_space
):
    candidate = release.Release(request_file, json.loads(request_file.read_text()))
    if transport == "registry":
        candidate.request.update(transport="registry", archives={})
    archive_bytes = sum(
        (request_file.parent / item["file"]).stat().st_size
        for item in candidate.request["archives"].values()
    )
    budget = (
        2 * release.REGISTRY_IMAGE_BUDGET
        if transport == "registry"
        else 2 * archive_bytes
    )
    free = budget + release.DISK_RESERVE - (0 if enough_space else 1)
    for marker in ("ACTIVE", "CURRENT_RELEASE"):
        path = release.GENERATED / marker
        path.write_text("private server path\n")
        path.chmod(0o600)
    monkeypatch.setattr(candidate, "health", lambda: None)
    calls = []

    def read_only(*args, **kwargs):
        calls.append(args)
        return json.dumps({"items": [source_deployment(r) for r in release.ALL_ROLES]})

    monkeypatch.setattr(candidate, "kubectl", read_only)
    monkeypatch.setattr(
        release.shutil,
        "disk_usage",
        lambda path: type("Usage", (), {"free": free})(),
    )
    if enough_space:
        candidate.preflight()
    else:
        with pytest.raises(ValueError, match="disk reserve"):
            candidate.preflight()
    assert calls == [("get", "deployments", "-o", "json")]
    assert not (release.GENERATED / "PENDING_RELEASE").exists()


@pytest.mark.parametrize("index", [False, True])
def test_image_digest_verification_handles_manifest_and_attestation_index(
    request_file, monkeypatch, index
):
    candidate = release.Release(request_file, json.loads(request_file.read_text()))
    manifest_digest = "sha256:" + "d" * 64
    config_digest = "sha256:" + "e" * 64
    manifest = {"config": {"digest": config_digest}}
    root = (
        {
            "manifests": [
                {
                    "digest": manifest_digest,
                    "platform": {"os": "linux", "architecture": "amd64"},
                },
                {
                    "digest": "sha256:" + "f" * 64,
                    "platform": {"os": "unknown", "architecture": "unknown"},
                },
            ]
        }
        if index
        else manifest
    )
    config = {
        "architecture": "amd64",
        "os": "linux",
        "config": {
            "Labels": {
                "org.opencontainers.image.revision": REVISION,
            }
        },
    }
    calls = []

    def command(args, **kwargs):
        calls.append(args)
        if args[-3:-1] == ["content", "get"]:
            data = {
                BACKEND.split("@")[1]: root,
                manifest_digest: manifest,
                config_digest: config,
            }[args[-1]]
        elif args[-2:] == ["images", "ls"]:
            return subprocess.CompletedProcess(
                args,
                0,
                "REF TYPE DIGEST SIZE\n"
                + BACKEND
                + " application/vnd.oci.image.index.v1+json "
                + BACKEND.split("@")[1]
                + " 1MiB\n",
                "",
            )
        elif args[:3] == ["k3s", "crictl", "inspecti"]:
            data = {"status": {"id": config_digest, "repoDigests": [BACKEND]}}
        else:
            pytest.fail("unexpected image operation")
        return subprocess.CompletedProcess(args, 0, json.dumps(data), "")

    monkeypatch.setattr(candidate, "run", command)
    assert candidate.image_config(BACKEND) == config
    assert not any("pull" in call for call in calls)


def test_schema_probe_reads_live_database_and_mounts_read_only(
    request_file, monkeypatch
):
    candidate = release.Release(request_file, json.loads(request_file.read_text()))
    candidate.previous = {"app": source_deployment("app")}
    created = []

    def kubectl(*args, payload=None):
        if args[0] == "create":
            created.append(json.loads(payload))
            return "created"
        if args[0] == "get":
            return json.dumps({"status": {"phase": "Succeeded"}})
        assert args[0] == "delete"
        return "deleted"

    monkeypatch.setattr(candidate, "kubectl", kubectl)
    candidate.probe_schema()
    pod = created[0]["spec"]
    container = pod["containers"][0]
    assert container["imagePullPolicy"] == "Never"
    assert all(mount["readOnly"] for mount in container["volumeMounts"])
    assert not pod["automountServiceAccountToken"]
    assert container["envFrom"] == [{"secretRef": {"name": "schema-probe-env"}}]
    assert "SELECT version_num FROM alembic_version" in container["command"][-1]
    assert container["command"][-1].startswith(release.ROLE_HEALTH_PROBE)
    assert "upgrade" not in container["command"][-1]
    assert container["resources"]["limits"]["memory"] == "256Mi"


def test_activating_oneshot_is_waited_before_new_backup(request_file, monkeypatch):
    candidate = release.Release(request_file, json.loads(request_file.read_text()))
    states = iter(["activating", "activating", "inactive", "inactive", "inactive"])
    sleeps = []
    calls = []

    def command(args, **kwargs):
        calls.append(args)
        if args[1] == "is-active":
            return subprocess.CompletedProcess(args, 0, "", "")
        if args[1] == "show":
            if args[-1] in release.TIMERS:
                return subprocess.CompletedProcess(
                    args, 0, "LoadState=loaded\nActiveState=active\nJob=0\n", ""
                )
            return subprocess.CompletedProcess(
                args, 0, "ActiveState=" + next(states) + "\nJob=0\n", ""
            )
        return subprocess.CompletedProcess(args, 0, "", "")

    monkeypatch.setattr(candidate, "run", command)
    monkeypatch.setattr(release.time, "sleep", sleeps.append)
    candidate.pause_timers()
    assert sleeps == [2, 2]
    assert candidate.paused_timers == list(release.TIMERS)
    assert len([c for c in calls if c[1] == "show"]) == 8


def test_cleanup_timeout_still_restores_timers(request_file, monkeypatch):
    candidate = simulated(request_file)
    original = candidate.run

    def command(args, **kwargs):
        if args[:2] == ["k3s", "kubectl"]:
            raise subprocess.TimeoutExpired("private command", 1)
        return original(args, **kwargs)

    monkeypatch.setattr(candidate, "run", command)
    candidate.deploy()
    assert (
        json.loads((request_file.parent / "result.json").read_text())["status"]
        == "succeeded"
    )
    assert any(
        "systemctl is-active --quiet memograd-backup.timer" in a
        for _, a in candidate.calls
    )


@pytest.mark.parametrize(
    "trigger", ["probe-cleanup", "timer-report", "timer-command", "backup-start"]
)
@pytest.mark.parametrize("signum", [signal.SIGTERM, signal.SIGINT])
def test_real_signal_during_cleanup_cannot_commit_a_success(
    request_file, trigger, signum
):
    script = r"""
import json
import os
import signal
import sys
from pathlib import Path
from contextlib import ExitStack
from unittest.mock import patch

sys.path[:0] = sys.argv[1:3]
import release
import test_release

path = Path(sys.argv[3])
trigger = sys.argv[4]
signum = int(sys.argv[5])
release.GENERATED = path.parent.parent
release.LOCK = release.GENERATED / "release.lock"
candidate = test_release.simulated(path)
original_run = candidate.run
original_result = candidate.result
sent = False

def command(args, **kwargs):
    global sent
    cleanup = args[:2] == ["k3s", "kubectl"] and "delete" in args
    timer = args == ["systemctl", "start", "memograd-backup.timer"]
    backup = args == ["systemctl", "start", "memograd-backup.service"]
    should_interrupt = (
        trigger == "probe-cleanup" and cleanup
        or trigger == "timer-command" and timer
        or trigger == "backup-start" and backup
    )
    if not sent and should_interrupt:
        sent = True
        os.kill(os.getpid(), signum)
    return original_run(args, **kwargs)

def result(status):
    global sent
    if not sent and trigger == "timer-report" and candidate.stage == "restore-maintenance-timers":
        sent = True
        os.kill(os.getpid(), signum)
    return original_result(status)

candidate.run = command
candidate.result = result
with ExitStack() as context:
    context.enter_context(patch.object(release, "validate_request", return_value=candidate.request))
    context.enter_context(patch.object(release, "Release", return_value=candidate))
    context.enter_context(patch.object(release.os, "geteuid", return_value=0))
    context.enter_context(patch.object(sys, "argv", ["release.py", "--execute", "--request", str(path)]))
    outcome = release.main()
assert sent
assert outcome == 1, "termination was reported as success"
assert json.loads((path.parent / "result.json").read_text())["status"] == "failed"
assert (release.GENERATED / "PENDING_RELEASE").exists()
assert not (release.GENERATED / "CURRENT_IMAGE_RELEASE").exists()
assert (
    any("systemctl start memograd-backup.timer" in action for _, action in candidate.calls)
    or trigger == "timer-command"
)
if candidate.new_writers_started:
    edge = [action for _, action in candidate.calls if action.startswith("scale:nginx:")]
    assert edge[-1] == "scale:nginx:0"
"""
    checked = subprocess.run(
        [
            sys.executable,
            "-B",
            "-c",
            script,
            str(Path(release.__file__).parent),
            str(Path(__file__).parent),
            str(request_file),
            trigger,
            str(int(signum)),
        ],
        capture_output=True,
        text=True,
        timeout=10,
    )
    assert checked.returncode == 0, checked.stdout + checked.stderr


@pytest.mark.parametrize(
    "stop_state",
    ["inactive", "failed", "activating", "queued", "stop-error", "query-error"],
)
def test_backup_timeout_requires_confirmed_stop_before_recovery(
    request_file, monkeypatch, stop_state
):
    candidate = simulated(request_file)
    original = candidate.run
    calls = []
    original_recover = candidate.recover_previous

    def recover():
        assert calls[-1][:2] == ["systemctl", "show"]
        assert not candidate.backup_pending
        original_recover()

    def command(args, **kwargs):
        calls.append(args)
        if args == ["systemctl", "start", "memograd-backup.service"]:
            raise subprocess.TimeoutExpired(args, 900)
        if (
            args == ["systemctl", "stop", "memograd-backup.service"]
            and stop_state == "stop-error"
        ):
            raise subprocess.TimeoutExpired(args, 60)
        if args[:2] == ["systemctl", "show"]:
            if stop_state == "query-error":
                raise RuntimeError("cannot check backup")
            state = "inactive" if stop_state == "queued" else stop_state
            job = "123" if stop_state == "queued" else "0"
            return subprocess.CompletedProcess(
                args, 0, f"ActiveState={state}\nJob={job}\n", ""
            )
        return original(args, **kwargs)

    monkeypatch.setattr(candidate, "run", command)
    monkeypatch.setattr(candidate, "recover_previous", recover)
    with pytest.raises((RuntimeError, subprocess.TimeoutExpired)):
        candidate.deploy()
    assert ["systemctl", "stop", "memograd-backup.service"] in calls
    confirmed = stop_state in {"inactive", "failed"}
    assert candidate.recovered is confirmed
    assert (release.GENERATED / "PENDING_RELEASE").exists() is (not confirmed)
    if confirmed:
        stop_index = calls.index(["systemctl", "stop", "memograd-backup.service"])
        assert any(
            args[:2] == ["systemctl", "show"] for args in calls[stop_index + 1 :]
        )
    else:
        assert not any(
            action == "scale:app,worker,scheduler,admin,web:1"
            for _, action in candidate.calls
        )
        assert not any(
            args == ["systemctl", "start", "memograd-backup.timer"] for args in calls
        )


def test_final_release_record_failure_has_a_dedicated_stage(request_file, monkeypatch):
    candidate = simulated(request_file)
    original = release.private_json

    def write(path, data, **kwargs):
        if path.name == "CURRENT_IMAGE_RELEASE":
            raise OSError("cannot write release record")
        return original(path, data, **kwargs)

    monkeypatch.setattr(release, "private_json", write)
    with pytest.raises(OSError):
        candidate.deploy()
    candidate.result("failed")
    data = json.loads((request_file.parent / "result.json").read_text())
    assert data["failed_stage"] == "record-release"
    assert (release.GENERATED / "PENDING_RELEASE").exists()
    assert [
        action for _, action in candidate.calls if action.startswith("scale:nginx:")
    ][-1] == "scale:nginx:0"


@pytest.mark.parametrize(
    "properties",
    [
        "",
        "ActiveState=inactive\nJob=0\n",
        "LoadState=error\nActiveState=inactive\nJob=0\n",
        "LoadState=loaded\nActiveState=activating\nJob=0\n",
        "LoadState=loaded\nActiveState=inactive\nJob=123\n",
    ],
)
def test_unknown_timer_state_aborts_before_any_pause(
    request_file, monkeypatch, properties
):
    candidate = simulated(request_file)
    candidate.pause_timers = release.Release.pause_timers.__get__(candidate)
    original = candidate.run

    def command(args, **kwargs):
        if args[:2] == ["systemctl", "show"]:
            return subprocess.CompletedProcess(args, 0, properties, "")
        return original(args, **kwargs)

    monkeypatch.setattr(candidate, "run", command)
    with pytest.raises(RuntimeError, match="timer state"):
        candidate.deploy()
    assert not candidate.quiesced
    assert candidate.paused_timers == []
    assert not any("systemctl stop" in action for _, action in candidate.calls)


def test_failed_timer_restore_cannot_commit_success(request_file):
    candidate = simulated(
        request_file,
        ("restore-maintenance-timers", "command:systemctl start memograd-backup.timer"),
    )
    with pytest.raises(RuntimeError, match="timer"):
        candidate.deploy()
    result = json.loads((request_file.parent / "result.json").read_text())
    assert (
        result["status"] == "failed" and result["stage"] == "restore-maintenance-timers"
    )
    assert (release.GENERATED / "PENDING_RELEASE").exists()
    assert not (release.GENERATED / "CURRENT_IMAGE_RELEASE").exists()
    assert [
        action for _, action in candidate.calls if action.startswith("scale:nginx:")
    ][-1] == "scale:nginx:0"


def test_failure_after_pending_removal_reinstates_the_release_gate(
    request_file, monkeypatch
):
    candidate = simulated(request_file)
    original = Path.unlink
    marker = release.GENERATED / "PENDING_RELEASE"

    def unlink(path, **kwargs):
        original(path, **kwargs)
        if path == marker:
            raise OSError("release interrupted after marker removal")

    monkeypatch.setattr(Path, "unlink", unlink)
    with pytest.raises(OSError):
        candidate.deploy()
    assert marker.exists()
    assert (
        json.loads((candidate.directory / "result.json").read_text())["status"]
        == "failed"
    )
    assert [
        action for _, action in candidate.calls if action.startswith("scale:nginx:")
    ][-1] == "scale:nginx:0"


@pytest.mark.parametrize("timer_fails", [False, True])
def test_failed_release_keeps_pending_until_timers_and_result_are_persisted(
    request_file, monkeypatch, timer_fails
):
    candidate = simulated(request_file, ("pause-maintenance-timers", "pause-timers"))
    original_run = candidate.run
    original_result = candidate.result
    observed = []

    def command(args, **kwargs):
        if args == ["systemctl", "start", "memograd-backup.timer"]:
            observed.append((release.GENERATED / "PENDING_RELEASE").exists())
            if timer_fails:
                raise RuntimeError("timer restore failed")
        return original_run(args, **kwargs)

    def record(status):
        if candidate.stage == "restore-maintenance-timers":
            raise OSError("result unavailable")
        original_result(status)

    monkeypatch.setattr(candidate, "run", command)
    monkeypatch.setattr(candidate, "result", record)
    with pytest.raises((OSError, RuntimeError)):
        candidate.deploy()
    assert observed == [True]
    assert (release.GENERATED / "PENDING_RELEASE").exists()
    assert not (release.GENERATED / "CURRENT_IMAGE_RELEASE").exists()
    data = json.loads((request_file.parent / "result.json").read_text())
    assert data["failed_stage"] == "pause-maintenance-timers"


def test_original_failure_survives_secondary_timer_failure(request_file, monkeypatch):
    candidate = simulated(request_file, ("pause-maintenance-timers", "pause-timers"))
    original = candidate.run

    def command(args, **kwargs):
        if args == ["systemctl", "start", "memograd-backup.timer"]:
            raise RuntimeError("timer restore failed")
        return original(args, **kwargs)

    monkeypatch.setattr(candidate, "run", command)
    with pytest.raises(RuntimeError, match="timer"):
        candidate.deploy()
    candidate.result("failed")
    data = json.loads((request_file.parent / "result.json").read_text())
    assert data["stage"] == "restore-maintenance-timers"
    assert data["failed_stage"] == "pause-maintenance-timers"
    assert (release.GENERATED / "PENDING_RELEASE").exists()


@pytest.mark.parametrize("mode", ["--check-only", "--execute"])
def test_read_only_or_lock_failure_never_changes_existing_result(
    request_file, monkeypatch, mode
):
    existing = {"status": "running", "new_writers_started": True}
    release.private_json(request_file.parent / "result.json", existing, exclusive=True)
    monkeypatch.setattr(
        release, "validate_request", lambda p: json.loads(p.read_text())
    )
    monkeypatch.setattr(release.os, "geteuid", lambda: 0)
    monkeypatch.setattr(
        sys, "argv", ["release.py", "--request", str(request_file), mode]
    )

    def fail(*args, **kwargs):
        raise BlockingIOError()

    monkeypatch.setattr(release.Release, "preflight", fail)
    monkeypatch.setattr(release.fcntl, "flock", fail)
    assert release.main() == 1
    assert json.loads((request_file.parent / "result.json").read_text()) == existing


def test_main_handles_failed_result_write_without_exposing_raw_exception(
    request_file, monkeypatch, capsys
):
    monkeypatch.setattr(release.os, "geteuid", lambda: 0)
    monkeypatch.setattr(
        release, "validate_request", lambda path: json.loads(path.read_text())
    )
    monkeypatch.setattr(
        sys, "argv", ["release.py", "--request", str(request_file), "--execute"]
    )
    monkeypatch.setattr(release.signal, "signal", lambda *args: None)

    def fail_deploy(candidate):
        release.private_json(
            release.GENERATED / "PENDING_RELEASE",
            {"directory": str(candidate.directory)},
            exclusive=True,
        )
        raise RuntimeError("private-error-must-not-be-printed")

    def fail_result(candidate, status):
        raise OSError("private-error-must-not-be-printed")

    monkeypatch.setattr(release.Release, "deploy", fail_deploy)
    monkeypatch.setattr(release.Release, "result", fail_result)
    assert release.main() == 1
    assert "private-error-must-not-be-printed" not in str(capsys.readouterr())
    assert (release.GENERATED / "PENDING_RELEASE").exists()


@pytest.mark.parametrize("mismatch", [False, True])
def test_cri_cache_delay_retries_but_wrong_digest_fails_immediately(
    request_file, monkeypatch, mismatch
):
    candidate = release.Release(request_file, json.loads(request_file.read_text()))
    config_digest = "sha256:" + "e" * 64
    inspected = []

    def command(args, **kwargs):
        if args[-3:-1] == ["content", "get"]:
            value = (
                {"config": {"digest": config_digest}}
                if args[-1] != config_digest
                else {
                    "os": "linux",
                    "architecture": "amd64",
                    "config": {},
                }
            )
        elif args[-2:] == ["images", "ls"]:
            return subprocess.CompletedProcess(
                args,
                0,
                "HEADER\n" + BACKEND + " TYPE " + BACKEND.split("@")[1] + " 1MiB\n",
                "",
            )
        else:
            assert args[:3] == ["k3s", "crictl", "inspecti"]
            inspected.append(args)
            if len(inspected) == 1 and not mismatch:
                return subprocess.CompletedProcess(args, 1, "", "not visible yet")
            value = {
                "status": {
                    "id": "sha256:" + "f" * 64 if mismatch else config_digest,
                    "repoDigests": [BACKEND],
                }
            }
        return subprocess.CompletedProcess(args, 0, json.dumps(value), "")

    monkeypatch.setattr(candidate, "run", command)
    monkeypatch.setattr(release.time, "sleep", lambda n: None)
    if mismatch:
        with pytest.raises(ValueError, match="unexpected image config"):
            candidate.image_config(BACKEND)
        assert len(inspected) == 1
    else:
        candidate.image_config(BACKEND)
        assert len(inspected) == 2


SUCCESSOR_REVISION = "e" * 40


def test_forward_recovery_release_consumes_approval_and_preserves_failure_evidence(
    request_file, monkeypatch
):
    prepared = prepare_forward_recovery(request_file, monkeypatch, SUCCESSOR_REVISION)
    approval = release.approve_forward_recovery("42-1", SUCCESSOR_REVISION)
    assert (
        approval["failed_result_sha256"]
        == hashlib.sha256(prepared["result_path"].read_bytes()).hexdigest()
    )
    pending_before = (release.GENERATED / "PENDING_RELEASE").read_bytes()
    failed_result_before = prepared["result_path"].read_bytes()
    successor = ForwardSimulatedRelease(
        prepared["successor_path"],
        json.loads(prepared["successor_path"].read_text()),
    )
    successor.deploy()
    assert successor.new_writers_started and successor.recovered is False
    assert not (release.GENERATED / "PENDING_RELEASE").exists()
    assert not (release.GENERATED / "FORWARD_RECOVERY_APPROVAL").exists()
    assert prepared["result_path"].read_bytes() == failed_result_before
    current = json.loads((release.GENERATED / "CURRENT_IMAGE_RELEASE").read_text())
    assert current["directory"] == str(prepared["successor_path"].parent)
    assert current["revision"] == SUCCESSOR_REVISION
    history = release.GENERATED / "forward-recovery" / "actions-42-1-by-actions-43-1"
    assert (history / "PENDING_RELEASE.json").read_bytes() == pending_before
    evidence = json.loads((history / "evidence.json").read_text())
    assert evidence["successor_release_id"] == "43-1"
    assert evidence["successor_revision"] == SUCCESSOR_REVISION
    assert evidence["failed_release_id"] == "42-1"
    assert evidence["failed_result_sha256"] == approval["failed_result_sha256"]
    assert evidence["backups"]["database"]["name"].startswith("sealed-2026")
    assert evidence["schema_versions"] == ["v38_notification_channels"]


def test_forward_recovery_failure_before_new_writes_never_restarts_failed_candidate(
    request_file, monkeypatch
):
    prepared = prepare_forward_recovery(request_file, monkeypatch, SUCCESSOR_REVISION)
    release.approve_forward_recovery("42-1", SUCCESSOR_REVISION)
    successor = ForwardSimulatedRelease(
        prepared["successor_path"],
        json.loads(prepared["successor_path"].read_text()),
        (
            "backup-with-writers-stopped",
            "command:systemctl start memograd-backup.service",
        ),
    )
    monkeypatch.setattr(
        successor,
        "recover_previous",
        lambda: pytest.fail("must never restart the failed candidate automatically"),
    )
    with pytest.raises(RuntimeError):
        successor.deploy()
    assert not successor.new_writers_started
    assert successor.failed_edge_closed
    assert (release.GENERATED / "PENDING_RELEASE").exists()
    edge = [
        action for _, action in successor.calls if action.startswith("scale:nginx:")
    ]
    assert edge[-1] == "scale:nginx:0"


def test_forward_recovery_rejects_unapproved_and_mismatched_approval(
    request_file, monkeypatch
):
    prepared = prepare_forward_recovery(request_file, monkeypatch, SUCCESSOR_REVISION)
    unapproved = release.Release(
        prepared["successor_path"],
        json.loads(prepared["successor_path"].read_text()),
    )
    with pytest.raises(ValueError, match="an earlier release needs review"):
        unapproved.preflight()

    release.approve_forward_recovery("42-1", "f" * 40)
    mismatched = release.Release(
        prepared["successor_path"],
        json.loads(prepared["successor_path"].read_text()),
    )
    with pytest.raises(ValueError, match="approval does not match"):
        mismatched.preflight()
    assert (release.GENERATED / "PENDING_RELEASE").exists()
    assert (release.GENERATED / "FORWARD_RECOVERY_APPROVAL").exists()


@pytest.mark.parametrize(
    "change",
    [
        lambda result: result.update(new_writers_started=False),
        lambda result: result.update(recovered=True),
        lambda result: result.update(failed_stage="apply-candidate-deployments"),
    ],
)
def test_forward_recovery_rejects_ineligible_failed_release(
    request_file, monkeypatch, change
):
    prepared = prepare_forward_recovery(request_file, monkeypatch, SUCCESSOR_REVISION)
    result = json.loads(prepared["result_path"].read_text())
    change(result)
    release.private_json(prepared["result_path"], result)
    with pytest.raises(ValueError, match="not eligible"):
        release.approve_forward_recovery("42-1", SUCCESSOR_REVISION)


def test_forward_recovery_rejects_missing_or_umsatched_backup(
    request_file, monkeypatch
):
    prepared = prepare_forward_recovery(request_file, monkeypatch, SUCCESSOR_REVISION)
    host_backup = prepared["backup_root"] / "sealed-host-20261229T094847Z-qlstsci1"
    host_backup.rename(prepared["backup_root"] / "sealed-host-other")
    with pytest.raises(ValueError, match="no complete release backup"):
        release.approve_forward_recovery("42-1", SUCCESSOR_REVISION)
    assert not (release.GENERATED / "FORWARD_RECOVERY_APPROVAL").exists()


def test_forward_recovery_failed_replace_leaves_pending_approval_and_evidence(
    request_file, monkeypatch
):
    prepared = prepare_forward_recovery(request_file, monkeypatch, SUCCESSOR_REVISION)
    release.approve_forward_recovery("42-1", SUCCESSOR_REVISION)
    successor = release.Release(
        prepared["successor_path"],
        json.loads(prepared["successor_path"].read_text()),
    )
    successor.preflight()
    pending = release.GENERATED / "PENDING_RELEASE"
    pending_before = pending.read_bytes()
    original_replace = release.os.replace

    def fail_pending(temporary, target):
        if Path(target).name == "PENDING_RELEASE":
            raise OSError("private replace failure")
        return original_replace(temporary, target)

    monkeypatch.setattr(release.os, "replace", fail_pending)
    with pytest.raises(OSError):
        successor.activate_pending()
    assert pending.read_bytes() == pending_before
    assert (release.GENERATED / "FORWARD_RECOVERY_APPROVAL").exists()
    history = release.GENERATED / "forward-recovery" / "actions-42-1-by-actions-43-1"
    assert (history / "PENDING_RELEASE.json").read_bytes() == pending_before
    assert (history / "evidence.json").is_file()


def test_forward_recovery_interruption_after_handoff_keeps_protected_state(
    request_file, monkeypatch
):
    prepared = prepare_forward_recovery(request_file, monkeypatch, SUCCESSOR_REVISION)
    release.approve_forward_recovery("42-1", SUCCESSOR_REVISION)
    successor = release.Release(
        prepared["successor_path"],
        json.loads(prepared["successor_path"].read_text()),
    )
    successor.preflight()
    successor.interrupted = True
    with pytest.raises(release.ReleaseInterrupted):
        successor.activate_pending()
    pending = json.loads((release.GENERATED / "PENDING_RELEASE").read_text())
    assert pending["directory"] == str(prepared["successor_path"].parent)
    assert successor.pending_owned
    assert not (release.GENERATED / "FORWARD_RECOVERY_APPROVAL").exists()
    assert (
        release.GENERATED
        / "forward-recovery"
        / "actions-42-1-by-actions-43-1"
        / "PENDING_RELEASE.json"
    ).is_file()


def test_forward_recovery_approval_obeys_release_lock(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(release, "LOCK", tmp_path / "release.lock")
    monkeypatch.setattr(release.os, "geteuid", lambda: 0)
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "release.py",
            "--approve-forward-recovery",
            "--failed-release",
            "42-1",
            "--successor-revision",
            SUCCESSOR_REVISION,
        ],
    )

    def locked(*args, **kwargs):
        raise BlockingIOError()

    monkeypatch.setattr(release.fcntl, "flock", locked)
    assert release.main() == 1
    assert not (release.GENERATED / "FORWARD_RECOVERY_APPROVAL").exists()
    assert "Forward recovery approval failed" in str(capsys.readouterr())
