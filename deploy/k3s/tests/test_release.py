"""Failure-injected K3s release contract tests; no cluster or real credentials."""

import copy
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import release  # noqa: E402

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
        return subprocess.CompletedProcess(args, 0, "", "")


def simulated(path, failure=None):
    return SimulatedRelease(path, json.loads(path.read_text()), failure)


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
        "restore-public-edge",
        "command:systemctl is-active --quiet memograd-backup.timer",
    )
    current = json.loads((release.GENERATED / "CURRENT_IMAGE_RELEASE").read_text())
    assert current["revision"] == REVISION
    assert not (release.GENERATED / "CURRENT_RELEASE").exists()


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
    ready = candidate.calls.index((candidate.stage, "ready:" + ",".join(release.ROLES)))
    edge = candidate.calls.index((candidate.stage, "scale:nginx:1"))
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
    assert candidate.calls[-4][1] == "scale:nginx:0"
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


def test_preflight_does_not_request_secret_or_modify_k3s(request_file, monkeypatch):
    candidate = release.Release(request_file, json.loads(request_file.read_text()))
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
        lambda p: type("Usage", (), {"free": 100 * 1024**3})(),
    )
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
            return subprocess.CompletedProcess(
                args, 0, "ActiveState=" + next(states) + "\nJob=0\n", ""
            )
        return subprocess.CompletedProcess(args, 0, "", "")

    monkeypatch.setattr(candidate, "run", command)
    monkeypatch.setattr(release.time, "sleep", sleeps.append)
    candidate.pause_timers()
    assert sleeps == [2, 2]
    assert candidate.paused_timers == list(release.TIMERS)
    assert len([c for c in calls if c[1] == "show"]) == 5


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


def test_failed_timer_restore_cannot_commit_success(request_file):
    candidate = simulated(
        request_file,
        ("restore-public-edge", "command:systemctl start memograd-backup.timer"),
    )
    with pytest.raises(RuntimeError, match="timer"):
        candidate.deploy()
    result = json.loads((request_file.parent / "result.json").read_text())
    assert (
        result["status"] == "failed" and result["stage"] == "restore-maintenance-timers"
    )
    assert (release.GENERATED / "PENDING_RELEASE").exists()
    assert not (release.GENERATED / "CURRENT_IMAGE_RELEASE").exists()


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
