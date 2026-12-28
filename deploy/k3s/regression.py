"""Run a complete partition of the release revision's CI regression manifest."""

import argparse
import os
from pathlib import Path
import shlex
import subprocess
import sys

import yaml

SHARDS = ("architecture", "api", "services")
SUITES = (
    "Static architecture & non-GPU regression tests",
    "Mocked readiness boundary regression",
    "Cloud OCR profile boundary regression",
)


def shard_for(path):
    area = Path(path).parts[1]
    if area == "architecture":
        return "architecture"
    if area in {"test_api", "test_features"}:
        return "api"
    return "services"


def regression_plan(workflow, backend):
    steps = {
        step.get("name"): step for step in workflow["jobs"]["lint-and-audit"]["steps"]
    }
    plan = {shard: [] for shard in SHARDS}
    for name in SUITES:
        step = steps.get(name)
        if not step or not step.get("run"):
            raise ValueError(f"Missing CI backend regression step: {name}")
        tokens = shlex.split(step["run"].replace("\\\n", ""), comments=True)
        if tokens[:3] != ["python", "-m", "pytest"]:
            raise ValueError(f"Unsupported regression command: {name}")
        paths = []
        options = []
        for token in tokens[3:]:
            if token.startswith("tests/"):
                path_token = token.partition("::")[0]
                path = Path(path_token)
                if (
                    ".." in path.parts
                    or path.suffix != ".py"
                    or not (backend / path).is_file()
                ):
                    raise ValueError(f"Regression file is missing or unsafe: {token}")
                paths.append(token)
            elif token in {"-v", "-q", "--tb=short", "--run-integration"}:
                options.append(token)
            elif token != "2>&1":
                raise ValueError(f"Unsupported regression argument in {name}")
        if not paths:
            raise ValueError(f"Empty regression manifest: {name}")
        dedicated_shard = {SUITES[1]: "api", SUITES[2]: "services"}.get(name)
        for shard in SHARDS:
            if dedicated_shard:
                selected = paths if shard == dedicated_shard else []
            else:
                selected = [path for path in paths if shard_for(path) == shard]
            if selected:
                plan[shard].append((name, selected, options, step.get("env", {})))
    return plan


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--shard", choices=SHARDS, required=True)
    parser.add_argument(
        "--workflow", type=Path, default=Path("../.github/workflows/ci.yml")
    )
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)
    backend = args.workflow.resolve().parents[2] / "backend"
    try:
        plan = regression_plan(yaml.safe_load(args.workflow.read_text()), backend)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f"Invalid regression manifest: {error}\n")
    for name, paths, options, variables in plan[args.shard]:
        print(f"{args.shard}: {name} ({len(paths)} files)", flush=True)
        if not args.dry_run:
            env = {
                **os.environ,
                **{key: str(value) for key, value in variables.items()},
            }
            for key, value in env.items():
                env[key] = value.replace(
                    "$" + "{{ runner.temp }}", os.environ["RUNNER_TEMP"]
                )
            subprocess.run(
                [sys.executable, "-m", "pytest", *paths, *options],
                cwd=backend,
                env=env,
                check=True,
            )


if __name__ == "__main__":
    main()
