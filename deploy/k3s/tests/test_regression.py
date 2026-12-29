"""Verify sharding keeps every CI manifest entry and suite-specific environment."""

from collections import Counter
import copy
import os
from pathlib import Path
import shlex
import subprocess
import sys

import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import regression  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]


def manifest():
    return yaml.safe_load((ROOT / ".github/workflows/ci.yml").read_text())


def test_current_manifest_is_partitioned_without_omissions_or_duplicates():
    workflow = manifest()
    plan = regression.regression_plan(workflow, ROOT / "backend")
    for name in regression.SUITES:
        source = next(
            item
            for item in workflow["jobs"]["lint-and-audit"]["steps"]
            if item.get("name") == name
        )
        expected = [
            token
            for token in shlex.split(source["run"].replace("\\\n", ""), comments=True)
            if token.startswith("tests/")
        ]
        actual = []
        for jobs in plan.values():
            for suite, paths, options, variables in jobs:
                if suite == name:
                    actual.extend(paths)
                    assert variables == source["env"]
                    assert "--tb=short" in options
        assert Counter(actual) == Counter(expected)
    assert all(plan.values())
    assert [suite for suite, *_ in plan["api"]][-1] == regression.SUITES[1]
    assert [suite for suite, *_ in plan["services"]][-1] == regression.SUITES[2]


def test_auth_start_error_contract_is_in_ci_and_deploy_api_plan():
    workflow = manifest()
    path = "tests/test_api/test_auth_start_error_contract.py"
    fixed_manifest = [
        token
        for step in workflow["jobs"]["lint-and-audit"]["steps"]
        if step.get("name") == regression.SUITES[0]
        for token in shlex.split(
            step["run"].replace("\\\n", ""), comments=True
        )
        if token.startswith("tests/")
    ]
    assert fixed_manifest.count(path) == 1

    plan = regression.regression_plan(workflow, ROOT / "backend")
    by_shard = {
        shard: [entry for _, paths, _, _ in jobs for entry in paths]
        for shard, jobs in plan.items()
    }
    assert by_shard["api"].count(path) == 1
    assert path not in by_shard["architecture"]
    assert path not in by_shard["services"]


@pytest.mark.parametrize(
    "command",
    [
        "python -m pytest tests/missing.py -v",
        "python -m pytest tests/../pyproject.toml -v",
        "python -m pytest tests/test_api -v",
        "python -m pytest --ignore=tests/core -v",
        "python -m pytest -v; true",
        "python -m pytest tests/test_api/test_health.py --new-unhandled-flag",
        "bash -c 'python -m pytest'",
    ],
)
def test_unrecognized_or_missing_test_arguments_fail_closed(command):
    workflow = manifest()
    source = next(
        step
        for step in workflow["jobs"]["lint-and-audit"]["steps"]
        if step.get("name") == regression.SUITES[0]
    )
    source["run"] = command
    with pytest.raises(ValueError):
        regression.regression_plan(workflow, ROOT / "backend")


def test_missing_boundary_suite_is_rejected():
    workflow = copy.deepcopy(manifest())
    workflow["jobs"]["lint-and-audit"]["steps"] = [
        step
        for step in workflow["jobs"]["lint-and-audit"]["steps"]
        if step.get("name") != regression.SUITES[1]
    ]
    with pytest.raises(ValueError, match="Missing CI"):
        regression.regression_plan(workflow, ROOT / "backend")


def test_new_manifest_files_are_automatically_assigned_to_services(tmp_path):
    backend = tmp_path / "backend"
    backend.mkdir()
    path = backend / "tests/new_area/test_added.py"
    path.parent.mkdir(parents=True)
    path.write_text("def test_added(): pass\n")
    steps = [
        {"name": name, "run": "python -m pytest tests/new_area/test_added.py -v"}
        for name in regression.SUITES
    ]
    workflow = {"jobs": {"lint-and-audit": {"steps": steps}}}
    plan = regression.regression_plan(workflow, backend)
    assert plan["services"][0][1] == ["tests/new_area/test_added.py"]


def test_default_cli_uses_source_checkout_manifest_separate_from_tools(
    tmp_path, monkeypatch
):
    backend = tmp_path / "release-source/backend"
    backend.mkdir(parents=True)
    workflows = tmp_path / "release-source/.github/workflows"
    workflows.mkdir(parents=True)
    (workflows / "ci.yml").write_text(yaml.safe_dump(manifest()))
    seen = []
    monkeypatch.setattr(
        regression,
        "regression_plan",
        lambda workflow, source: seen.append(source) or {"api": []},
    )
    monkeypatch.chdir(backend)
    regression.main(["--shard", "api", "--dry-run"])
    assert seen == [backend]


def test_runner_preserves_boundary_options_env_and_fails_on_test_failure(
    monkeypatch, tmp_path
):
    monkeypatch.setenv("RUNNER_TEMP", str(tmp_path))
    calls = []

    def run(command, **kwargs):
        calls.append((command, kwargs))
        if "--run-integration" in command:
            raise subprocess.CalledProcessError(1, command)

    monkeypatch.setattr(regression.subprocess, "run", run)
    with pytest.raises(subprocess.CalledProcessError):
        regression.main(
            [
                "--shard",
                "api",
                "--workflow",
                str(ROOT / ".github/workflows/ci.yml"),
            ]
        )
    assert len(calls) == 2
    for command, options in calls:
        assert command[:3] == [sys.executable, "-m", "pytest"]
        assert options["cwd"] == ROOT / "backend"
        assert options["check"] is True
        assert options["env"]["APP_ENV"] == "test"
        assert options["env"]["PATH"] == os.environ["PATH"]
        assert options["env"]["STAGING_STORAGE_DIR"].startswith(str(tmp_path))
    assert calls[-1][1]["env"]["OCR_ENABLED"] == "false"
