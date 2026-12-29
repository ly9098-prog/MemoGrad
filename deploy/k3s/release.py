#!/usr/bin/env python3
"""Publish immutable application images to the existing single-node K3s host.

No database migrations, configuration rotation, Compose, or source-volume
rollback. Run in a transient systemd service so SSH disconnects cannot interrupt
an authorized maintenance release. All diagnostics stay in its private directory.
"""

import argparse
import base64
import copy
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import signal
import socket
import stat
import subprocess
import sys
import tarfile
import tempfile
import time

ROOT = Path("/opt/22408-ai/deploy/k3s")
GENERATED = ROOT / ".generated"
LOCK = GENERATED / "release.lock"
TIMERS = (
    "memograd-backup.timer",
    "memograd-backup-offsite.timer",
    "certbot-renew.timer",
)
SERVICES = (
    "memograd-backup.service",
    "memograd-backup-offsite.service",
    "certbot-renew.service",
)
ROLES = ("app", "worker", "scheduler", "admin", "web")
ALL_ROLES = ("postgres", "redis", *ROLES, "nginx")
IMAGE = re.compile(r"ghcr\.io/[a-z0-9][a-z0-9._/-]*@sha256:[0-9a-f]{64}")
HEX = re.compile(r"[0-9a-f]{64}")
DISK_RESERVE = 4 * 1024**3
REGISTRY_IMAGE_BUDGET = 4 * 1024**3

ROLE_HEALTH_PROBE = """import asyncio, json, os, subprocess, sys, tempfile
from pathlib import Path
from types import SimpleNamespace
from app.core.role_health import (
    ROLE_HEALTH_PROTOCOL, check_role_health, monitor_role_health,
)
if ROLE_HEALTH_PROTOCOL != 1:
    raise RuntimeError('Candidate role health protocol must be 1')
if not (callable(check_role_health) and callable(monitor_role_health)):
    raise RuntimeError('Candidate role health entrypoints are unavailable')
def require(condition, message):
    if not condition:
        raise RuntimeError(message)
async def check_cli(role, expected):
    result = await asyncio.to_thread(
        subprocess.run,
        [sys.executable, '-B', '-m', 'app.core.role_health', '--check', role],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5,
    )
    require(result.returncode == expected, 'Candidate role health CLI rejected its contract')
async def check_role(role, directory):
    marker = Path(directory) / (role + '.json')
    os.environ['ROLE_HEALTH_FILE'] = str(marker)
    async with monitor_role_health(role, SimpleNamespace(healthy=True)):
        async with asyncio.timeout(2):
            while not marker.exists():
                await asyncio.sleep(0.01)
        require(check_role_health(role) is True, 'Candidate heartbeat is not healthy')
        await check_cli(role, 0)
        data = json.loads(marker.read_text())
    require(not marker.exists(), 'Candidate heartbeat was not cleaned up')
    data['updated_at'] -= 120
    marker.write_text(json.dumps(data))
    require(check_role_health(role) is False, 'Candidate heartbeat accepted stale state')
    await check_cli(role, 1)
    marker.unlink()
async def verify_role_health():
    previous = os.environ.get('ROLE_HEALTH_FILE')
    try:
        with tempfile.TemporaryDirectory(prefix='memograd-role-health-') as directory:
            for role in ('worker', 'scheduler'):
                await check_role(role, directory)
    finally:
        if previous is None:
            os.environ.pop('ROLE_HEALTH_FILE', None)
        else:
            os.environ['ROLE_HEALTH_FILE'] = previous
asyncio.run(verify_role_health())
"""

# Probe uses the candidate's migration definitions and existing database, reads
# only version_num, and never starts application startup hooks or task consumers.
SCHEMA_PROBE = (
    ROLE_HEALTH_PROBE
    + """import asyncio, os
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
async def check():
    expected = set(ScriptDirectory.from_config(Config('alembic.ini')).get_heads())
    assert expected
    engine = create_async_engine(os.environ['DATABASE_URL'])
    try:
        async with engine.connect() as connection:
            actual = set((await connection.execute(text('SELECT version_num FROM alembic_version'))).scalars())
        assert actual == expected, 'Schema change requires a separate maintenance migration'
    finally:
        await engine.dispose()
asyncio.run(check())
import json, stat
for path in json.loads(os.environ.get('MEMOGRAD_VERIFY_MOUNTS', '[]')):
    info = os.stat(path)
    assert stat.S_ISDIR(info.st_mode)
    assert info.st_uid == os.geteuid(), 'Persistent directory owner differs from candidate UID'
    assert info.st_mode & 0o300 == 0o300, 'Persistent directory lacks owner write/traverse'
print('SCHEMA_COMPATIBLE')
"""
)


class ReleaseInterrupted(RuntimeError):
    pass


def private_json(path, value, *, exclusive=False):
    descriptor, filename = tempfile.mkstemp(
        prefix="." + path.name + ".", suffix=".tmp", dir=path.parent
    )
    temporary = Path(filename)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as out:
            json.dump(value, out, indent=2)
            out.write("\n")
            out.flush()
            os.fsync(out.fileno())
        if exclusive:
            os.link(temporary, path)
        else:
            os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)
    directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def real_path(path, *, directory=False):
    if not path.is_absolute() or path.resolve() != path:
        raise ValueError("symlink or noncanonical path")
    info = path.lstat()
    expected = stat.S_ISDIR if directory else stat.S_ISREG
    if not expected(info.st_mode) or info.st_mode & 0o077:
        raise ValueError("release inputs must be private real files/directories")
    if info.st_uid != os.geteuid():
        raise ValueError("release inputs must belong to root")


def validate_request(path):
    real_path(path)
    real_path(path.parent, directory=True)
    request = json.loads(path.read_text())
    release_id = request["release_id"]
    if not isinstance(release_id, str) or not re.fullmatch(
        r"[0-9]+-[0-9]+", release_id
    ):
        raise ValueError("invalid release identifier")
    if path != GENERATED / ("actions-" + release_id) / "request.json":
        raise ValueError("request must be in its dedicated Actions directory")
    if not re.fullmatch(r"[0-9a-f]{40}", request["revision"]):
        raise ValueError("source revision must be immutable")
    if set(request["images"]) != {"backend", "frontend"}:
        raise ValueError("two role images required")
    transport = request.get("transport", "offline")
    if transport not in ("offline", "registry"):
        raise ValueError("unknown image transport")
    archive_roles = {"backend", "frontend"} if transport == "offline" else set()
    if (
        not isinstance(request["archives"], dict)
        or set(request["archives"]) != archive_roles
    ):
        raise ValueError("two image archives required")
    for role, image in request["images"].items():
        if not isinstance(image, str) or not IMAGE.fullmatch(image):
            raise ValueError("immutable GHCR image required")
        if transport == "registry":
            continue
        archive = request["archives"][role]
        if archive["file"] != role + ".oci.tar" or not HEX.fullmatch(archive["sha256"]):
            raise ValueError("invalid archive metadata")
        source = path.parent / archive["file"]
        real_path(source)
        with source.open("rb") as handle:
            if hashlib.file_digest(handle, "sha256").hexdigest() != archive["sha256"]:
                raise ValueError("archive checksum mismatch")
        with tarfile.open(source, "r:") as content:
            names = set()
            for entry in content:
                name = PurePosixPath(entry.name)
                if (
                    name.is_absolute()
                    or ".." in name.parts
                    or not (entry.isfile() or entry.isdir())
                ):
                    raise ValueError("unsafe OCI archive")
                names.add(name.as_posix())
            if not {"index.json", "oci-layout"}.issubset(names):
                raise ValueError("OCI archive required")
    return request


def deployment_document(source, image=None, revision=None):
    """Preserve live role configuration; replace only images and replicas."""
    name = source["metadata"]["name"]
    document = {
        "apiVersion": "apps/v1",
        "kind": "Deployment",
        "metadata": {
            "name": name,
            "namespace": "memograd",
            "labels": copy.deepcopy(source["metadata"].get("labels", {})),
            "annotations": {
                key: value
                for key, value in source["metadata"].get("annotations", {}).items()
                if key != "kubectl.kubernetes.io/last-applied-configuration"
            },
        },
        "spec": copy.deepcopy(source["spec"]),
    }
    if image:
        if name not in ROLES:
            raise ValueError("only application roles may change images")
        pod = document["spec"]["template"]["spec"]
        if len(pod["containers"]) != 1 or pod["containers"][0]["name"] != name:
            raise ValueError("unexpected application container layout")
        pod["containers"][0]["image"] = image
        pod["containers"][0]["imagePullPolicy"] = "IfNotPresent"
        for init in pod.get("initContainers", []):
            if init["name"] != "require-migrated-data":
                raise ValueError("unknown init container requires review")
            init["image"] = image
            init["imagePullPolicy"] = "IfNotPresent"
            init["securityContext"] = copy.deepcopy(
                pod["containers"][0].get("securityContext", {})
            )
        document["spec"]["template"]["metadata"].setdefault("annotations", {})[
            "memograd.io/source-revision"
        ] = revision
    return document


def rollout_timeout_seconds(document):
    container = document["spec"]["template"]["spec"]["containers"][0]
    budget = 120
    for name in ("startupProbe", "readinessProbe"):
        probe = container.get(name)
        if probe:
            attempts = max(
                probe.get("failureThreshold", 3), probe.get("successThreshold", 1)
            )
            period = max(probe.get("periodSeconds", 10), probe.get("timeoutSeconds", 1))
            budget += probe.get("initialDelaySeconds", 0) + attempts * period
    return max(180, budget)


class Release:
    def __init__(self, path, request):
        self.path = path
        self.directory = path.parent
        self.request = request
        self.stage = "preflight"
        self.failed_stage = None
        self.interrupted = False
        self.cleaning_up = False
        self.failed_edge_closed = False
        self.backup_pending = False
        self.started_at = time.monotonic()
        self.stage_started_at = self.started_at
        self.timed_stage = self.stage
        self.stage_durations = {}
        self.new_writers_started = False
        self.quiesced = False
        self.recovered = False
        self.previous = {}
        self.paused_timers = []
        self.write_diagnostics = True
        self.probe_name = "release-probe-" + request["release_id"]

    def result(self, status):
        if status == "failed" and self.failed_stage is None:
            self.failed_stage = self.stage
        now = time.monotonic()
        if self.stage != self.timed_stage:
            self.stage_durations[self.timed_stage] = (
                self.stage_durations.get(self.timed_stage, 0)
                + now
                - self.stage_started_at
            )
            self.timed_stage = self.stage
            self.stage_started_at = now
        durations = {
            stage: int(seconds) for stage, seconds in self.stage_durations.items()
        }
        durations[self.stage] = int(
            self.stage_durations.get(self.stage, 0) + now - self.stage_started_at
        )
        # This is the only file Actions prints. No raw command output or inputs.
        private_json(
            self.directory / "result.json",
            {
                "status": status,
                "stage": self.stage,
                "release_id": self.request["release_id"],
                "new_writers_started": self.new_writers_started,
                "recovered": self.recovered,
                "elapsed_seconds": int(now - self.started_at),
                "stage_durations": durations,
                **({"failed_stage": self.failed_stage} if self.failed_stage else {}),
            },
        )

    def progress(self, stage):
        self.check_interrupted()
        self.stage = stage
        self.result("running")

    def interrupt(self, signum, frame):
        self.interrupted = True
        if self.failed_stage is None:
            self.failed_stage = self.stage
        if not self.cleaning_up:
            raise ReleaseInterrupted("release interrupted")

    def check_interrupted(self):
        if self.interrupted and not self.cleaning_up:
            raise ReleaseInterrupted("release interrupted")

    def stop_backup(self):
        self.run(["systemctl", "stop", "memograd-backup.service"], timeout=60)
        properties = self.run(
            [
                "systemctl",
                "show",
                "--property=ActiveState",
                "--property=Job",
                "memograd-backup.service",
            ],
            timeout=30,
        ).stdout
        state = dict(
            line.split("=", 1) for line in properties.splitlines() if "=" in line
        )
        if state.get("ActiveState") not in {"inactive", "failed"} or state.get(
            "Job", ""
        ) not in {"", "0"}:
            raise RuntimeError("backup service has not stopped")
        self.backup_pending = False

    def start_maintenance_budget(self):
        address = os.environ.get("NOTIFY_SOCKET")
        if address:
            if address.startswith("@"):
                address = "\0" + address[1:]
            with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as notification:
                notification.settimeout(5)
                notification.connect(address)
                notification.sendall(b"READY=1")

    def run(self, args, *, payload=None, check=True, timeout=360):
        self.check_interrupted()
        process = subprocess.run(
            args, input=payload, text=True, capture_output=True, timeout=timeout
        )
        self.check_interrupted()
        if self.write_diagnostics:
            with (self.directory / "operations.log").open("a") as out:
                os.fchmod(out.fileno(), 0o600)
                out.write(process.stderr)
        if check and process.returncode:
            raise RuntimeError("operation failed; inspect private release diagnostics")
        return process

    def kubectl(self, *args, payload=None, timeout=360, request_timeout=30):
        return self.run(
            [
                "k3s",
                "kubectl",
                "--kubeconfig",
                "/etc/rancher/k3s/k3s.yaml",
                "--server",
                "https://127.0.0.1:6443",
                "--namespace",
                "memograd",
                f"--request-timeout={request_timeout}s",
                *args,
            ],
            payload=payload,
            timeout=timeout,
        ).stdout

    def apply(self, documents, *, dry_run=False):
        args = ["apply"]
        if dry_run:
            args.append("--dry-run=server")
        self.kubectl(
            *args,
            "-f",
            "-",
            payload=json.dumps(
                {
                    "apiVersion": "v1",
                    "kind": "List",
                    "items": documents,
                }
            ),
        )

    def health(self):
        self.run(["bash", str(ROOT / "ops.sh"), "health", "https://api.xzshub.top"])

    def preflight(self):
        for name in ("ACTIVE", "CURRENT_RELEASE"):
            real_path(GENERATED / name)
        if (GENERATED / "PENDING_RELEASE").exists():
            raise ValueError("an earlier release needs review")
        self.health()
        sources = json.loads(self.kubectl("get", "deployments", "-o", "json"))["items"]
        deployments = {item["metadata"]["name"]: item for item in sources}
        if set(deployments) != set(ALL_ROLES):
            raise ValueError("unexpected namespace topology")
        for name, item in deployments.items():
            if item["spec"]["replicas"] != 1:
                raise ValueError("expected one replica for each role")
            if item["spec"]["strategy"]["type"] != "Recreate":
                raise ValueError("review changed deployment strategy")
            if name in (*ROLES, "nginx"):
                self.previous[name] = deployment_document(item)
        required = sum(
            (self.directory / a["file"]).stat().st_size
            for a in self.request["archives"].values()
        )
        image_budget = (
            len(self.request["images"]) * REGISTRY_IMAGE_BUDGET
            if self.request.get("transport", "offline") == "registry"
            else required * 2
        )
        if shutil.disk_usage(GENERATED).free < image_budget + DISK_RESERVE:
            raise ValueError("insufficient import and backup disk reserve")
        return deployments

    def image_config(self, image):
        prefix = ["k3s", "ctr", "--namespace", "k8s.io"]
        repository, digest = image.split("@")
        target = json.loads(self.run(prefix + ["content", "get", digest]).stdout)
        if "manifests" in target:
            matches = [
                m
                for m in target["manifests"]
                if m.get("platform", {}).get("os") == "linux"
                and m.get("platform", {}).get("architecture") == "amd64"
            ]
            if len(matches) != 1:
                raise ValueError("one linux/amd64 image required")
            target = json.loads(
                self.run(prefix + ["content", "get", matches[0]["digest"]]).stdout
            )
        config_digest = target["config"]["digest"]
        config = json.loads(self.run(prefix + ["content", "get", config_digest]).stdout)
        if config["architecture"] != "amd64" or config["os"] != "linux":
            raise ValueError("unexpected image platform")
        rows = [
            line.split()
            for line in self.run(prefix + ["images", "ls"]).stdout.splitlines()[1:]
        ]
        exact = [row for row in rows if row[0] == image]
        if exact:
            if exact[0][2] != digest:
                raise ValueError("immutable image name conflicts with its target")
        else:
            candidates = [row for row in rows if row[2] == digest]
            if not candidates:
                raise ValueError("imported image target is missing")
            self.run(prefix + ["images", "tag", candidates[0][0], image])
        # CRI observes containerd image events asynchronously. Retry visibility
        # only; conflicting config is never treated as event propagation.
        deadline = time.monotonic() + 60
        while True:
            inspected = self.run(["k3s", "crictl", "inspecti", image], check=False)
            status = (
                json.loads(inspected.stdout).get("status", {})
                if inspected.returncode == 0
                else {}
            )
            if status.get("id") and status["id"] != config_digest:
                raise ValueError("CRI resolved an unexpected image config")
            if status.get("id") == config_digest and image in status.get(
                "repoDigests", []
            ):
                break
            if time.monotonic() >= deadline:
                raise TimeoutError("CRI immutable reference is not yet visible")
            time.sleep(1)
        return config

    def import_images(self):
        secret = json.loads(self.kubectl("get", "secret", "app-env", "-o", "json"))[
            "data"
        ]
        origins = {
            key: base64.b64decode(secret[key], validate=True).decode().rstrip("/")
            for key in ("USER_WEB_BASE_URL", "ADMIN_WEB_BASE_URL")
        }
        for position, (role, image) in enumerate(self.request["images"].items()):
            if self.request.get("transport", "offline") == "registry":
                remaining = len(self.request["images"]) - position
                if (
                    shutil.disk_usage(GENERATED).free
                    < remaining * REGISTRY_IMAGE_BUDGET + DISK_RESERVE
                ):
                    raise ValueError(
                        "insufficient registry image and backup disk reserve"
                    )
                self.run(
                    ["k3s", "crictl", "pull", "--pull-timeout", "9m", image],
                    timeout=600,
                )
            else:
                self.run(
                    [
                        "k3s",
                        "ctr",
                        "--namespace",
                        "k8s.io",
                        "images",
                        "import",
                        "--all-platforms",
                        "--digests",
                        "--base-name",
                        image.split("@")[0],
                        str(self.directory / self.request["archives"][role]["file"]),
                    ]
                )
            config = self.image_config(image)
            labels = config.get("config", {}).get("Labels", {})
            if (
                labels.get("org.opencontainers.image.revision")
                != self.request["revision"]
            ):
                raise ValueError("image revision does not match the tested source")
            if role == "frontend" and (
                labels.get("io.memograd.user-web-origin")
                != origins["USER_WEB_BASE_URL"]
                or labels.get("io.memograd.admin-web-origin")
                != origins["ADMIN_WEB_BASE_URL"]
            ):
                raise ValueError("frontend build origins differ from production")
            if role == "frontend":
                for key, label in (
                    ("USER_AGREEMENT_VERSION", "io.memograd.user-agreement-version"),
                    ("PRIVACY_POLICY_VERSION", "io.memograd.privacy-policy-version"),
                ):
                    version = labels.get(label)
                    if not isinstance(version, str) or not re.fullmatch(
                        r"\d{4}-\d{2}-\d{2}", version
                    ):
                        raise ValueError("frontend consent version label is missing")
                    if (
                        key in secret
                        and base64.b64decode(secret[key], validate=True).decode()
                        != version
                    ):
                        raise ValueError(
                            "frontend consent versions differ from production"
                        )
        if shutil.disk_usage(GENERATED).free < DISK_RESERVE:
            raise ValueError("insufficient disk reserve after image preparation")

    def wait_no_pods(self, role):
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            items = json.loads(
                self.kubectl(
                    "get",
                    "pods",
                    "-l",
                    f"app.kubernetes.io/name={role},app.kubernetes.io/part-of=memograd",
                    "-o",
                    "json",
                )
            )["items"]
            if not items:
                return
            time.sleep(2)
        raise TimeoutError("old role has not fully exited")

    def scale(self, roles, replicas):
        self.kubectl(
            "scale", *["deployment/" + r for r in roles], f"--replicas={replicas}"
        )

    def ready(self, roles):
        for role in roles:
            timeout = rollout_timeout_seconds(self.previous[role])
            self.kubectl(
                "rollout",
                "status",
                "deployment/" + role,
                f"--timeout={timeout}s",
                timeout=timeout + 30,
                request_timeout=timeout + 15,
            )

    def probe_schema(self):
        source = self.previous["app"]["spec"]["template"]["spec"]
        mounts = copy.deepcopy(source["containers"][0].get("volumeMounts", []))
        for mount in mounts:
            mount["readOnly"] = True
        mounted_names = {mount["name"] for mount in mounts}
        pod = {
            "apiVersion": "v1",
            "kind": "Pod",
            "metadata": {
                "name": self.probe_name,
                "namespace": "memograd",
                "labels": {"app.kubernetes.io/name": "schema-probe"},
            },
            "spec": {
                "restartPolicy": "Never",
                "activeDeadlineSeconds": 120,
                "automountServiceAccountToken": False,
                "nodeSelector": copy.deepcopy(source["nodeSelector"]),
                "securityContext": copy.deepcopy(source.get("securityContext", {})),
                "volumes": [
                    copy.deepcopy(volume)
                    for volume in source.get("volumes", [])
                    if volume["name"] in mounted_names
                ],
                "containers": [
                    {
                        "name": "schema-check",
                        "image": self.request["images"]["backend"],
                        "imagePullPolicy": "Never",
                        "command": ["python", "-c", SCHEMA_PROBE],
                        "envFrom": [{"secretRef": {"name": "schema-probe-env"}}],
                        "env": [
                            {
                                "name": "MEMOGRAD_VERIFY_MOUNTS",
                                "value": json.dumps(
                                    [mount["mountPath"] for mount in mounts]
                                ),
                            }
                        ],
                        "volumeMounts": mounts,
                        "resources": {
                            "requests": {"cpu": "10m", "memory": "64Mi"},
                            "limits": {"memory": "256Mi"},
                        },
                        "securityContext": {
                            "allowPrivilegeEscalation": False,
                            "capabilities": {"drop": ["ALL"]},
                            "runAsNonRoot": True,
                            "runAsUser": source["containers"][0]
                            .get("securityContext", {})
                            .get("runAsUser", 999),
                        },
                    }
                ],
            },
        }
        self.kubectl("create", "-f", "-", payload=json.dumps(pod))
        deadline = time.monotonic() + 150
        while time.monotonic() < deadline:
            phase = json.loads(
                self.kubectl("get", "pod", self.probe_name, "-o", "json")
            )["status"]["phase"]
            if phase == "Succeeded":
                self.kubectl(
                    "delete", "pod", self.probe_name, "--wait=true", "--timeout=30s"
                )
                return
            if phase == "Failed":
                self.save_probe_diagnostics()
                raise ValueError("candidate schema check failed before downtime")
            time.sleep(2)
        self.save_probe_diagnostics()
        raise TimeoutError("candidate schema probe did not complete")

    def save_probe_diagnostics(self):
        try:
            status = json.loads(
                self.kubectl("get", "pod", self.probe_name, "-o", "json")
            )
            private_json(self.directory / "probe-diagnostics.json", status)
            logs = self.kubectl("logs", self.probe_name)
            with (self.directory / "probe.log").open("x") as out:
                os.fchmod(out.fileno(), 0o600)
                out.write(logs)
        except Exception:
            pass

    def pause_timers(self):
        states = {}
        for timer in TIMERS:
            properties = self.run(
                [
                    "systemctl",
                    "show",
                    "--property=LoadState",
                    "--property=ActiveState",
                    "--property=Job",
                    timer,
                ]
            ).stdout
            state = dict(
                line.split("=", 1) for line in properties.splitlines() if "=" in line
            )
            if (
                state.get("LoadState") not in {"loaded", "not-found"}
                or state.get("ActiveState") not in {"active", "inactive", "failed"}
                or state.get("Job", "") not in {"", "0"}
                or state.get("LoadState") == "not-found"
                and state.get("ActiveState") != "inactive"
            ):
                raise RuntimeError("cannot confirm maintenance timer state")
            states[timer] = state
        active = [
            timer for timer, state in states.items() if state["ActiveState"] == "active"
        ]
        private_json(
            self.directory / "timer-state.json",
            {"timers": states, "paused_timers": active},
            exclusive=True,
        )
        self.paused_timers = active
        for timer in self.paused_timers:
            self.run(["systemctl", "stop", timer])
        deadline = time.monotonic() + 180
        for service in SERVICES:
            while True:
                properties = self.run(
                    [
                        "systemctl",
                        "show",
                        "--property=ActiveState",
                        "--property=Job",
                        service,
                    ]
                ).stdout
                state = dict(
                    line.split("=", 1)
                    for line in properties.splitlines()
                    if "=" in line
                )
                if state.get("ActiveState") in {"inactive", "failed"} and state.get(
                    "Job", ""
                ) in {"", "0"}:
                    break
                if time.monotonic() > deadline:
                    raise TimeoutError("maintenance service is still running")
                time.sleep(2)

    def close_failed_edge(self):
        if self.new_writers_started and not self.failed_edge_closed:
            try:
                self.scale(("nginx",), 0)
                self.wait_no_pods("nginx")
                self.failed_edge_closed = True
            except Exception:
                pass

    def deploy(self):
        try:
            self.execute()
        except BaseException:
            self.cleaning_up = True
            self.close_failed_edge()
            if self.new_writers_started:
                try:
                    private_json(
                        GENERATED / "PENDING_RELEASE",
                        {"directory": str(self.directory)},
                        exclusive=True,
                    )
                except Exception:
                    pass
            try:
                self.result("failed")
            except Exception:
                pass
            raise

    def execute(self):
        self.progress("preflight")
        self.preflight()
        private_json(
            GENERATED / "PENDING_RELEASE",
            {"directory": str(self.directory)},
            exclusive=True,
        )
        try:
            private_json(
                self.directory / "previous-deployments.json",
                self.previous,
                exclusive=True,
            )
            self.progress("import-and-verify-images")
            self.import_images()
            desired = []
            for role in (*ROLES, "nginx"):
                image = (
                    self.request["images"][
                        "backend" if role in ROLES[:3] else "frontend"
                    ]
                    if role != "nginx"
                    else None
                )
                doc = deployment_document(
                    self.previous[role], image, self.request["revision"]
                )
                doc["spec"]["replicas"] = 0
                desired.append(doc)
            private_json(
                self.directory / "desired-deployments.json", desired, exclusive=True
            )
            self.progress("server-dry-run-and-schema-check")
            self.apply(desired, dry_run=True)
            self.probe_schema()
            self.progress("pause-maintenance-timers")
            self.pause_timers()
            if shutil.disk_usage(GENERATED).free < DISK_RESERVE:
                raise ValueError("insufficient disk reserve before stopping writers")
            self.start_maintenance_budget()
            self.progress("stop-edge-and-writers")
            # Set before the first scale call: a partially successful API call
            # must still enter recovery while no candidate writer has run.
            self.quiesced = True
            self.scale(("nginx",), 0)
            self.wait_no_pods("nginx")
            self.scale(ROLES, 0)
            for role in ROLES:
                self.wait_no_pods(role)
            self.progress("backup-with-writers-stopped")
            self.backup_pending = True
            self.run(["systemctl", "start", "memograd-backup.service"], timeout=900)
            self.backup_pending = False
            self.progress("apply-candidate-deployments")
            self.apply(desired)
            self.progress("start-candidate-writers")
            self.new_writers_started = True
            self.result("running")
            self.scale(ROLES, 1)
            self.ready(ROLES)
            self.progress("restore-public-edge")
            self.scale(("nginx",), 1)
            self.ready(("nginx",))
            self.health()
        except BaseException:
            self.cleaning_up = True
            if self.failed_stage is None:
                self.failed_stage = self.stage
            if self.backup_pending:
                try:
                    self.stop_backup()
                except Exception:
                    pass
            if (
                self.quiesced
                and not self.new_writers_started
                and not self.backup_pending
            ):
                self.recover_previous()
            elif self.new_writers_started:
                # Do not silently run an older image against new business data.
                self.close_failed_edge()
            self.result("failed")
            raise
        finally:
            self.cleaning_up = True
            try:
                self.run(
                    [
                        "k3s",
                        "kubectl",
                        "--namespace",
                        "memograd",
                        "delete",
                        "pod",
                        self.probe_name,
                        "--ignore-not-found=true",
                        "--timeout=30s",
                    ],
                    check=False,
                )
            except Exception:
                pass
            status = (
                "failed"
                if sys.exception() is not None or self.interrupted
                else "running"
            )
            self.stage = "restore-maintenance-timers"
            try:
                self.result(status)
            except Exception:
                pass
            if self.backup_pending:
                raise RuntimeError(
                    "backup state unresolved; writers and timers remain stopped"
                )
            failed_timers = []
            for timer in self.paused_timers:
                try:
                    self.run(["systemctl", "start", timer])
                    self.run(["systemctl", "is-active", "--quiet", timer])
                except Exception:
                    failed_timers.append(timer)
            if failed_timers:
                try:
                    self.result("failed")
                except Exception:
                    pass
                raise RuntimeError("maintenance timer restoration failed")
            if self.interrupted:
                self.result("failed")
                raise ReleaseInterrupted("release interrupted")
            if status == "failed":
                self.result("failed")
                if not self.quiesced or self.recovered:
                    (GENERATED / "PENDING_RELEASE").unlink(missing_ok=True)
        # Commit only after maintenance timers are restored and verified.
        # CURRENT_RELEASE still points at the original full render bundle.
        self.cleaning_up = False
        self.progress("record-release")
        private_json(
            GENERATED / "CURRENT_IMAGE_RELEASE",
            {
                "directory": str(self.directory),
                "revision": self.request["revision"],
                "images": self.request["images"],
            },
        )
        self.stage = "complete"
        self.result("succeeded")
        (GENERATED / "PENDING_RELEASE").unlink()

    def recover_previous(self):
        try:
            stopped = copy.deepcopy(list(self.previous.values()))
            for document in stopped:
                document["spec"]["replicas"] = 0
            self.scale(("nginx",), 0)
            self.wait_no_pods("nginx")
            self.apply(stopped)
            self.scale(ROLES, 1)
            self.ready(ROLES)
            self.scale(("nginx",), 1)
            self.ready(("nginx",))
            self.health()
            self.recovered = True
        except Exception:
            # Keep the pending marker and all artifacts for explicit recovery.
            self.recovered = False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--request", type=Path, required=True)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--execute", action="store_true")
    mode.add_argument("--check-only", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    release = None
    owns_execution = False
    try:
        if os.geteuid() != 0:
            raise ValueError("root is required")
        request = validate_request(args.request)
        release = Release(args.request, request)
        if args.check_only:
            release.write_diagnostics = False
            release.preflight()
            print("K3s release inputs and current topology passed read-only checks.")
            return 0
        with LOCK.open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            if (args.request.parent / "result.json").exists():
                raise ValueError("a release directory can only execute once")
            owns_execution = True
            for sig in (signal.SIGTERM, signal.SIGINT):
                signal.signal(sig, release.interrupt)
            release.deploy()
        print("K3s release completed; public health verified.")
        return 0
    except Exception:
        if release is not None and owns_execution:
            try:
                release.result("failed")
            except Exception:
                pass
        print(
            "K3s release failed; inspect result.json and private server diagnostics.",
            file=sys.stderr,
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
