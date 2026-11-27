#!/usr/bin/env python3
"""Inspect final HTTP paths through FastAPI's public OpenAPI interface."""

import argparse
import json
import sys


def collect_routes(application, contains: str = "") -> list[str]:
    return sorted(path for path in application.openapi()["paths"] if contains in path)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--contains", default="")
    args = parser.parse_args()
    try:
        from app.main import app

        paths = collect_routes(app, args.contains)
    except Exception as error:
        print(f"Route inspection failed: {type(error).__name__}", file=sys.stderr)
        return 1
    print(json.dumps(paths, ensure_ascii=False, indent=2))
    return 0 if paths else 1


if __name__ == "__main__":
    raise SystemExit(main())
