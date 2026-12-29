"""Exercise offline layer reuse with the actual gateway and release validator."""

import hashlib
import io
import json
import os
from pathlib import Path
import sys
import tarfile
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import deploy_gateway as gateway  # noqa: E402
import oci_delta  # noqa: E402
import release  # noqa: E402
from test_workflow import FIXED_CLOCK, ROOT, executable, run, transport  # noqa: E402


def make_package(directory: Path, release_id: str, shared: bytes) -> None:
    directory.mkdir(mode=0o700)
    request = {
        "release_id": release_id,
        "revision": "a" * 40,
        "archives": {},
        "images": {},
    }
    for name in gateway.ARCHIVES:
        role = name.split(".")[0]
        path = directory / name
        content = [b"version" + release_id.encode() * 500, shared, b"trailing"]
        if name == "frontend.oci.tar" and release_id == "2-1":
            content[1] = b"different frontend"
        with tarfile.open(path, "w") as archive:
            members = [("index.json", b"{}"), ("oci-layout", b"{}")]
            for data in content:
                members.append(
                    ("./blobs/sha256/" + hashlib.sha256(data).hexdigest(), data)
                )
            for filename, data in members:
                item = tarfile.TarInfo(filename)
                item.size = len(data)
                archive.addfile(item, io.BytesIO(data))
        path.chmod(0o600)
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        request["archives"][role] = {"file": name, "sha256": digest}
        request["images"][role] = f"ghcr.io/test/{role}@sha256:{digest}"
    release.private_json(directory / "request.json", request)


@pytest.fixture
def packages(tmp_path, monkeypatch):
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    generated = tmp_path / ".generated"
    generated.mkdir(mode=0o700)
    monkeypatch.setattr(release, "GENERATED", generated)
    monkeypatch.setattr(
        gateway, "private_root", lambda path: release.real_path(path, directory=True)
    )
    baseline = generated / "actions-1111-1"
    candidate = tmp_path / "candidate"
    shared = b"baseline" * 150_001
    make_package(baseline, "1111-1", shared)
    make_package(candidate, "2-1", shared)
    release.private_json(
        generated / "CURRENT_IMAGE_RELEASE", {"directory": str(baseline)}
    )
    release.private_json(
        baseline / "result.json",
        dict(
            status="succeeded",
            release_id="1111-1",
            stage="complete",
            new_writers_started=True,
            recovered=False,
        ),
    )
    inventory = tmp_path / "inventory"
    inventory.write_text(json.dumps(gateway.layer_inventory(generated)))
    return baseline, candidate, inventory, generated / "actions-2-1"


def wire_package(delta: Path) -> io.BytesIO:
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode="w") as archive:
        for name in ("request.json", *gateway.ARCHIVES):
            archive.add(delta / name, arcname=name)
    stream.seek(0)
    return stream


def test_roundtrip_after_blob_offsets_change(packages, tmp_path):
    baseline, candidate, inventory, output = packages
    delta = tmp_path / "delta"
    assert oci_delta.prepare(candidate, inventory, delta)
    stream = wire_package(delta)
    assert len(stream.getvalue()) < 100_000
    assert b"baseline" * 10 not in stream.getvalue()
    gateway.upload(output, stream, incremental=True)
    assert (output / "UPLOADED").is_file()
    for name in gateway.FILES:
        assert (candidate / name).read_bytes() == (output / name).read_bytes()
        (output / name).chmod(0o600)
    assert release.validate_request(output / "request.json")["release_id"] == "2-1"
    assert gateway.layer_inventory(baseline.parent) == json.loads(inventory.read_text())


def test_offline_workflow_uses_delta_and_waits_for_gateway(packages, tmp_path):
    _, candidate, _, output = packages
    candidate.rename(tmp_path / "actions-2-1")
    (tmp_path / "deploy").symlink_to(ROOT / "deploy", target_is_directory=True)
    executable(tmp_path / "ssh-keygen", "pass\n")
    executable(
        tmp_path / "pv",
        "import sys, shutil\nshutil.copyfileobj(sys.stdin.buffer, sys.stdout.buffer)\n",
    )
    executable(
        tmp_path / "ssh",
        r"""import json, os, sys
from pathlib import Path
sys.path.insert(0, 'deploy/k3s')
import deploy_gateway as gateway
gateway.private_root = lambda path: None
directory = Path(os.environ['DESTINATION'])
command = sys.argv[-1]
if command == 'layers 2-1':
    print(json.dumps(gateway.layer_inventory(directory.parent)))
elif command == 'upload-delta 2-1':
    gateway.upload(directory, sys.stdin.buffer, incremental=True)
elif command == 'start 2-1':
    assert (directory / 'UPLOADED').exists()
    (directory / 'started').touch()
elif command == 'status 2-1':
    assert (directory / 'started').exists()
    print(json.dumps(dict(status='succeeded', stage='complete', release_id='2-1',
                          new_writers_started=True, recovered=False)))
    raise SystemExit(10)
else:
    raise SystemExit(2)
""",
    )
    checked = run(
        FIXED_CLOCK + transport(),
        tmp_path,
        {
            "PATH": str(tmp_path) + os.pathsep + os.environ["PATH"],
            "RUNNER_TEMP": str(tmp_path),
            "DEPLOY_HOST": "host.test",
            "DEPLOY_USER": "memograd-deploy",
            "DEPLOY_KEY": "test-key",
            "DEPLOY_KNOWN_HOSTS": "test-host",
            "RELEASE_ID": "2-1",
            "DESTINATION": str(output),
            "GITHUB_STEP_SUMMARY": str(tmp_path / "summary"),
            "IMAGE_TRANSPORT": "offline",
            "UPLOAD_DEADLINE": "116000",
        },
    )
    assert checked.returncode == 0, checked.stdout + checked.stderr
    assert "Offline delta: reusing 1 blobs" in checked.stdout
    assert "saving" in (tmp_path / "summary").read_text()
    assert "K3s release succeeded" in checked.stdout
    assert release.validate_request(output / "request.json")["release_id"] == "2-1"


@pytest.mark.parametrize(
    "failure", ["tamper", "overlap", "disk", "missing", "checksum"]
)
def test_failed_restore_leaves_no_startable_release(
    packages, tmp_path, monkeypatch, failure
):
    baseline, candidate, inventory, output = packages
    delta = tmp_path / "delta"
    assert oci_delta.prepare(candidate, inventory, delta)
    archive = delta / "backend.oci.tar"
    if failure == "tamper":
        archive.write_bytes(archive.read_bytes()[:-1] + b"!")
    if failure == "overlap":
        header, rest = archive.read_bytes().split(b"\n", 1)
        archive.write_bytes(json.dumps(json.loads(header) * 2).encode() + b"\n" + rest)
    if failure == "disk":
        monkeypatch.setattr(
            gateway.shutil,
            "disk_usage",
            lambda path: SimpleNamespace(free=gateway.RESERVE + 100_000),
        )
    if failure == "missing":
        (baseline / "backend.oci.tar").unlink()
    if failure == "checksum":
        old = baseline / "backend.oci.tar"
        old.write_bytes(old.read_bytes().replace(b"baseline", b"modified", 1))
        with pytest.raises(ValueError, match="baseline checksum"):
            gateway.layer_inventory(baseline.parent)
    with pytest.raises((ValueError, FileNotFoundError)):
        gateway.upload(output, wire_package(delta), incremental=True)
    assert not output.exists()


def test_only_current_successful_private_archives_can_be_reused(packages, tmp_path):
    baseline, candidate, inventory, output = packages
    inventory.write_text(json.dumps({name: [] for name in gateway.ARCHIVES}))
    assert not oci_delta.prepare(candidate, inventory, tmp_path / "delta")
    (baseline / "frontend.oci.tar").chmod(0o644)
    with pytest.raises(ValueError, match="baseline archive"):
        gateway.layer_inventory(output.parent)
    (baseline / "frontend.oci.tar").chmod(0o600)
    result = baseline / "result.json"
    result.write_text(result.read_text().replace("succeeded", "failed"))
    with pytest.raises(ValueError, match="baseline release incomplete"):
        gateway.layer_inventory(output.parent)
    release.private_json(
        output.parent / "CURRENT_IMAGE_RELEASE", {"directory": str(candidate)}
    )
    with pytest.raises(ValueError, match="baseline directory"):
        gateway.layer_inventory(output.parent)
