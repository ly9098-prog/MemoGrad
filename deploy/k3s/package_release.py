#!/usr/bin/env python3
"""Package immutable GHCR images for an offline K3s release."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

_COMPONENT = r"[a-z0-9]+(?:[._-]+[a-z0-9]+)*"
IMAGE_RE = re.compile(rf"ghcr\.io/{_COMPONENT}(?:/{_COMPONENT})+@sha256:[0-9a-f]{{64}}")
REVISION_RE = re.compile(r"[0-9a-f]{40}")
RELEASE_ID_RE = re.compile(r"[0-9]+-[0-9]+")


class PackageError(Exception):
    """A public error safe to report in Actions logs."""


def _archive(image: str, destination: Path) -> str:
    # skopeo inherits REGISTRY_AUTH_FILE. Never read or copy registry auth.
    try:
        subprocess.run(
            [
                "skopeo",
                "copy",
                "--all",
                "--preserve-digests",
                f"docker://{image}",
                f"oci-archive:{destination}",
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            timeout=900,
            umask=0o077,
        )
        destination.chmod(0o600)
        with destination.open("rb") as archive:
            return hashlib.file_digest(archive, "sha256").hexdigest()
    except (OSError, subprocess.SubprocessError):
        # Tool stderr can contain authenticated URLs or registry diagnostics.
        raise PackageError("OCI archive creation failed") from None


def package_release(
    backend_image: str,
    frontend_image: str,
    revision: str,
    release_id: str,
    output: Path,
    transport: str = "offline",
) -> Path:
    """Create a new private directory; an existing package is never overwritten."""
    images = {"backend": backend_image, "frontend": frontend_image}
    if not all(IMAGE_RE.fullmatch(image) for image in images.values()):
        raise PackageError("Images must be immutable GHCR sha256 references")
    if not REVISION_RE.fullmatch(revision):
        raise PackageError("Revision must be a full Git commit SHA")
    if not RELEASE_ID_RE.fullmatch(release_id):
        raise PackageError("Release ID must use RUNID-ATTEMPT")
    if transport not in ("offline", "registry"):
        raise PackageError("Unknown image transport")
    try:
        output.mkdir(mode=0o700)
        output.chmod(0o700)
    except OSError:
        raise PackageError(
            "Output must be a new directory with an existing parent"
        ) from None
    archives = {}
    for role, image in images.items() if transport == "offline" else ():
        filename = f"{role}.oci.tar"
        archives[role] = {
            "file": filename,
            "sha256": _archive(image, output / filename),
        }
    request = {
        "release_id": release_id,
        "revision": revision,
        "images": images,
        "archives": archives,
    }
    if transport == "registry":
        request["transport"] = transport
    destination = output / "request.json"
    try:
        fd = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(request, stream, indent=2)
            stream.write("\n")
    except OSError:
        raise PackageError("Could not write release request") from None
    return destination


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend-image", required=True)
    parser.add_argument("--frontend-image", required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--release-id", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument(
        "--transport", choices=("offline", "registry"), default="offline"
    )
    args = parser.parse_args(argv)
    try:
        package_release(
            args.backend_image,
            args.frontend_image,
            args.revision,
            args.release_id,
            args.output,
            args.transport,
        )
    except PackageError as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
