"""Shared security configuration for rendered and already migrated deployments."""

import copy
import hashlib
import json
from urllib.parse import quote, unquote, urlsplit, urlunsplit

ROLE_LABEL = "app.kubernetes.io/name"
BACKENDS = ("app", "worker", "scheduler")


def secret(name, values, namespace="memograd"):
    return {
        "apiVersion": "v1",
        "kind": "Secret",
        "metadata": {"name": name, "namespace": namespace},
        "type": "Opaque",
        "stringData": values,
    }


def validate_security(security):
    required = {
        "redis_app_password",
        "redis_admin_password",
        "database_url",
        "schema_probe_url",
    }
    if not isinstance(security, dict) or not required.issubset(security):
        raise ValueError("private security configuration required")
    for key in ("redis_app_password", "redis_admin_password"):
        value = security[key]
        if (
            not isinstance(value, str)
            or len(value) < 32
            or any(ord(c) < 33 for c in value)
        ):
            raise ValueError("strong Redis credentials required")
    if security["redis_app_password"] == security["redis_admin_password"]:
        raise ValueError(
            "separate Redis application and maintenance credentials required"
        )
    for key, user in (
        ("database_url", "memograd_app"),
        ("schema_probe_url", "memograd_probe"),
    ):
        url = urlsplit(security[key])
        if (
            url.hostname != "postgres"
            or unquote(url.username or "") != user
            or not url.password
        ):
            raise ValueError("dedicated database roles required")


def network_policies(namespace="memograd"):
    def policy(name, selector, ingress):
        return {
            "apiVersion": "networking.k8s.io/v1",
            "kind": "NetworkPolicy",
            "metadata": {"name": name, "namespace": namespace},
            "spec": {
                "podSelector": selector,
                "policyTypes": ["Ingress"],
                "ingress": ingress,
            },
        }

    def peers(roles):
        return [{"podSelector": {"matchLabels": {ROLE_LABEL: role}}} for role in roles]

    result = [policy("default-deny-ingress", {}, [])]
    for name, port, sources in (
        ("postgres", 5432, (*BACKENDS, "schema-probe", "schema-migration")),
        ("redis", 6379, BACKENDS),
        ("app", 8000, ("web", "admin", "worker", "scheduler")),
        ("web", 3000, ()),
        ("admin", 3000, ()),
    ):
        ingress = (
            [{"from": peers(sources), "ports": [{"protocol": "TCP", "port": port}]}]
            if sources
            else []
        )
        result.append(
            policy("allow-" + name, {"matchLabels": {ROLE_LABEL: name}}, ingress)
        )
    return result


def hardened_objects(deployments, envs, security, namespace="memograd"):
    validate_security(security)
    deployments, envs = copy.deepcopy(deployments), copy.deepcopy(envs)
    migration_env = copy.deepcopy(envs["app"])
    migration_env["DATABASE_URL"] = security.get(
        "migration_database_url", migration_env["DATABASE_URL"]
    )
    for role in BACKENDS:
        url = urlsplit(envs[role]["REDIS_URL"])
        envs[role]["REDIS_URL"] = urlunsplit(
            (
                url.scheme,
                "app:" + quote(security["redis_app_password"], safe="") + "@redis:6379",
                url.path,
                url.query,
                url.fragment,
            )
        )
        envs[role]["DATABASE_URL"] = security["database_url"]
    migration_env["REDIS_URL"] = envs["app"]["REDIS_URL"]
    envs["redis"]["REDISCLI_AUTH"] = security["redis_admin_password"]
    envs["redis"]["REDIS_USERNAME"] = "maintenance"
    acl = "user default off\n"
    for user, key, permissions in (
        (
            "app",
            "redis_app_password",
            "+@all -acl -config -debug -shutdown -replicaof -slaveof -module -migrate -flushall -flushdb -save -bgsave -sync -psync",
        ),
        ("maintenance", "redis_admin_password", "+@all"),
    ):
        digest = hashlib.sha256(security[key].encode()).hexdigest()
        acl += f"user {user} on #{digest} ~* &* {permissions}\n"
    config_objects = [
        secret(role + "-env", env, namespace) for role, env in envs.items()
    ]
    config_objects.extend(
        [
            secret(
                "schema-probe-env",
                {"DATABASE_URL": security["schema_probe_url"]},
                namespace,
            ),
            secret("schema-migration-env", migration_env, namespace),
            secret("redis-acl", {"users.acl": acl}, namespace),
        ]
    )
    for role, deployment in deployments.items():
        secure_deployment(role, deployment, envs[role], acl)
    return deployments, config_objects


def configure_redis(pod, container):
    args = container.setdefault("args", [])
    if "--aclfile" not in args:
        args.extend(["--aclfile", "/etc/redis-auth/users.acl"])
    if not any(v["name"] == "redis-auth" for v in pod.get("volumes", [])):
        pod.setdefault("volumes", []).append(
            {
                "name": "redis-auth",
                "secret": {"secretName": "redis-acl", "defaultMode": 0o444},
            }
        )
        container.setdefault("volumeMounts", []).append(
            {
                "name": "redis-auth",
                "mountPath": "/etc/redis-auth",
                "readOnly": True,
            }
        )
    container["readinessProbe"]["exec"]["command"] = [
        "sh",
        "-ec",
        'redis-cli --user "$REDIS_USERNAME" ping | grep -qx PONG',
    ]


def secure_deployment(role, deployment, env, acl):
    template = deployment["spec"]["template"]
    pod = template["spec"]
    container = pod["containers"][0]
    pod["automountServiceAccountToken"] = False
    pod.setdefault("securityContext", {})["seccompProfile"] = {"type": "RuntimeDefault"}
    context = container.setdefault("securityContext", {})
    context["allowPrivilegeEscalation"] = False
    if role in (*BACKENDS, "web", "admin"):
        context.update(
            runAsNonRoot=True,
            runAsUser=999 if role in BACKENDS else 1001,
            capabilities={"drop": ["ALL"]},
        )
    for init in pod.get("initContainers", []):
        init["securityContext"] = {
            "allowPrivilegeEscalation": False,
            "capabilities": {"drop": ["NET_RAW"]},
        }
        if role in (*BACKENDS, "web", "admin"):
            init["securityContext"] = copy.deepcopy(context)
    if role == "redis":
        configure_redis(pod, container)
    template.setdefault("metadata", {}).setdefault("annotations", {})[
        "memograd.io/security-sha256"
    ] = hashlib.sha256(
        (json.dumps(env, sort_keys=True) + (acl if role == "redis" else "")).encode()
    ).hexdigest()
