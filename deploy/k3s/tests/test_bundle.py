"""Migration contracts, using synthetic credentials and small local files only."""

import copy
import json
import os
from pathlib import Path
import re
import socket
import stat
import subprocess
import sys
from types import SimpleNamespace

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[3]
TOOL_DIR = ROOT / "deploy/k3s"
sys.path.insert(0, str(TOOL_DIR))
import render  # noqa: E402
import migrate_data  # noqa: E402

BACKEND = "ghcr.io/test/backend@sha256:" + "a" * 64
FRONTEND = "ghcr.io/test/frontend@sha256:" + "b" * 64
SECURITY = {
    "redis_app_password": "app-fixture-credential-" + "a" * 32,
    "redis_admin_password": "admin-fixture-credential-" + "b" * 32,
    "database_url": "postgresql+asyncpg://memograd_app:fixture@postgres:5432/postgraduate",
    "schema_probe_url": "postgresql+asyncpg://memograd_probe:fixture@postgres:5432/postgraduate",
}


@pytest.fixture
def source():
    config = yaml.safe_load((ROOT / "deploy/docker-compose.prod.yml").read_text())
    config["name"] = "deploy"
    values = {
        "APP_SECRET": "synthetic-app-secret",
        "AI_CONFIG_ENCRYPT_KEY": "synthetic-encryption-key",
        "DATABASE_URL": "postgresql+asyncpg://test:test@postgres:5432/postgraduate",
        "REDIS_URL": "redis://redis:6379/0",
        "PRODUCTION_DOMAIN": "example.test",
        "PRODUCTION_CERT_NAME": "example.test",
        "PUBLIC_BASE_URL": "https://api.example.test",
        "USER_WEB_BASE_URL": "https://example.test",
        "ADMIN_WEB_BASE_URL": "https://admin.example.test",
        "WECHAT_APP_ID": "synthetic-app-id",
        "WECHAT_APP_SECRET": "synthetic-wechat-secret",
        "CORS_ORIGINS": "https://example.test,https://admin.example.test",
        "ALLOWED_HOSTS": "example.test,api.example.test,admin.example.test",
    }

    def resolve(match):
        name, suffix = match.group(1), match.group(2)
        return values.get(name, suffix[2:] if suffix.startswith(":-") else "synthetic")

    for name, service in config["services"].items():
        service["environment"] = {
            key: re.sub(r"\$\{([^}:]+)([^}]*)\}", resolve, str(value))
            for key, value in service.get("environment", {}).items()
        }
        for item in service.get("volumes", []):
            # Match the normalized shape returned by docker compose config.
            if isinstance(item, str):
                parts = item.split(":")
                source_name, target = parts[:2]
                normalized = {
                    "type": "bind" if source_name.startswith(".") else "volume",
                    "source": source_name,
                    "target": target,
                }
                if normalized["type"] == "bind":
                    normalized["source"] = str(
                        (ROOT / "deploy" / source_name).resolve()
                    )
                service["volumes"][service["volumes"].index(item)] = normalized
    config["volumes"] = {key: {"name": f"deploy_{key}"} for key in config["volumes"]}
    inv = {
        "compose_sha256": migrate_data.config_hash(config),
        "images": {
            name: f"docker.io/test/{name}@sha256:" + "c" * 64
            for name in ("postgres", "redis", "nginx")
        },
    }
    return config, inv


def bundle(source):
    return render.render(
        *source,
        BACKEND,
        FRONTEND,
        "memograd-1",
        "/var/lib/memograd-k3s",
        security=SECURITY,
    )


def objects(output, kind):
    return {
        obj["metadata"]["name"]: obj
        for group in output.values()
        for obj in group.get("items", [group])
        if obj["kind"] == kind
    }


def test_forwarded_allow_ips_is_narrowed_and_overridable(source):
    def app_forwarded(output):
        app = objects(output, "Deployment")["app"]["spec"]["template"]["spec"]
        command = app["containers"][0]["command"]
        return [item for item in command if item.startswith("--forwarded-allow-ips=")]

    assert app_forwarded(bundle(source)) == [
        f"--forwarded-allow-ips={render.FORWARDED_ALLOW_IPS}"
    ]
    assert "*" not in render.FORWARDED_ALLOW_IPS
    assert "127.0.0.1/32" in render.FORWARDED_ALLOW_IPS
    # Concrete hops only: the Docker bridge pool plus the k3s pod/service CIDRs.
    entries = set(render.FORWARDED_ALLOW_IPS.split(","))
    assert entries == {
        "127.0.0.1/32",
        "172.16.0.0/12",
        "10.42.0.0/16",
        "10.43.0.0/16",
    }

    overridden = render.render(
        *source,
        BACKEND,
        FRONTEND,
        "memograd-1",
        "/var/lib/memograd-k3s",
        security={**SECURITY, "forwarded_allow_ips": "192.0.2.10/32"},
    )
    assert app_forwarded(overridden) == ["--forwarded-allow-ips=192.0.2.10/32"]


def test_node_addresses_from_the_inventory_are_trusted_automatically(source):
    """A public node address must not silently drop the X-Forwarded-For chain.

    The edge Nginx runs with hostNetwork, so the app's peer is the node address.
    If that address is public it matches none of the defaults, the chain is
    discarded, and every client collapses onto one IP-keyed rate-limit bucket.
    ``migrate_data.py inventory`` records the addresses so rendering can merge
    them without a manual step.
    """
    config, inventory = source
    inventory = {
        **inventory,
        "node_addresses": ["203.0.113.7", "10.42.0.9", "2001:db8::1"],
    }

    output = render.render(
        config,
        inventory,
        BACKEND,
        FRONTEND,
        "memograd-1",
        "/var/lib/memograd-k3s",
        security=SECURITY,
    )
    app = objects(output, "Deployment")["app"]["spec"]["template"]["spec"]
    command = app["containers"][0]["command"]
    forwarded = next(
        item for item in command if item.startswith("--forwarded-allow-ips=")
    )

    entries = forwarded.split("=", 1)[1].split(",")
    assert "203.0.113.7/32" in entries
    assert "2001:db8::1/128" in entries
    # An address already covered by a default range is not duplicated.
    assert entries.count("10.42.0.9/32") == 1
    # The default scope is unchanged.
    assert {"10.42.0.0/16", "10.43.0.0/16", "172.16.0.0/12"}.issubset(entries)


def test_inventory_records_node_addresses_without_loopback():
    """The inventory must carry the node addresses render.py merges."""
    addresses = migrate_data._local_node_addresses()

    assert isinstance(addresses, list)
    for value in addresses:
        assert not value.startswith("127.")
        assert value not in ("0.0.0.0", "::")


def test_empty_node_addresses_warns_and_marks_the_bundle(source, capsys):
    """A missing node address must not degrade the trust list silently.

    ``migrate_data._local_node_addresses`` can legitimately return ``[]`` (host
    lookup failure, or every address is loopback/link-local), and the rendered
    app then trusts only the defaults. When the node address is public that drops
    the X-Forwarded-For chain and every client shares one rate-limit bucket, so
    the operator has to see it: a stderr warning plus an annotation in the
    rendered Deployment.
    """
    config, inventory = source
    inventory = {**inventory, "node_addresses": []}

    output = render.render(
        config,
        inventory,
        BACKEND,
        FRONTEND,
        "memograd-1",
        "/var/lib/memograd-k3s",
        security=SECURITY,
    )

    err = capsys.readouterr().err
    assert "WARNING" in err
    assert "node_addresses" in err
    template = objects(output, "Deployment")["app"]["spec"]["template"]
    assert template["metadata"]["annotations"][
        render.NODE_ADDRESSES_MISSING_ANNOTATION
    ] == "true"
    command = template["spec"]["containers"][0]["command"]
    assert f"--forwarded-allow-ips={render.FORWARDED_ALLOW_IPS}" in command

    # An explicit trust list means the hops were reviewed, so nothing is missing.
    overridden = render.render(
        config,
        inventory,
        BACKEND,
        FRONTEND,
        "memograd-1",
        "/var/lib/memograd-k3s",
        security={**SECURITY, "forwarded_allow_ips": "192.0.2.10/32"},
    )
    assert "WARNING" not in capsys.readouterr().err
    template = objects(overridden, "Deployment")["app"]["spec"]["template"]
    assert render.NODE_ADDRESSES_MISSING_ANNOTATION not in template["metadata"][
        "annotations"
    ]


def test_node_address_collection_failure_is_the_warned_about_case(
    monkeypatch, capsys
):
    """The collector itself may find nothing; rendering is what must complain."""

    def unresolvable(*_args, **_kwargs):
        raise OSError("hostname does not resolve")

    monkeypatch.setattr(migrate_data.socket, "getaddrinfo", unresolvable)
    assert migrate_data._local_node_addresses() == []

    render.forwarded_allow_ips({"node_addresses": []}, SECURITY)
    assert "WARNING" in capsys.readouterr().err


def test_redis_pins_server_flags_and_never_copies_the_compose_entrypoint(source):
    redis = objects(bundle(source), "Deployment")["redis"]["spec"]["template"][
        "spec"
    ]["containers"][0]
    args = redis["args"]

    assert args[args.index("--appendonly") + 1] == "yes"
    assert args[args.index("--maxmemory-policy") + 1] == "noeviction"
    assert args[args.index("--aclfile") + 1] == "/etc/redis-auth/users.acl"
    # The Compose profile renders its ACL with `sh -c`; that script must not
    # leak into the Pod, which owns its policy through the mounted Secret.
    assert "sh" not in args
    assert redis["readinessProbe"]["exec"]["command"][:2] == ["sh", "-ec"]
    assert "REDIS_PASSWORD" not in objects(bundle(source), "Secret")[
        "redis-env"
    ]["stringData"]


def test_single_node_stages_and_limits(source):
    output = bundle(source)
    deployments = objects(output, "Deployment")
    assert set(deployments) == set(render.SERVICES)
    for name, item in deployments.items():
        spec = item["spec"]
        assert spec["replicas"] == (1 if name in ("postgres", "redis") else 0)
        assert spec["strategy"]["type"] == "Recreate"
        pod = spec["template"]["spec"]
        assert pod["nodeSelector"] == {"kubernetes.io/hostname": "memograd-1"}
        assert pod["automountServiceAccountToken"] is False
        assert "@sha256:" in pod["containers"][0]["image"]
    assert sum(render.MEMORY[name][1] for name in deployments) == 2624
    assert objects(output, "Job")["schema-migration"]["spec"]["suspend"] is True


def test_preserves_env_credentials_and_disables_only_local_ocr(source):
    output = bundle(source)
    secrets = objects(output, "Secret")
    assert secrets["app-env"]["stringData"]["APP_SECRET"] == "synthetic-app-secret"
    assert (
        secrets["scheduler-env"]["stringData"]["AI_CONFIG_ENCRYPT_KEY"]
        == "synthetic-encryption-key"
    )
    assert secrets["app-env"]["stringData"]["GUNICORN_WORKERS"] == "1"
    assert secrets["worker-env"]["stringData"]["PROCESS_ROLE"] == "worker"
    assert secrets["worker-env"]["stringData"]["OCR_EXECUTION_BACKEND"] == "disabled"
    assert secrets["scheduler-env"]["stringData"]["EXPORT_MAX_CONCURRENT"] == "1"
    assert "synthetic-app-secret" not in json.dumps(objects(output, "Deployment"))


def test_reuses_auth_routing_and_preserves_client_ip(source):
    output = bundle(source)
    template = objects(output, "ConfigMap")["nginx-template"]["data"][
        "default.conf.template"
    ]
    assert template == (ROOT / "deploy/nginx/nginx.conf.template").read_text()
    nginx = objects(output, "Deployment")["nginx"]["spec"]["template"]["spec"]
    assert nginx["hostNetwork"] is True
    assert nginx["dnsPolicy"] == "ClusterFirstWithHostNet"
    assert any(
        v.get("hostPath", {}).get("type") == "Directory" for v in nginx["volumes"]
    )
    assert all(
        obj["spec"]["type"] == "ClusterIP"
        for obj in objects(output, "Service").values()
    )


def test_storage_retains_source_and_blocks_empty_initialization(source):
    output = bundle(source)
    pvs = objects(output, "PersistentVolume")
    assert len(pvs) == len(render.VOLUMES)
    assert all(
        pv["spec"]["persistentVolumeReclaimPolicy"] == "Retain" for pv in pvs.values()
    )
    for name, deploy in objects(output, "Deployment").items():
        pod = deploy["spec"]["template"]["spec"]
        if name in ("app", "worker", "scheduler", "postgres", "redis"):
            init = pod["initContainers"][0]
            assert render.MARKER in init["command"][2]
            assert all(m["readOnly"] for m in init["volumeMounts"])
    app = objects(output, "Deployment")["app"]["spec"]["template"]["spec"][
        "containers"
    ][0]
    for key in ("startupProbe", "livenessProbe", "readinessProbe"):
        assert app[key]["httpGet"]["httpHeaders"][0]["value"] == "api.example.test"
    assert app["readinessProbe"]["httpGet"]["path"] == "/health/ready"


@pytest.mark.parametrize("role", ["worker", "scheduler"])
def test_standalone_roles_have_local_runtime_probes(source, role):
    deployments = objects(bundle(source), "Deployment")
    container = deployments[role]["spec"]["template"]["spec"]["containers"][0]
    assert {
        "name": "ROLE_HEALTH_FILE",
        "value": f"/tmp/memograd-{role}-health.json",
    } in container["env"]
    for probe_name in ("startupProbe", "livenessProbe", "readinessProbe"):
        probe = container[probe_name]
        assert probe["exec"]["command"] == [
            "python",
            "-m",
            "app.core.role_health",
            "--check",
            role,
        ]
        assert probe["timeoutSeconds"] == 5
        assert probe["periodSeconds"] == (10 if probe_name == "startupProbe" else 15)
        assert probe["failureThreshold"] == (30 if probe_name == "startupProbe" else 3)


def test_init_command_requires_every_migrated_volume_without_shell_interpolation(
    source, tmp_path
):
    output = bundle(source)
    pod = objects(output, "Deployment")["app"]["spec"]["template"]["spec"]
    command = pod["initContainers"][0]["command"]
    status = tmp_path / "migration-status"
    status.mkdir()
    (status / render.COMPLETION_MARKER).write_text("all volumes verified")
    paths = []
    for name in ("ordinary", "path with spaces", "literal-$(false)"):
        path = tmp_path / name
        path.mkdir()
        (path / render.MARKER).write_text("verified")
        paths.append(str(path))
    subprocess.run(command[:4] + [str(status)] + paths, check=True)
    (Path(paths[1]) / render.MARKER).unlink()
    assert (
        subprocess.run(command[:4] + [str(status)] + paths, check=False).returncode != 0
    )
    (Path(paths[1]) / render.MARKER).write_text("verified")
    (status / render.COMPLETION_MARKER).unlink()
    assert (
        subprocess.run(command[:4] + [str(status)] + paths, check=False).returncode != 0
    )


@pytest.mark.parametrize(
    "change", ["credential", "local-ocr", "external-db", "unknown-volume", "bind-mount"]
)
def test_rejects_unsafe_migration_inputs(source, change):
    config, inv = copy.deepcopy(source)
    if change == "credential":
        config["services"]["worker"]["environment"]["APP_SECRET"] = "different"
    elif change == "local-ocr":
        config["services"]["app"]["environment"]["OCR_EXECUTION_BACKEND"] = (
            "local_process"
        )
    elif change == "external-db":
        config["services"]["app"]["environment"]["DATABASE_URL"] = (
            "postgresql://db/other"
        )
    elif change == "unknown-volume":
        config["services"]["app"]["volumes"].append(
            {"type": "volume", "source": "new_uploads", "target": "/new-uploads"}
        )
    else:
        config["services"]["app"]["volumes"].append(
            {"type": "bind", "source": "/host-uploads", "target": "/new-uploads"}
        )
    inv["compose_sha256"] = migrate_data.config_hash(config)
    with pytest.raises(ValueError):
        bundle((config, inv))


def test_requires_matching_inventory_and_immutable_images(source):
    config, inv = copy.deepcopy(source)
    inv["compose_sha256"] = "stale"
    with pytest.raises(ValueError, match="do not match"):
        bundle((config, inv))
    with pytest.raises(ValueError, match="sha256"):
        render.render(
            *source, "backend:latest", FRONTEND, "memograd-1", "/var/lib/memograd-k3s"
        )


def test_secret_files_are_private_and_never_overwritten(tmp_path):
    path = tmp_path / "secret.json"
    render.private_json(path, {"test": "synthetic"})
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    with pytest.raises(FileExistsError):
        render.private_json(path, {})
    link = tmp_path / "link.json"
    link.symlink_to(path)
    with pytest.raises(FileExistsError):
        render.private_json(link, {})
    assert json.loads(path.read_text()) == {"test": "synthetic"}


def test_cli_creates_private_bundle_and_refuses_overwrite(source, tmp_path):
    config, inventory = source
    render.private_json(tmp_path / "compose.json", config)
    render.private_json(tmp_path / "inventory.json", inventory)
    render.private_json(tmp_path / "security.json", SECURITY)
    destination = tmp_path / "release"
    command = [
        sys.executable,
        str(TOOL_DIR / "render.py"),
        "--compose-json",
        str(tmp_path / "compose.json"),
        "--inventory",
        str(tmp_path / "inventory.json"),
        "--backend-image",
        BACKEND,
        "--frontend-image",
        FRONTEND,
        "--node-name",
        "memograd-1",
        "--output",
        str(destination),
        "--security-config",
        str(tmp_path / "security.json"),
    ]
    first = subprocess.run(command, capture_output=True, check=True)
    assert b"synthetic-app-secret" not in first.stdout + first.stderr
    assert stat.S_IMODE(destination.stat().st_mode) == 0o700
    contents = {p.name: p.read_bytes() for p in destination.iterdir()}
    assert len(contents) == 8
    assert all(stat.S_IMODE(p.stat().st_mode) == 0o600 for p in destination.iterdir())
    second = subprocess.run(command, capture_output=True)
    assert second.returncode != 0
    assert {p.name: p.read_bytes() for p in destination.iterdir()} == contents


def test_running_source_volume_blocks_copy(monkeypatch, tmp_path):
    def docker(*args):
        return (
            json.dumps([{"Mountpoint": str(tmp_path)}])
            if args[0] == "volume"
            else "running-container"
        )

    monkeypatch.setattr(migrate_data, "docker", docker)
    with pytest.raises(ValueError, match="running"):
        migrate_data.require_stopped(
            {"volumes": {"source": {"name": "source", "source": str(tmp_path)}}}
        )


def test_offline_copy_preserves_content_permissions_and_source(monkeypatch, tmp_path):
    record = {"hostname": socket.gethostname(), "project": "deploy", "volumes": {}}
    for name in render.VOLUMES:
        root = tmp_path / ("source-" + name)
        root.mkdir(mode=0o750)
        (root / "content").write_bytes(b"synthetic data")
        (root / "content").chmod(0o640)
        record["volumes"][name] = {"source": str(root), "name": name}
    monkeypatch.setattr(migrate_data.os, "geteuid", lambda: 0)
    monkeypatch.setattr(migrate_data, "require_stopped", lambda record: None)
    monkeypatch.setattr(
        migrate_data.shutil, "disk_usage", lambda p: SimpleNamespace(free=100 * 1024**3)
    )
    target = tmp_path / "target"
    migrate_data.copy_volumes(record, target)
    for name in render.VOLUMES:
        assert migrate_data.manifest_tree(
            target / name, allow_marker=True
        ) == migrate_data.manifest_tree(tmp_path / ("source-" + name))
        assert (target / name / render.MARKER).read_text() == "verified offline copy\n"
        assert not (tmp_path / ("source-" + name) / render.MARKER).exists()
    with pytest.raises(ValueError, match="already exists"):
        migrate_data.copy_volumes(record, target)


def test_external_symlink_requires_manual_migration(tmp_path):
    outside = tmp_path / "outside"
    outside.write_text("synthetic")
    source = tmp_path / "volume"
    source.mkdir()
    (source / "tablespace").symlink_to(outside)
    with pytest.raises(ValueError):
        migrate_data.manifest_tree(source)


def test_workflow_frontend_origins_python_is_executable():
    workflow = yaml.safe_load(
        (ROOT / ".github/workflows/publish-images.yml").read_text()
    )
    step = next(
        s for s in workflow["jobs"]["prepare"]["steps"] if s.get("id") == "origins"
    )
    program = step["run"].split("python - <<'PY'\n", 1)[1].rsplit("\nPY", 1)[0]
    compile(program, "frontend-origins-workflow", "exec")


@pytest.mark.parametrize(
    "user,admin,success",
    [
        ("", "", True),
        ("https://example.test/", "https://admin.example.test", True),
        ("https://example.test", "", False),
        ("http://example.test", "https://admin.example.test", False),
        ("https://example.test/path", "https://admin.example.test", False),
        ("https://example.test:invalid", "https://admin.example.test", False),
        ("https://example.test:0", "https://admin.example.test", False),
        ("https://example.test\nextra", "https://admin.example.test", False),
    ],
)
def test_frontend_origin_validation(user, admin, success, tmp_path):
    workflow = yaml.safe_load(
        (ROOT / ".github/workflows/publish-images.yml").read_text()
    )
    step = next(
        s for s in workflow["jobs"]["prepare"]["steps"] if s.get("id") == "origins"
    )
    program = step["run"].split("python - <<'PY'\n", 1)[1].rsplit("\nPY", 1)[0]
    output = tmp_path / "outputs"
    result = subprocess.run(
        [sys.executable, "-c", program],
        capture_output=True,
        env={
            **os.environ,
            "USER_ORIGIN": user,
            "ADMIN_ORIGIN": admin,
            "GITHUB_OUTPUT": str(output),
        },
    )
    assert (result.returncode == 0) == success
    if success:
        assert output.read_text().splitlines() == [
            f"user_web_base_url={user.rstrip('/')}",
            f"admin_web_base_url={admin.rstrip('/')}",
        ]


def test_destination_cannot_be_inside_source(monkeypatch, tmp_path):
    monkeypatch.setattr(migrate_data.os, "geteuid", lambda: 0)
    record = {
        "hostname": socket.gethostname(),
        "volumes": {"source": {"source": str(tmp_path)}},
    }
    with pytest.raises(ValueError, match="inside any source"):
        migrate_data.copy_volumes(record, tmp_path / "nested-copy")
    assert not (tmp_path / "nested-copy").exists()


def test_partial_copy_does_not_publish_any_markers(monkeypatch, tmp_path):
    record = {"hostname": socket.gethostname(), "project": "deploy", "volumes": {}}
    for name in render.VOLUMES:
        root = tmp_path / ("source-" + name)
        root.mkdir()
        (root / "content").write_text("synthetic")
        record["volumes"][name] = {"source": str(root), "name": name}
    # An external link in the second volume fails after the first was copied.
    (tmp_path / "source-redisdata_prod" / "bad-link").symlink_to(
        tmp_path / "source-pgdata_prod"
    )
    monkeypatch.setattr(migrate_data.os, "geteuid", lambda: 0)
    monkeypatch.setattr(migrate_data, "require_stopped", lambda record: None)
    monkeypatch.setattr(
        migrate_data.shutil, "disk_usage", lambda p: SimpleNamespace(free=100 * 1024**3)
    )
    target = tmp_path / "partial"
    with pytest.raises(ValueError):
        migrate_data.copy_volumes(record, target)
    assert not list(target.rglob(render.MARKER))


@pytest.mark.skipif(
    not os.environ.get("K3S_SCHEMA_DIR"),
    reason="strict schema directory not configured",
)
def test_rendered_bundle_against_strict_kubernetes_schemas(source):
    import jsonschema

    directory = Path(os.environ["K3S_SCHEMA_DIR"])
    for group in bundle(source).values():
        for item in group.get("items", [group]):
            schema = json.loads((directory / (item["kind"] + ".json")).read_text())
            # The generated schema uses the unversioned schema# URI; its
            # OpenAPI-derived vocabulary is compatible with Draft 4.
            jsonschema.Draft4Validator(schema).validate(item)
