#!/usr/bin/env python3
"""Apply authenticated stores and network isolation to the existing K3s host."""

import argparse
import base64
import copy
import fcntl
import json
import os
from pathlib import Path
import secrets
import signal
import subprocess
import sys
import tempfile
import time
from urllib.parse import quote, urlsplit, urlunsplit

from hardening import BACKENDS, hardened_objects, network_policies
from database_security import database_roles

ROOT = Path("/opt/22408-ai/deploy/k3s")
GENERATED = ROOT / ".generated"
BACKEND_ENV = Path("/opt/22408-ai/backend/.env")
ROLES = (*BACKENDS, "admin", "web")


def run(args, payload=None):
    process = subprocess.run(
        args, input=payload, text=True, capture_output=True, timeout=900
    )
    if process.returncode:
        raise RuntimeError(
            "Host hardening operation failed; inspect the private recovery directory"
        )
    return process.stdout


def kubectl(*args, payload=None):
    return run(
        [
            "k3s",
            "kubectl",
            "--kubeconfig",
            "/etc/rancher/k3s/k3s.yaml",
            "--server",
            "https://127.0.0.1:6443",
            "-n",
            "memograd",
            *args,
        ],
        payload,
    )


def apply(items, dry_run=False):
    kubectl(
        "apply",
        *(["--dry-run=server"] if dry_run else []),
        "-f",
        "-",
        payload=json.dumps({"apiVersion": "v1", "kind": "List", "items": items}),
    )


def snapshot_deployment(deployment):
    document = {
        key: copy.deepcopy(deployment[key])
        for key in ("apiVersion", "kind", "metadata", "spec")
    }
    document["metadata"] = {
        key: document["metadata"][key]
        for key in ("name", "namespace", "labels")
        if key in document["metadata"]
    }
    return document


def scale(roles, count):
    kubectl(
        "scale", *["deployment/" + role for role in roles], "--replicas=" + str(count)
    )
    if count:
        for role in roles:
            kubectl("rollout", "status", "deployment/" + role, "--timeout=180s")
    else:
        for role in roles:
            kubectl(
                "wait",
                "--for=delete",
                "pod",
                "-l",
                "app.kubernetes.io/name=" + role,
                "--timeout=180s",
            )


def private_json(path, value):
    with path.open("x") as stream:
        json.dump(value, stream, indent=2)


def atomic_replace(path, content):
    handle = tempfile.NamedTemporaryFile(
        "w",
        dir=path.parent,
        prefix="." + path.name + ".",
        delete=False,
        encoding="utf-8",
    )
    temporary = Path(handle.name)
    try:
        with handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        temporary.chmod(0o600)
        os.replace(temporary, path)
        descriptor = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(descriptor)
        finally:
            os.close(descriptor)
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise


def interrupt_maintenance(signum, _frame):
    raise InterruptedError("Host maintenance interrupted by signal " + str(signum))


def capture_state():
    recovery = GENERATED / (
        "security-" + time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
    )
    recovery.mkdir(mode=0o700)
    deployments = {
        v["metadata"]["name"]: snapshot_deployment(v)
        for v in json.loads(kubectl("get", "deploy", "-o", "json"))["items"]
    }
    source_secrets = json.loads(kubectl("get", "secret", "-o", "json"))["items"]
    for item in source_secrets:
        item["metadata"] = {
            key: item["metadata"][key]
            for key in ("name", "namespace", "labels")
            if key in item["metadata"]
        }
    envs = {
        role: {
            k: base64.b64decode(v).decode()
            for k, v in next(
                s for s in source_secrets if s["metadata"]["name"] == role + "-env"
            )["data"].items()
        }
        for role in deployments
    }
    private_json(recovery / "original-deployments.json", list(deployments.values()))
    private_json(recovery / "original-secrets.json", source_secrets)
    policies = json.loads(kubectl("get", "networkpolicy", "-o", "json"))["items"]
    private_json(
        recovery / "original-network.json", [snapshot_deployment(p) for p in policies]
    )
    return recovery, deployments, source_secrets, envs


def load_security(envs):
    security_path = GENERATED / "security.json"
    url = urlsplit(envs["app"]["DATABASE_URL"])
    if security_path.exists():
        security = json.loads(security_path.read_text())
    else:
        security = {
            "redis_app_password": secrets.token_urlsafe(36),
            "redis_admin_password": secrets.token_urlsafe(36),
        }
        for key, role in (
            ("database_url", "memograd_app"),
            ("schema_probe_url", "memograd_probe"),
        ):
            security[key] = urlunsplit(
                (
                    url.scheme,
                    role
                    + ":"
                    + quote(secrets.token_urlsafe(36), safe="")
                    + "@postgres:5432",
                    url.path,
                    url.query,
                    url.fragment,
                )
            )
        private_json(security_path, security)
    if "migration_database_url" not in security:
        security["migration_database_url"] = envs["app"]["DATABASE_URL"]
        security_path.write_text(json.dumps(security, indent=2))
    return security


def save_environment(configs, recovery):
    current_env = next(
        s["stringData"] for s in configs if s["metadata"]["name"] == "app-env"
    )
    original = BACKEND_ENV.read_text()
    atomic_replace(recovery / "backend.env", original)
    lines = [
        line
        for line in original.splitlines()
        if not line.startswith(("DATABASE_URL=", "REDIS_URL="))
    ]
    lines.extend(key + "=" + current_env[key] for key in ("DATABASE_URL", "REDIS_URL"))
    atomic_replace(BACKEND_ENV, "\n".join(lines) + "\n")


def restore_environment(recovery):
    saved = recovery / "backend.env"
    if not saved.exists():
        return
    if saved.is_symlink() or not saved.is_file():
        raise ValueError("saved backend.env must be a regular file")
    atomic_replace(BACKEND_ENV, saved.read_text())


def activate(envs, security, configs, secured, policies):
    url = urlsplit(envs["app"]["DATABASE_URL"])
    db_owner = envs["postgres"]["POSTGRES_USER"]
    roles_sql = database_roles(
        url.path.lstrip("/"),
        urlsplit(security["database_url"]).password,
        urlsplit(security["schema_probe_url"]).password,
        db_owner,
    )
    kubectl(
        "exec",
        "-i",
        "deployment/postgres",
        "--",
        "sh",
        "-ec",
        'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Xq -v ON_ERROR_STOP=1 -f -',
        payload=roles_sql,
    )
    apply(configs)
    for role in (*ROLES, "nginx"):
        secured[role]["spec"]["replicas"] = 0
    apply(list(secured.values()))
    kubectl("rollout", "status", "deployment/postgres", "--timeout=180s")
    kubectl("rollout", "status", "deployment/redis", "--timeout=180s")
    apply(policies)
    scale(ROLES, 1)
    scale(("nginx",), 1)
    run(["bash", str(ROOT / "ops.sh"), "health", "https://api.xzshub.top"])


def restore_config(deployments, source_secrets, policies, recovery):
    scale(("nginx",), 0)
    scale(ROLES, 0)
    original = json.loads((recovery / "original-network.json").read_text())
    names = {p["metadata"]["name"] for p in original}
    added = [
        p["metadata"]["name"] for p in policies if p["metadata"]["name"] not in names
    ]
    if added:
        kubectl("delete", "networkpolicy", *added, "--ignore-not-found")
    if original:
        apply(original)
    apply(source_secrets)
    apply(list(deployments.values()))
    for role in ("redis", *ROLES, "nginx"):
        kubectl("rollout", "status", "deployment/" + role, "--timeout=180s")
    restore_environment(recovery)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--execute", action="store_true")
    args = parser.parse_args()
    if not args.execute or os.geteuid() != 0:
        parser.error("run as root with --execute in the authorized maintenance window")
    os.umask(0o077)
    previous_handlers = {
        signum: signal.getsignal(signum)
        for signum in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT)
    }
    for signum in previous_handlers:
        signal.signal(signum, interrupt_maintenance)
    try:
        with (GENERATED / "release.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            if (GENERATED / "PENDING_RELEASE").exists():
                raise ValueError("pending release must be resolved first")
            recovery, deployments, source_secrets, envs = capture_state()
            security = load_security(envs)
            secured, configs = hardened_objects(deployments, envs, security)
            policies = network_policies()
            apply([*configs, *secured.values(), *policies], dry_run=True)
            print("Security configuration passed API validation.", flush=True)
            run(["systemctl", "start", "memograd-backup.service"])
            timers = [
                name
                for name in (
                    "memograd-backup.timer",
                    "memograd-backup-offsite.timer",
                    "certbot-renew.timer",
                )
                if subprocess.run(
                    ["systemctl", "is-active", "--quiet", name]
                ).returncode
                == 0
            ]
            stopped = False
            try:
                for name in timers:
                    run(["systemctl", "stop", name])
                stopped = True
                scale(("nginx",), 0)
                scale(ROLES, 0)
                activate(envs, security, configs, secured, policies)
                save_environment(configs, recovery)
                (recovery / "COMPLETE").touch(mode=0o600)
                print(
                    "Security configuration applied; all deployments and HTTPS health passed."
                )
            except BaseException:
                if stopped:
                    restore_config(deployments, source_secrets, policies, recovery)
                raise
            finally:
                for name in timers:
                    run(["systemctl", "start", name])
    finally:
        for signum, handler in previous_handlers.items():
            signal.signal(signum, handler)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError):
        print(
            "Security maintenance failed; use the protected recovery snapshot.",
            file=sys.stderr,
        )
        raise SystemExit(1)
