"""Exercise immutable reuse and candidate promotion with a local Docker stub."""

import copy
import json
from pathlib import Path
import subprocess
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import release_images  # noqa: E402

REPOSITORY = "ghcr.io/test/backend"
DIGEST = "sha256:" + "a" * 64
IMAGE = REPOSITORY + "@" + DIGEST
LABELS = dict(
    zip(
        release_images.LABELS,
        (
            "c" * 40,
            "v1.2.3",
            "https://github.com/test/repo",
            "2026-12-26",
            "2026-12-26",
            "https://web.test",
            "https://admin.test",
        ),
    )
)
CONFIG = {"architecture": "amd64", "os": "linux", "config": {"Labels": LABELS}}


@pytest.fixture
def docker(monkeypatch):
    calls = []

    def run(command, **options):
        calls.append((command, options))
        if command[3] == "inspect":
            data = {"digest": DIGEST} if command[-1] == "{{json .Manifest}}" else CONFIG
            return subprocess.CompletedProcess(command, 0, json.dumps(data))
        path = Path(command[command.index("--metadata-file") + 1])
        path.write_text(json.dumps({"containerimage.descriptor": {"digest": DIGEST}}))
        return subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(release_images.subprocess, "run", run)
    return calls


def test_reuse_resolves_tag_once_and_verifies_by_immutable_digest(docker):
    assert release_images.reusable_digest(REPOSITORY + ":1.2.3", LABELS) == DIGEST
    assert docker[0][0][4] == REPOSITORY + ":1.2.3"
    assert docker[1][0][4] == IMAGE
    assert all(call[1]["capture_output"] for call in docker)


@pytest.mark.parametrize("key", release_images.LABELS)
def test_reuse_rebuilds_for_different_revision_version_source_or_origin(key, docker):
    expected = {**LABELS, key: "different-value"}
    assert release_images.reusable_digest(REPOSITORY + ":1.2.3", expected) == ""
    assert all(call[0][3] == "inspect" for call in docker)


@pytest.mark.parametrize(
    "failure",
    [
        subprocess.CalledProcessError(1, ["docker"], stderr="private-registry-token"),
        subprocess.TimeoutExpired(["docker"], 60, stderr="private-registry-token"),
        FileNotFoundError("private-registry-token"),
    ],
)
def test_registry_failure_falls_back_to_build_without_logging_private_data(
    monkeypatch, failure, capsys
):
    def fail(*args, **kwargs):
        raise failure

    monkeypatch.setattr(release_images.subprocess, "run", fail)
    assert release_images.reusable_digest(REPOSITORY + ":1.2.3", LABELS) == ""
    assert "private-registry-token" not in str(capsys.readouterr())


@pytest.mark.parametrize("architecture", ["amd64", "arm64"])
def test_buildx_multiplatform_config_is_checked_for_amd64(monkeypatch, architecture):
    config = {**CONFIG, "architecture": architecture}
    monkeypatch.setattr(
        release_images, "inspect_image", lambda *args: {"linux/amd64": config}
    )
    if architecture == "amd64":
        release_images.verify_config(IMAGE, LABELS)
    else:
        with pytest.raises(ValueError):
            release_images.verify_config(IMAGE, LABELS)


def test_promotion_copies_the_pinned_index_without_rebuilding(docker):
    tags = [REPOSITORY + suffix for suffix in (":v1.2.3", ":1.2.3", ":1.2", ":1")]
    release_images.promote(IMAGE, tags, LABELS)
    command = docker[-1][0]
    assert command[:5] == [
        "docker",
        "buildx",
        "imagetools",
        "create",
        "--prefer-index=false",
    ]
    assert command[-1] == IMAGE
    assert [
        command[index + 1] for index, value in enumerate(command) if value == "--tag"
    ] == tags


def test_promotion_checks_config_before_moving_any_tag(docker):
    with pytest.raises(ValueError):
        release_images.promote(
            IMAGE,
            [REPOSITORY + ":1.2.3"],
            {**LABELS, release_images.LABELS[0]: "d" * 40},
        )
    assert len(docker) == 1
    assert docker[0][0][3] == "inspect"


@pytest.mark.parametrize(
    "image,tags",
    [
        (REPOSITORY + ":latest", [REPOSITORY + ":1.2.3"]),
        (IMAGE, ["ghcr.io/other/backend:1.2.3"]),
        (IMAGE, []),
        (IMAGE, [REPOSITORY + ":tag;false"]),
        (IMAGE, ["ghcr.io/test/../backend:1.2.3"]),
    ],
)
def test_unsafe_promotion_is_rejected_before_registry_access(image, tags, docker):
    with pytest.raises(ValueError):
        release_images.promote(image, tags, LABELS)
    assert docker == []


def test_promotion_digest_change_is_a_failure(monkeypatch, docker):
    original = release_images.subprocess.run

    def changed(command, **kwargs):
        result = original(command, **kwargs)
        if command[3] == "create":
            Path(command[command.index("--metadata-file") + 1]).write_text(
                json.dumps(
                    {"containerimage.descriptor": {"digest": "sha256:" + "b" * 64}}
                )
            )
        return result

    monkeypatch.setattr(release_images.subprocess, "run", changed)
    with pytest.raises(ValueError, match="digest"):
        release_images.promote(IMAGE, [REPOSITORY + ":1.2.3"], LABELS)


def test_cli_reuses_digest_and_normalizes_frontend_origins(
    monkeypatch, tmp_path, docker
):
    metadata = {"tags": [REPOSITORY + ":1.2.3"], "labels": copy.deepcopy(LABELS)}
    for key in release_images.LABELS[-2:]:
        metadata["labels"][key] += "/"
    monkeypatch.setenv("IMAGE_METADATA", json.dumps(metadata))
    monkeypatch.setenv("GITHUB_OUTPUT", str(tmp_path / "outputs"))
    release_images.main(["reuse"])
    assert (tmp_path / "outputs").read_text() == f"digest={DIGEST}\n"
