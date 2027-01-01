#!/usr/bin/env python3
"""Assert every required Compose variable is defined by the given env file.

`deploy/docker-compose.prod.yml` declares secrets and endpoints as
``${VAR:?...}`` so a missing value stops `docker compose` while it loads the
project model. That is the right runtime behaviour, but the error text is long
and only names the first missing variable, which made the CI image build fail
for an unrelated-looking reason when Redis authentication was added.

This checker compares the two sets directly, so a newly required variable that
nobody wired into the CI env file (or into `deploy/.env.example`) is reported as
an explicit list instead of a build failure. It is dependency-free on purpose:
the docker-build CI job installs nothing beyond the base image.
"""

from __future__ import annotations

import argparse
import re
from pathlib import Path

# ``${NAME:?message}`` is the fail-fast form used by the production compose file.
_REQUIRED = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*):\?")
_ENV_KEY = re.compile(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$")
# ``${NAME:?}`` also aborts on an *empty* value, so ``NAME=`` counts as missing.
# A key that must legitimately stay blank in CI belongs here, with a note saying why.
_ALLOWED_EMPTY_KEYS: frozenset[str] = frozenset()


def _strip_comment(line: str) -> str:
    """Drop a trailing ``# ...`` comment without touching quoted values."""
    quote: str | None = None
    for index, char in enumerate(line):
        if quote:
            if char == quote:
                quote = None
        elif char in "'\"":
            quote = char
        elif char == "#" and (index == 0 or line[index - 1].isspace()):
            return line[:index]
    return line


def compose_required_keys(path: Path) -> set[str]:
    keys: set[str] = set()
    for raw in path.read_text(encoding="utf-8").splitlines():
        keys.update(_REQUIRED.findall(_strip_comment(raw)))
    return keys


def env_file_keys(path: Path) -> set[str]:
    """Return the keys the env file defines with a non-empty value."""
    keys: set[str] = set()
    for raw in path.read_text(encoding="utf-8").splitlines():
        if raw.lstrip().startswith("#"):
            continue
        match = _ENV_KEY.match(raw)
        if not match:
            continue
        name, value = match.group(1), _strip_comment(match.group(2)).strip()
        if not value and name not in _ALLOWED_EMPTY_KEYS:
            continue
        keys.add(name)
    return keys


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compose", type=Path, required=True)
    parser.add_argument("--env-file", type=Path, required=True)
    args = parser.parse_args(argv)

    required = compose_required_keys(args.compose)
    provided = env_file_keys(args.env_file)
    missing = sorted(required - provided)
    if missing:
        print(
            f"{args.env_file} does not define required compose variables: "
            + ", ".join(missing)
        )
        return 1
    print(
        f"compose required variables satisfied ({len(required)} keys) by {args.env_file}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
