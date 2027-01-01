#!/usr/bin/env python3
"""Render a single-node migration bundle from resolved production Compose JSON.

Uses only the standard library. The output contains credentials; never print or
commit it. Rendering does not contact Kubernetes or change the source deployment.
"""

import argparse
import copy
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

from hardening import hardened_objects, network_policies

SERVICES = ("postgres", "redis", "app", "worker", "scheduler", "admin", "web", "nginx")
VOLUMES = {
    "pgdata_prod": "8Gi",
    "redisdata_prod": "1Gi",
    "staging_data": "2Gi",
    "exports_data": "2Gi",
    "question_assets_data": "4Gi",
    "formulas_data": "2Gi",
    "avatars_data": "1Gi",
    "notification_images_data": "1Gi",
    "backup_data": "4Gi",
}
MEMORY = {
    "postgres": (128, 512),
    "redis": (32, 256),
    "app": (192, 512),
    "worker": (128, 384),
    "scheduler": (128, 384),
    "admin": (64, 256),
    "web": (64, 256),
    "nginx": (16, 64),
}
MARKER = ".memograd-migrated"
STATE_DIR = "migration-state"
COMPLETION_MARKER = "COMPLETE"
IMAGE = re.compile(r"^[a-z0-9][a-z0-9._:/-]*@sha256:[a-f0-9]{64}$")

# Hop addresses allowed to set X-Forwarded-For. The edge Nginx runs with
# hostNetwork on the node and reaches the app through a ClusterIP, so the direct
# peer is either the node address or an in-cluster address.
#
# Only concrete ranges are trusted: the k3s pod/service CIDRs, loopback, and the
# Docker bridge pool (172.16.0.0/12) that also covers a Compose fallback. The
# whole of RFC1918 is deliberately excluded: 10.0.0.0/8 covers corporate VPNs
# and 192.168.0.0/16 covers ordinary LANs, so trusting them would let any host on
# such a network rewrite `request.client.host`. The node's own addresses are
# merged in automatically by ``forwarded_allow_ips`` below, and an explicit
# ``forwarded_allow_ips`` in the security configuration still wins.
K3S_POD_CIDR = "10.42.0.0/16"
K3S_SERVICE_CIDR = "10.43.0.0/16"
DOCKER_BRIDGE_CIDRS = "172.16.0.0/12"
FORWARDED_ALLOW_IPS = ",".join(
    ("127.0.0.1/32", DOCKER_BRIDGE_CIDRS, K3S_POD_CIDR, K3S_SERVICE_CIDR)
)
# Set on the app Deployment when the inventory recorded no node address and the
# security configuration did not pin ``forwarded_allow_ips`` itself.
NODE_ADDRESSES_MISSING_ANNOTATION = "memograd.io/node-addresses-missing"
DNS = re.compile(r"^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$")


def object_for(kind, name, namespace, spec=None, api="v1"):
    obj = {"apiVersion": api, "kind": kind, "metadata": {"name": name}}
    if namespace:
        obj["metadata"]["namespace"] = namespace
    if spec is not None:
        obj["spec"] = spec
    return obj


def resource_list(items):
    return {"apiVersion": "v1", "kind": "List", "items": items}


def _node_trust_entries(values):
    """Normalize inventory host addresses to single-host CIDR entries."""
    entries = []
    for value in values or ():
        try:
            address = ipaddress.ip_address(str(value).strip())
        except ValueError as exc:
            raise ValueError(f"invalid node address: {value!r}") from exc
        entries.append(f"{address.compressed}/{address.max_prefixlen}")
    return entries


def _node_addresses_missing(inventory, security=None):
    """True when the trust list cannot include the node address.

    An explicit ``forwarded_allow_ips`` in the security configuration is the
    operator saying they reviewed the hops, so a missing inventory list is fine.
    """
    if (security or {}).get("forwarded_allow_ips"):
        return False
    return not _node_trust_entries(inventory.get("node_addresses"))


def forwarded_allow_ips(inventory, security=None):
    """Return the ``--forwarded-allow-ips`` value for this bundle.

    An explicit ``forwarded_allow_ips`` in the security configuration wins. Otherwise
    the defaults are extended with every address recorded for the node by
    ``migrate_data.py inventory``: the edge Nginx runs with hostNetwork and
    reaches the app through a ClusterIP, so the app's peer is the node address,
    and a public node address is outside every default range. Dropping it would
    silently discard the X-Forwarded-For chain, collapsing every client onto one
    address and therefore onto one IP-keyed rate-limit bucket.
    """
    configured = (security or {}).get("forwarded_allow_ips")
    if configured:
        return configured
    entries = FORWARDED_ALLOW_IPS.split(",")
    node_entries = _node_trust_entries(inventory.get("node_addresses"))
    if not node_entries:
        # Never degrade quietly: the rendered bundle then trusts only the default
        # ranges, which is the collapsed-rate-limit failure described above when
        # the node address is public. Rendering still succeeds so an operator can
        # inspect the output, but the warning and the app Deployment annotation
        # (NODE_ADDRESSES_MISSING_ANNOTATION) both record that it happened.
        print(
            "WARNING: inventory has no node_addresses; --forwarded-allow-ips "
            f"falls back to the defaults ({FORWARDED_ALLOW_IPS}). If the node "
            "address is outside those ranges (e.g. a public address), the "
            "X-Forwarded-For chain is dropped and every client collapses onto "
            "one IP-keyed rate-limit bucket. Re-run `migrate_data.py inventory` "
            "on the node, or set forwarded_allow_ips in the security "
            "configuration, before deploying this bundle.",
            file=sys.stderr,
        )
    for entry in node_entries:
        if entry not in entries:
            entries.append(entry)
    return ",".join(entries)


def private_json(path, value):
    """Exclusive creation prevents following a symlink or overwriting a release."""
    with open(
        path, "x", encoding="utf-8", opener=lambda p, f: os.open(p, f, 0o600)
    ) as out:
        json.dump(value, out, ensure_ascii=False, indent=2)
        out.write("\n")


def image_ref(value):
    if not IMAGE.fullmatch(value):
        raise ValueError("all images must be registry references pinned with @sha256")
    return value


def environment(service):
    env = service.get("environment", {})
    if not isinstance(env, dict) or any(v is None for v in env.values()):
        raise ValueError("Compose environment must be resolved and have no null values")
    return {
        k: str(v).lower() if isinstance(v, bool) else str(v) for k, v in env.items()
    }


def volume_name(name):
    return name.replace("_", "-")


def render(
    config,
    inventory,
    backend_image,
    frontend_image,
    node_name,
    data_root,
    namespace="memograd",
    pull_secret=None,
    security=None,
):
    expected = hashlib.sha256(json.dumps(config, sort_keys=True).encode()).hexdigest()
    if inventory.get("compose_sha256") != expected:
        raise ValueError("inventory and resolved Compose configuration do not match")
    if not DNS.fullmatch(namespace) or "." in namespace or len(namespace) > 32:
        raise ValueError("namespace must be a DNS label of at most 32 characters")
    if not DNS.fullmatch(node_name) or len(node_name) > 253:
        raise ValueError("invalid node name")
    root = Path(data_root)
    if not root.is_absolute() or ".." in root.parts or root == Path("/"):
        raise ValueError("data root must be a dedicated absolute path")
    services = config["services"]
    if set(SERVICES) - services.keys():
        raise ValueError("production Compose services are incomplete")
    envs = {name: environment(services[name]) for name in SERVICES}
    # REDIS_PASSWORD only exists so the Compose entrypoint can render its ACL
    # file. K3s supplies the equivalent policy from the `redis-acl` Secret, so
    # carrying the plaintext into a Pod Secret would be dead weight.
    envs["redis"].pop("REDIS_PASSWORD", None)
    for name, role in (
        ("app", "web"),
        ("worker", "worker"),
        ("scheduler", "scheduler"),
    ):
        env = envs[name]
        for key in (
            "APP_SECRET",
            "AI_CONFIG_ENCRYPT_KEY",
            "DATABASE_URL",
            "REDIS_URL",
            "WECHAT_APP_ID",
            "WECHAT_APP_SECRET",
            "ALLOWED_HOSTS",
            "PUBLIC_BASE_URL",
            "USER_WEB_BASE_URL",
            "ADMIN_WEB_BASE_URL",
        ):
            if not env.get(key):
                raise ValueError(f"required configuration missing: {name}.{key}")
        if (
            env.get("APP_ENV") != "production"
            or env.get("DEPLOYMENT_PROFILE") != "cloud_api"
        ):
            raise ValueError("only production cloud_api is supported")
        if urlsplit(env["DATABASE_URL"]).hostname != "postgres":
            raise ValueError(
                "this migration requires the Compose-local postgres service"
            )
        if urlsplit(env["REDIS_URL"]).hostname != "redis":
            raise ValueError("this migration requires the Compose-local redis service")
        if env.get("OCR_USE_GPU", "false").lower() != "false":
            raise ValueError("local GPU OCR must be disabled")
        if env.get("OCR_EXECUTION_BACKEND", "disabled") not in (
            "paddlex_http",
            "disabled",
        ):
            raise ValueError("local OCR is not supported by the single-node bundle")
        env["PROCESS_ROLE"] = role
        env["WORKER_SHUTDOWN_GRACE_SEC"] = "30"
    for key in ("APP_SECRET", "AI_CONFIG_ENCRYPT_KEY", "DATABASE_URL", "REDIS_URL"):
        if len({envs[name][key] for name in ("app", "worker", "scheduler")}) != 1:
            raise ValueError(f"backend roles must share the same {key}")
    envs["app"]["GUNICORN_WORKERS"] = "1"
    envs["worker"]["WORKER_CONCURRENCY"] = "1"
    envs["scheduler"]["EXPORT_MAX_CONCURRENT"] = "1"
    envs["worker"]["OCR_EXECUTION_BACKEND"] = "disabled"
    host = urlsplit(envs["app"]["PUBLIC_BASE_URL"]).hostname
    if not host or not DNS.fullmatch(host):
        raise ValueError("PUBLIC_BASE_URL must have a valid production hostname")
    nginx_env = envs["nginx"]
    if not DNS.fullmatch(nginx_env.get("PRODUCTION_DOMAIN", "")):
        raise ValueError("invalid PRODUCTION_DOMAIN")
    if not re.fullmatch(r"[A-Za-z0-9_.-]+", nginx_env.get("PRODUCTION_CERT_NAME", "")):
        raise ValueError("invalid PRODUCTION_CERT_NAME")
    images = {
        name: image_ref(inventory["images"][name])
        for name in ("postgres", "redis", "nginx")
    }
    images.update(
        {name: image_ref(backend_image) for name in ("app", "worker", "scheduler")}
    )
    images.update({name: image_ref(frontend_image) for name in ("admin", "web")})
    # Reuse the exact existing routing template, including Admin boundaries,
    # forwarded-IP handling, internal health endpoints, and SSE/WebSocket rules.
    template = Path(__file__).resolve().parents[1] / "nginx/nginx.conf.template"
    config_items = []
    for name, env in envs.items():
        secret = object_for("Secret", f"{name}-env", namespace)
        secret.update({"type": "Opaque", "stringData": env})
        config_items.append(secret)
    cm = object_for("ConfigMap", "nginx-template", namespace)
    cm["data"] = {"default.conf.template": template.read_text(encoding="utf-8")}
    config_items.append(cm)
    storage = []
    for name, size in VOLUMES.items():
        claim = volume_name(name)
        pv_name = f"{namespace}-{claim}"
        storage.append(
            object_for(
                "PersistentVolume",
                pv_name,
                None,
                {
                    "capacity": {"storage": size},
                    "accessModes": ["ReadWriteOnce"],
                    "persistentVolumeReclaimPolicy": "Retain",
                    "storageClassName": "",
                    "claimRef": {"namespace": namespace, "name": claim},
                    "local": {"path": str(root / name)},
                    "nodeAffinity": {
                        "required": {
                            "nodeSelectorTerms": [
                                {
                                    "matchExpressions": [
                                        {
                                            "key": "kubernetes.io/hostname",
                                            "operator": "In",
                                            "values": [node_name],
                                        }
                                    ]
                                }
                            ]
                        }
                    },
                },
            )
        )
        storage.append(
            object_for(
                "PersistentVolumeClaim",
                claim,
                namespace,
                {
                    "accessModes": ["ReadWriteOnce"],
                    "storageClassName": "",
                    "volumeName": pv_name,
                    "resources": {"requests": {"storage": size}},
                },
            )
        )
    stages = {"data": [], "apps": [], "edge": []}
    for name in SERVICES:
        mounts, volumes = [], []
        for item in services[name].get("volumes", []):
            if name == "nginx":
                continue
            if item["type"] != "volume":
                raise ValueError(f"unsupported backend/data bind mount on {name}")
            source = item["source"]
            if source not in VOLUMES:
                raise ValueError(f"unmapped persistent volume: {source}")
            claim = volume_name(source)
            volumes.append(
                {"name": claim, "persistentVolumeClaim": {"claimName": claim}}
            )
            mounts.append({"name": claim, "mountPath": item["target"]})
        requests, limit = MEMORY[name]
        container = {
            "name": name,
            "image": images[name],
            "imagePullPolicy": "IfNotPresent",
            "envFrom": [{"secretRef": {"name": f"{name}-env"}}],
            "resources": {
                "requests": {"cpu": "20m", "memory": f"{requests}Mi"},
                "limits": {"memory": f"{limit}Mi"},
            },
            "securityContext": {
                "allowPrivilegeEscalation": False,
                "capabilities": {"drop": ["NET_RAW"]},
            },
        }
        pod = {
            "automountServiceAccountToken": False,
            "nodeSelector": {"kubernetes.io/hostname": node_name},
            "terminationGracePeriodSeconds": 120,
            "securityContext": {"seccompProfile": {"type": "RuntimeDefault"}},
            "containers": [container],
        }
        if pull_secret:
            pod["imagePullSecrets"] = [{"name": pull_secret}]
        if name == "app":
            forwarded_ips = forwarded_allow_ips(inventory, security)
            container["command"] = [
                "gunicorn",
                "app.main:app",
                "-k",
                "uvicorn_worker.UvicornWorker",
                "-w",
                "1",
                "--bind",
                "0.0.0.0:8000",
                f"--forwarded-allow-ips={forwarded_ips}",
                "--access-logfile",
                "-",
                "--error-logfile",
                "-",
                "--graceful-timeout",
                "90",
            ]
            for probe, path in (
                ("startupProbe", "/health/live"),
                ("livenessProbe", "/health/live"),
                ("readinessProbe", "/health/ready"),
            ):
                container[probe] = {
                    "httpGet": {
                        "path": path,
                        "port": 8000,
                        "httpHeaders": [{"name": "Host", "value": host}],
                    },
                    "periodSeconds": 10,
                    "timeoutSeconds": 5,
                    "failureThreshold": 30 if probe == "startupProbe" else 6,
                }
        elif name in ("worker", "scheduler"):
            container["command"] = ["python", "-m", f"app.{name}_main"]
            container.setdefault("env", []).append(
                {
                    "name": "ROLE_HEALTH_FILE",
                    "value": f"/tmp/memograd-{name}-health.json",
                }
            )
            for probe in ("startupProbe", "livenessProbe", "readinessProbe"):
                container[probe] = {
                    "exec": {
                        "command": [
                            "python",
                            "-m",
                            "app.core.role_health",
                            "--check",
                            name,
                        ]
                    },
                    "periodSeconds": 10 if probe == "startupProbe" else 15,
                    "timeoutSeconds": 5,
                    "failureThreshold": 30 if probe == "startupProbe" else 3,
                }
        elif name == "postgres":
            container["args"] = [
                "-c",
                "shared_buffers=128MB",
                "-c",
                "work_mem=4MB",
                "-c",
                "max_connections=100",
            ]
            container["readinessProbe"] = {
                "exec": {
                    "command": [
                        "sh",
                        "-ec",
                        'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
                    ]
                },
                "periodSeconds": 10,
                "timeoutSeconds": 5,
            }
        elif name == "redis":
            # The Compose profile renders its ACL file through a shell entrypoint
            # with REDIS_PASSWORD; K3s supplies the same policy from the mounted
            # `redis-acl` Secret, so the server flags are pinned here instead of
            # copied from Compose. configure_redis() appends --aclfile.
            container["args"] = [
                "--appendonly",
                "yes",
                "--appendfsync",
                "everysec",
                "--maxmemory",
                "192mb",
                "--maxmemory-policy",
                "noeviction",
            ]
            container["readinessProbe"] = {
                "exec": {"command": ["redis-cli", "ping"]},
                "periodSeconds": 10,
                "timeoutSeconds": 5,
            }
        elif name in ("admin", "web"):
            container["readinessProbe"] = {
                "httpGet": {
                    "path": "/",
                    "port": 3000,
                    "httpHeaders": [
                        {
                            "name": "Host",
                            "value": urlsplit(
                                envs["app"][
                                    "ADMIN_WEB_BASE_URL"
                                    if name == "admin"
                                    else "USER_WEB_BASE_URL"
                                ]
                            ).netloc,
                        }
                    ],
                },
                "periodSeconds": 10,
                "timeoutSeconds": 5,
            }
        elif name == "nginx":
            pod.update({"hostNetwork": True, "dnsPolicy": "ClusterFirstWithHostNet"})
            for item in services[name].get("volumes", []):
                if item.get("target") not in ("/etc/nginx/ssl", "/var/www/certbot"):
                    continue
                bind_name = (
                    "certificates" if item["target"] == "/etc/nginx/ssl" else "acme"
                )
                volumes.append(
                    {
                        "name": bind_name,
                        "hostPath": {"path": item["source"], "type": "Directory"},
                    }
                )
                mounts.append(
                    {"name": bind_name, "mountPath": item["target"], "readOnly": True}
                )
            if not any(v["name"] == "certificates" for v in volumes):
                raise ValueError("production certificate bind mount is missing")
            volumes.extend(
                [
                    {"name": "template", "configMap": {"name": "nginx-template"}},
                    {"name": "generated-config", "emptyDir": {}},
                ]
            )
            mounts.extend(
                [
                    {
                        "name": "template",
                        "mountPath": "/etc/nginx/templates",
                        "readOnly": True,
                    },
                    {"name": "generated-config", "mountPath": "/etc/nginx/conf.d"},
                ]
            )
            container["readinessProbe"] = {
                "tcpSocket": {"port": 443},
                "periodSeconds": 10,
            }
        if mounts:
            container["volumeMounts"] = mounts
            pod["volumes"] = volumes
        if name != "nginx" and mounts:
            volumes.append(
                {
                    "name": "migration-state",
                    "hostPath": {"path": str(root / STATE_DIR), "type": "Directory"},
                }
            )
            check = (
                f'status_directory=$1; shift; test -f "$status_directory/{COMPLETION_MARKER}" '
                f'|| exit 1; for directory do test -f "$directory/{MARKER}" || exit 1; done'
            )
            if name == "postgres":
                check += '; test "$(cat /var/lib/postgresql/data/PG_VERSION)" = 15'
            pod["initContainers"] = [
                {
                    "name": "require-migrated-data",
                    "image": images[name],
                    "command": [
                        "sh",
                        "-ec",
                        check,
                        "require-migrated-data",
                        "/migration-status",
                        *[m["mountPath"] for m in mounts],
                    ],
                    "volumeMounts": [
                        *[dict(m, readOnly=True) for m in mounts],
                        {
                            "name": "migration-state",
                            "mountPath": "/migration-status",
                            "readOnly": True,
                        },
                    ],
                    "resources": {
                        "requests": {"cpu": "10m", "memory": "16Mi"},
                        "limits": {"memory": "64Mi"},
                    },
                }
            ]
        stage = (
            "data"
            if name in ("postgres", "redis")
            else "edge"
            if name == "nginx"
            else "apps"
        )
        labels = {
            "app.kubernetes.io/name": name,
            "app.kubernetes.io/part-of": "memograd",
        }
        annotations = {
            "memograd.io/config-sha256": hashlib.sha256(
                (
                    json.dumps(envs[name], sort_keys=True)
                    + (
                        cm["data"]["default.conf.template"]
                        if name == "nginx"
                        else ""
                    )
                ).encode()
            ).hexdigest(),
        }
        if name == "app" and _node_addresses_missing(inventory, security):
            # Machine-checkable record of the degraded trust list warned about in
            # forwarded_allow_ips; a reviewer can grep the bundle for this key.
            annotations[NODE_ADDRESSES_MISSING_ANNOTATION] = "true"
        stages[stage].append(
            object_for(
                "Deployment",
                name,
                namespace,
                {
                    "replicas": 1 if stage == "data" else 0,
                    "strategy": {"type": "Recreate"},
                    "revisionHistoryLimit": 2,
                    "selector": {"matchLabels": labels},
                    "template": {
                        "metadata": {
                            "labels": labels,
                            "annotations": annotations,
                        },
                        "spec": pod,
                    },
                },
                api="apps/v1",
            )
        )
        port = {
            "postgres": 5432,
            "redis": 6379,
            "app": 8000,
            "admin": 3000,
            "web": 3000,
        }.get(name)
        if port:
            stages[stage].append(
                object_for(
                    "Service",
                    name,
                    namespace,
                    {
                        "type": "ClusterIP",
                        "selector": labels,
                        "ports": [{"name": "tcp", "port": port, "targetPort": port}],
                    },
                )
            )
    ns = object_for("Namespace", namespace, None)
    result = {
        "00-namespace.json": ns,
        "10-storage.json": resource_list(storage),
        "20-config.json": resource_list(config_items),
        "30-data.json": resource_list(stages["data"]),
        "40-apps.json": resource_list(stages["apps"]),
        "50-edge.json": resource_list(stages["edge"]),
    }
    deployments = {
        obj["metadata"]["name"]: obj
        for stage in stages.values()
        for obj in stage
        if obj["kind"] == "Deployment"
    }
    secured, secrets = hardened_objects(deployments, envs, security, namespace)
    for stage in stages.values():
        for obj in stage:
            if obj["kind"] == "Deployment":
                obj.update(secured[obj["metadata"]["name"]])
    result["20-config.json"]["items"] = [*secrets, cm]
    result["25-network.json"] = resource_list(network_policies(namespace))
    # Explicit, suspended schema job: render/apply never runs migrations itself.
    # Copy the hardened app template so the privileged migration credential also
    # runs with the same non-root UID, dropped capabilities and seccomp profile.
    app_pod = copy.deepcopy(secured["app"]["spec"]["template"]["spec"])
    app_container = app_pod["containers"][0]
    app_container["command"] = ["alembic", "upgrade", "head"]
    for key in ("startupProbe", "readinessProbe", "livenessProbe"):
        app_container.pop(key, None)
    app_container["envFrom"] = [{"secretRef": {"name": "schema-migration-env"}}]
    app_pod["restartPolicy"] = "Never"
    result["60-migrate.json"] = object_for(
        "Job",
        "schema-migration",
        namespace,
        {
            "suspend": True,
            "backoffLimit": 0,
            "activeDeadlineSeconds": 600,
            "template": {
                "metadata": {"labels": {"app.kubernetes.io/name": "schema-migration"}},
                "spec": app_pod,
            },
        },
        api="batch/v1",
    )
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compose-json", type=Path, required=True)
    parser.add_argument("--inventory", type=Path, required=True)
    parser.add_argument("--backend-image", required=True)
    parser.add_argument("--frontend-image", required=True)
    parser.add_argument("--node-name", required=True)
    parser.add_argument("--data-root", default="/var/lib/memograd-k3s")
    parser.add_argument("--namespace", default="memograd")
    parser.add_argument("--pull-secret")
    parser.add_argument("--security-config", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        bundle = render(
            json.loads(args.compose_json.read_text()),
            json.loads(args.inventory.read_text()),
            args.backend_image,
            args.frontend_image,
            args.node_name,
            args.data_root,
            args.namespace,
            args.pull_secret,
            json.loads(args.security_config.read_text()),
        )
        args.output.mkdir(mode=0o700, parents=True, exist_ok=False)
        for name, value in bundle.items():
            private_json(args.output / name, value)
    except (ValueError, KeyError, OSError):
        # Input errors can contain credentials (for example malformed URLs).
        print(
            "Render failed: validate resolved configuration, pinned images and a new output path.",
            file=sys.stderr,
        )
        return 1
    print(
        f"Rendered {len(bundle)} private manifests. Applications and edge start at zero replicas."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
