"""Reuse verified release images and promote candidates without rebuilding layers."""

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

LABELS = (
    "org.opencontainers.image.revision",
    "org.opencontainers.image.version",
    "org.opencontainers.image.source",
    "io.memograd.user-agreement-version",
    "io.memograd.privacy-policy-version",
    "io.memograd.user-web-origin",
    "io.memograd.admin-web-origin",
)
COMPONENT = r"[a-z0-9]+(?:[._-]+[a-z0-9]+)*"
DIGEST = re.compile(r"sha256:[0-9a-f]{64}")
REFERENCE = re.compile(
    rf"ghcr\.io/{COMPONENT}(?:/{COMPONENT})+:[A-Za-z0-9_][A-Za-z0-9_.-]{{0,127}}"
)


def inspect_image(reference, field):
    result = subprocess.run(
        [
            "docker",
            "buildx",
            "imagetools",
            "inspect",
            reference,
            "--format",
            "{{json ." + field + "}}",
        ],
        capture_output=True,
        text=True,
        check=True,
        timeout=60,
    )
    return json.loads(result.stdout)


def verify_config(image, labels):
    config = inspect_image(image, "Image")
    if isinstance(config, dict) and "linux/amd64" in config:
        config = config["linux/amd64"]
    if (
        not isinstance(config, dict)
        or config.get("architecture") != "amd64"
        or config.get("os") != "linux"
        or not isinstance(config.get("config"), dict)
    ):
        raise ValueError("unexpected image platform or config")
    actual = config["config"].get("Labels", {})
    if not isinstance(actual, dict) or any(
        actual.get(key) != labels[key] for key in LABELS
    ):
        raise ValueError("image revision or frontend origins differ")


def reusable_digest(reference, labels):
    try:
        manifest = inspect_image(reference, "Manifest")
        digest = manifest["digest"]
        if not isinstance(digest, str) or not DIGEST.fullmatch(digest):
            return ""
        image = reference.rsplit(":", 1)[0] + "@" + digest
        verify_config(image, labels)
        return digest
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
        return ""


def promote(image, tags, labels):
    repository, digest = image.rsplit("@", 1)
    if (
        not DIGEST.fullmatch(digest)
        or not tags
        or any(
            not REFERENCE.fullmatch(tag) or tag.rsplit(":", 1)[0] != repository
            for tag in tags
        )
    ):
        raise ValueError("promotion requires matching immutable image and tags")
    verify_config(image, labels)
    with tempfile.TemporaryDirectory(prefix="image-promotion-") as temporary:
        metadata = Path(temporary) / "result.json"
        subprocess.run(
            [
                "docker",
                "buildx",
                "imagetools",
                "create",
                "--prefer-index=false",
                "--metadata-file",
                str(metadata),
                *[argument for tag in tags for argument in ("--tag", tag)],
                image,
            ],
            capture_output=True,
            check=True,
            timeout=180,
        )
        descriptor = json.loads(metadata.read_text()).get(
            "containerimage.descriptor", {}
        )
        if not isinstance(descriptor, dict) or descriptor.get("digest") != digest:
            raise ValueError("promotion changed the image digest")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("reuse", "promote"))
    args = parser.parse_args(argv)
    try:
        metadata = json.loads(os.environ["IMAGE_METADATA"])
        tags = metadata["tags"]
        labels = {key: metadata["labels"][key] for key in LABELS}
        if (
            not isinstance(tags, list)
            or not tags
            or any(
                not isinstance(tag, str) or not REFERENCE.fullmatch(tag) for tag in tags
            )
            or any(not isinstance(value, str) for value in labels.values())
            or not re.fullmatch(r"[0-9a-f]{40}", labels[LABELS[0]])
        ):
            raise ValueError("invalid image metadata")
        for key in LABELS[-2:]:
            labels[key] = labels[key].rstrip("/")
        if args.operation == "reuse":
            digest = reusable_digest(tags[0], labels)
            with open(os.environ["GITHUB_OUTPUT"], "a") as output:
                output.write(f"digest={digest}\n")
            print(
                "Verified release image reused"
                if digest
                else "Building a new candidate image"
            )
        else:
            promote(os.environ["IMAGE"], tags, labels)
            print("Tested image tags promoted with the original digest")
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
        parser.exit(
            1, "Image release operation failed; registry diagnostics are private.\n"
        )


if __name__ == "__main__":
    main()
