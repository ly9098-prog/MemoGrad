"""Read public consent versions from the exact release source without importing it."""

import argparse
import os
import re
import subprocess
from datetime import date
from pathlib import Path


def read_versions(source):
    versions = {}
    for key, field in (
        ("user_agreement_version", "AGREEMENT_VERSION"),
        ("privacy_policy_version", "PRIVACY_POLICY_VERSION"),
    ):
        matches = re.findall(rf"\b{field}:\s*['\"]([^'\"]+)['\"]", source)
        if len(matches) != 1 or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", matches[0]):
            raise ValueError("Release consent versions must be unique ISO dates")
        date.fromisoformat(matches[0])
        versions[key] = matches[0]
    return versions


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--revision", required=True)
    args = parser.parse_args(argv)
    if not re.fullmatch(r"[0-9a-f]{40}", args.revision):
        parser.error("revision must be a full Git SHA")
    root = Path(__file__).resolve().parents[2]
    source = subprocess.run(
        ["git", "show", f"{args.revision}:miniprogram/config.js"],
        cwd=root,
        capture_output=True,
        text=True,
        check=True,
        timeout=15,
    ).stdout
    versions = read_versions(source)
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        for key, value in versions.items():
            output.write(f"{key}={value}\n")


if __name__ == "__main__":
    main()
