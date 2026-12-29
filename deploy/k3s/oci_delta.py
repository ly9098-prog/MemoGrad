"""Omit reusable blob payloads while preserving every other OCI archive byte."""

import json
import os
from pathlib import Path
import shutil
import sys
import tarfile

from deploy_gateway import ARCHIVES, MAX_ARCHIVE, MAX_LAYERS, copy_exact, layer_offsets


def pack_archive(path: Path, destination: Path, available: list[str]) -> int:
    if not isinstance(available, list) or len(available) > MAX_LAYERS:
        raise ValueError("invalid layer inventory")
    known = set(available)
    with path.open("rb") as source, destination.open("xb") as target:
        layers = layer_offsets(source)
        plan = sorted(
            (offset, key) for key, (offset, _) in layers.items() if key in known
        )
        target.write(json.dumps(plan).encode() + b"\n")
        source.seek(0)
        for offset, key in plan:
            copy_exact(source, target, offset - source.tell())
            source.seek(offset + layers[key][1])
        shutil.copyfileobj(source, target, length=1024**2)
        if target.tell() > MAX_ARCHIVE:
            raise ValueError("delta exceeds archive limit")
    return len(plan)


def prepare(package: Path, inventory: Path, destination: Path) -> bool:
    if inventory.stat().st_size > 65536:
        return False
    available = json.loads(inventory.read_bytes())
    if not isinstance(available, dict) or set(available) != set(ARCHIVES):
        return False
    destination.mkdir(mode=0o700)
    total = 0
    for name in ARCHIVES:
        total += pack_archive(package / name, destination / name, available[name])
    if not total:
        return False
    shutil.copyfile(package / "request.json", destination / "request.json")
    saved = sum(
        (package / name).stat().st_size - (destination / name).stat().st_size
        for name in ARCHIVES
    )
    message = f"Offline delta: reusing {total} blobs, saving {saved} bytes"
    print(message)
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with Path(summary).open("a", encoding="utf-8") as output:
            print(message, file=output)
    return True


if __name__ == "__main__":
    try:
        sys.exit(0 if prepare(*(Path(arg) for arg in sys.argv[1:])) else 1)
    except (OSError, ValueError, TypeError, tarfile.TarError):
        sys.exit(1)
