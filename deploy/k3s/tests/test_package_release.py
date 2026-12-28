"""Offline package contracts: no registry, Docker daemon, SSH or production access."""

import hashlib
import importlib.util
import json
from pathlib import Path
import stat
import subprocess

import pytest

SPEC = importlib.util.spec_from_file_location(
    "package_release", Path(__file__).resolve().parents[1] / "package_release.py"
)
package = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(package)
BACKEND = "ghcr.io/test/backend@sha256:" + "a" * 64
FRONTEND = "ghcr.io/test/frontend@sha256:" + "b" * 64
REVISION = "c" * 40


@pytest.fixture
def copier(monkeypatch):
    calls = []

    def run(command, **kwargs):
        calls.append((command, kwargs))
        Path(command[-1].removeprefix("oci-archive:")).write_bytes(command[-2].encode())
        return subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(package.subprocess, "run", run)
    return calls


def test_oci_copy_preserves_all_manifests_and_private_request(
    tmp_path, copier, monkeypatch
):
    authfile = tmp_path / "not-readable-or-copied-authfile"
    monkeypatch.setenv("REGISTRY_AUTH_FILE", str(authfile))
    output = tmp_path / "actions-123-2"
    request_path = package.package_release(BACKEND, FRONTEND, REVISION, "123-2", output)
    request = json.loads(request_path.read_text())
    assert request == {
        "release_id": "123-2",
        "revision": REVISION,
        "images": {"backend": BACKEND, "frontend": FRONTEND},
        "archives": {
            role: {
                "file": f"{role}.oci.tar",
                "sha256": hashlib.sha256(f"docker://{image}".encode()).hexdigest(),
            }
            for role, image in (("backend", BACKEND), ("frontend", FRONTEND))
        },
    }
    assert len(copier) == 2
    for (command, kwargs), image, role in zip(
        copier, (BACKEND, FRONTEND), ("backend", "frontend")
    ):
        assert command == [
            "skopeo",
            "copy",
            "--all",
            "--preserve-digests",
            f"docker://{image}",
            f"oci-archive:{output / (role + '.oci.tar')}",
        ]
        assert kwargs["check"] is True
        assert kwargs["stdout"] == subprocess.DEVNULL
        assert kwargs["stderr"] == subprocess.PIPE
        assert kwargs["umask"] == 0o077
        assert (
            "env" not in kwargs
        )  # Inherit REGISTRY_AUTH_FILE; do not extract a token.
    assert stat.S_IMODE(output.stat().st_mode) == 0o700
    assert {path.name for path in output.iterdir()} == {
        "backend.oci.tar",
        "frontend.oci.tar",
        "request.json",
    }
    assert all(stat.S_IMODE(path.stat().st_mode) == 0o600 for path in output.iterdir())


def test_registry_transport_sends_only_pinned_request_without_registry_auth(
    tmp_path, copier
):
    output = tmp_path / "registry"
    path = package.package_release(
        BACKEND, FRONTEND, REVISION, "123-2", output, "registry"
    )
    assert copier == []
    assert {item.name for item in output.iterdir()} == {"request.json"}
    request = json.loads(path.read_text())
    assert request == {
        "release_id": "123-2",
        "revision": REVISION,
        "images": {"backend": BACKEND, "frontend": FRONTEND},
        "archives": {},
        "transport": "registry",
    }
    assert stat.S_IMODE(path.stat().st_mode) == 0o600


@pytest.mark.parametrize(
    "field,value",
    [
        ("backend_image", "ghcr.io/test/backend:latest"),
        ("frontend_image", "ghcr.io/test/frontend:v1@sha256:" + "b" * 64),
        ("backend_image", "docker.io/test/backend@sha256:" + "a" * 64),
        ("backend_image", BACKEND + "\n"),
        ("frontend_image", FRONTEND + ";touch /tmp/injected"),
        ("revision", "c" * 39),
        ("revision", REVISION + "\n"),
        ("release_id", "prefix-123-2"),
        ("release_id", "123-2/../3"),
        ("release_id", "123-2\n"),
    ],
)
def test_reject_invalid_contract_before_copy(tmp_path, copier, field, value):
    values = dict(
        backend_image=BACKEND,
        frontend_image=FRONTEND,
        revision=REVISION,
        release_id="123-2",
        output=tmp_path / "new",
    )
    values[field] = value
    with pytest.raises(package.PackageError):
        package.package_release(**values)
    assert copier == []
    assert not values["output"].exists()


@pytest.mark.parametrize("kind", ["directory", "file", "symlink"])
def test_refuses_existing_destination_without_overwriting(tmp_path, copier, kind):
    target = tmp_path / "existing"
    target.mkdir()
    marker = target / "original"
    marker.write_text("user content")
    output = tmp_path / "output"
    if kind == "directory":
        output.mkdir()
    elif kind == "file":
        output.write_text("original package")
    else:
        output.symlink_to(target, target_is_directory=True)
    with pytest.raises(package.PackageError, match="new directory"):
        package.package_release(BACKEND, FRONTEND, REVISION, "123-2", output)
    assert copier == []
    assert marker.read_text() == "user content"
    if kind == "file":
        assert output.read_text() == "original package"


@pytest.mark.parametrize(
    "error",
    [
        subprocess.CalledProcessError(1, ["skopeo"], stderr=b"private-registry-token"),
        subprocess.TimeoutExpired(["skopeo"], 900, stderr=b"private-registry-token"),
        FileNotFoundError("private-registry-token"),
    ],
)
def test_cli_redacts_tool_failures(tmp_path, monkeypatch, capsys, error):
    def fail(*args, **kwargs):
        raise error

    monkeypatch.setattr(package.subprocess, "run", fail)
    output = tmp_path / "new"
    code = package.main(
        [
            "--backend-image",
            BACKEND,
            "--frontend-image",
            FRONTEND,
            "--revision",
            REVISION,
            "--release-id",
            "123-2",
            "--output",
            str(output),
        ]
    )
    assert code == 1
    captured = capsys.readouterr()
    assert captured.out == ""
    assert captured.err == "OCI archive creation failed\n"
    assert not (output / "request.json").exists()
