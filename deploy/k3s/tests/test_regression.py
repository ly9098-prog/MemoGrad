"""Verify sharding keeps every CI manifest entry and suite-specific environment."""

import ast
import copy
import os
import shlex
import subprocess
import sys
from collections import Counter
from pathlib import Path

import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import regression  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]

# Every test that actually exercises the review-scheduling modules must be
# visible to the release gate. Detection follows real imports and dynamic
# module references rather than file names, so unrelated "review" tests (OCR
# result review, formula rules) and unused ``# noqa: F401`` model-registration
# imports are not pulled into the manifest.
REVIEW_SCHEDULING_MODULES = (
    "review_scheduler",
    "review_session_persistence",
    "review_interval_policy",
    "review_exam_planning",
    "review_variants",
    "review_local_locks",
)
REVIEW_SCHEDULING_FILES = {f"{module}.py" for module in REVIEW_SCHEDULING_MODULES}


def _is_review_scheduling_module(name: str) -> bool:
    if name != "app" and not name.startswith("app."):
        return False
    return any(
        segment in REVIEW_SCHEDULING_MODULES for segment in name.split(".")
    )


def _import_targets(tree: ast.AST) -> dict[str, str]:
    """Map every imported local name to the dotted path it resolves to."""
    targets = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.asname:
                    targets[alias.asname] = alias.name
                else:
                    root = alias.name.split(".")[0]
                    targets[root] = root
        elif isinstance(node, ast.ImportFrom):
            module = node.module or ""
            for alias in node.names:
                if alias.name == "*":
                    continue
                targets[alias.asname or alias.name] = (
                    f"{module}.{alias.name}" if module else alias.name
                )
    return targets


def _attribute_dotted_path(node: ast.Attribute, targets: dict[str, str]) -> str | None:
    parts = []
    current: ast.AST = node
    while isinstance(current, ast.Attribute):
        parts.append(current.attr)
        current = current.value
    if not isinstance(current, ast.Name):
        return None
    base = targets.get(current.id)
    if base is None:
        return None
    return ".".join([base, *reversed(parts)])


def _docstring_nodes(tree: ast.AST) -> set[int]:
    nodes = set()
    owners = (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
    for node in ast.walk(tree):
        if not isinstance(node, owners) or not node.body:
            continue
        value = node.body[0]
        if (
            isinstance(value, ast.Expr)
            and isinstance(value.value, ast.Constant)
            and isinstance(value.value.value, str)
        ):
            nodes.add(id(value.value))
    return nodes


def review_scheduling_references(source: str) -> set[str]:
    """Return review-scheduling references actually used by a test module.

    Direct ``import``/``from`` imports count only when the imported binding is
    referenced elsewhere in the module. Indirect calls through an imported
    module or package attribute (``from app.api.v1 import review`` followed by
    ``review.review_scheduler``) are resolved to their full dotted path.
    Dynamic references are recognized from full dotted module path literals
    (``patch(...)``, ``import_module(...)``, ``setattr(...)``) and from paths
    naming a review-scheduling module file.
    """
    tree = ast.parse(source)
    bindings = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if _is_review_scheduling_module(alias.name):
                    bindings[alias.asname or alias.name.split(".")[0]] = alias.name
        elif isinstance(node, ast.ImportFrom):
            module = node.module or ""
            for alias in node.names:
                if alias.name == "*":
                    if _is_review_scheduling_module(module):
                        bindings["*"] = module
                    continue
                target = f"{module}.{alias.name}" if module else alias.name
                if _is_review_scheduling_module(module) or _is_review_scheduling_module(
                    target
                ):
                    bindings[alias.asname or alias.name] = target
    used = {
        node.id
        for node in ast.walk(tree)
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Load)
    }
    references = {
        target for local, target in bindings.items() if local == "*" or local in used
    }
    import_targets = _import_targets(tree)
    for node in ast.walk(tree):
        if not isinstance(node, ast.Attribute):
            continue
        dotted = _attribute_dotted_path(node, import_targets)
        if dotted and _is_review_scheduling_module(dotted):
            references.add(dotted)
    docstrings = _docstring_nodes(tree)
    for node in ast.walk(tree):
        if (
            not isinstance(node, ast.Constant)
            or not isinstance(node.value, str)
            or id(node) in docstrings
        ):
            continue
        candidate = node.value.strip()
        if _is_review_scheduling_module(candidate) or (
            Path(candidate).name in REVIEW_SCHEDULING_FILES
        ):
            references.add(candidate)
    return references


def review_scheduling_test_files() -> list[str]:
    tests_root = ROOT / "backend" / "tests"
    discovered = []
    for path in sorted(tests_root.rglob("test_*.py")):
        if review_scheduling_references(
            path.read_text(encoding="utf-8", errors="ignore")
        ):
            discovered.append(path.relative_to(ROOT / "backend").as_posix())
    return discovered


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


def _assert_review_scheduling_manifest(plan, review_tests):
    entries = [
        (shard, name, path, path.partition("::")[0], variables)
        for shard, jobs in plan.items()
        for name, paths, _, variables in jobs
        for path in paths
    ]
    assert entries
    scheduled = Counter(file_path for _, _, _, file_path, _ in entries)

    # The scan must keep finding the suites it is meant to protect.
    assert "tests/test_api/test_review_master_api.py" in review_tests
    assert "tests/test_services/test_e2e_review_flow.py" in review_tests
    assert "tests/test_services/test_knowledge_graph.py" in review_tests
    assert "tests/test_services/test_wrong_question_service.py" in review_tests
    assert "tests/test_services/test_review_scheduler_service.py" in review_tests
    # Importing ReviewSchedule with noqa only registers the table; these tests
    # do not exercise review-scheduling behavior and must stay out of the scan.
    assert "tests/test_services/test_import_to_practice_e2e.py" not in review_tests
    assert len(review_tests) >= 26

    partial_entries = [
        raw_path
        for _, _, raw_path, file_path, _ in entries
        if file_path in review_tests and raw_path != file_path
    ]
    assert partial_entries == [], (
        "Review scheduling manifest entries must be complete test file paths, "
        f"not node ids: {partial_entries}"
    )

    missing = [path for path in review_tests if path not in scheduled]
    assert missing == [], (
        "Review scheduling tests are missing from the CI/Deploy manifest: "
        f"{missing}"
    )
    duplicated = [path for path in review_tests if scheduled[path] != 1]
    assert duplicated == [], (
        "Review scheduling tests must be scheduled exactly once: " f"{duplicated}"
    )
    for shard, name, raw_path, file_path, variables in entries:
        if file_path not in review_tests:
            continue
        assert raw_path == file_path, (name, raw_path, file_path)
        assert shard == regression.shard_for(file_path), (shard, file_path)
        assert variables.get("REVIEW_TEST_REQUIRE_POSTGRES") == "1", (name, file_path)
        assert variables.get("REVIEW_TEST_POSTGRES_URL"), (name, file_path)


def test_review_scheduling_tests_are_partitioned_into_the_manifest():
    """Review scheduling tests cannot silently stay outside the release gate."""
    plan = regression.regression_plan(manifest(), ROOT / "backend")
    _assert_review_scheduling_manifest(plan, review_scheduling_test_files())


def test_review_manifest_rejects_node_id_subset_instead_of_full_path():
    plan = copy.deepcopy(regression.regression_plan(manifest(), ROOT / "backend"))
    target = "tests/test_services/test_review_scheduler.py"
    replaced = 0
    for _, jobs in plan.items():
        for _, paths, _, _ in jobs:
            if target in paths:
                paths[paths.index(target)] = f"{target}::test_one"
                replaced += 1
    assert replaced == 1
    with pytest.raises(AssertionError, match="complete test file paths"):
        _assert_review_scheduling_manifest(plan, review_scheduling_test_files())


@pytest.mark.parametrize(
    ("module", "expected"),
    [
        (
            "import app.services.review_scheduler as scheduler\n"
            "scheduler.get_today_review()\n",
            True,
        ),
        (
            "from app.services import review_scheduler\n"
            "review_scheduler.get_today_review()\n",
            True,
        ),
        (
            "def test_import_contract():\n"
            "    from app.services import review_exam_planning\n"
            "    assert review_exam_planning\n",
            True,
        ),
        (
            "from app.services.review_interval_policy import next_interval\n"
            "next_interval(1, True)\n",
            True,
        ),
        (
            "from app.models.review_scheduler import ReviewSchedule\n"
            "ReviewSchedule(user_id=1)\n",
            True,
        ),
        (
            "from unittest.mock import patch\n"
            "patch('app.services.review_scheduler.load_revision_views')\n",
            True,
        ),
        (
            "from app.api.v1 import review\n"
            "review.review_scheduler.get_today_review()\n",
            True,
        ),
        (
            "from app.api.v1 import review as review_api\n"
            "review_api.review_scheduler.get_today_review()\n",
            True,
        ),
        (
            "import app.api.v1.review\n"
            "app.api.v1.review.review_scheduler.get_today_review()\n",
            True,
        ),
        (
            "from app.api.v1.review import review_scheduler\n"
            "review_scheduler.get_today_review()\n",
            True,
        ),
        (
            "import importlib\n"
            "importlib.import_module('app.services.review_variants')\n",
            True,
        ),
        (
            "from pathlib import Path\n"
            "Path('app/services/review_local_locks.py').read_text()\n",
            True,
        ),
        (
            "from app.models.review_scheduler import ReviewSchedule  # noqa: F401\n",
            False,
        ),
        ("from app.services import review_service\nreview_service.run()\n", False),
        (
            "from app.services.ai.analysis_result_review import parse\nparse()\n",
            False,
        ),
        (
            "def test_contract(source):\n"
            "    assert 'review_scheduler' not in source\n",
            False,
        ),
        (
            "def test_contract(monkeypatch, hub):\n"
            "    monkeypatch.setattr(hub, 'review_scheduler', object())\n",
            False,
        ),
        (
            "from app.api.v1 import review\n"
            "review.get_today_review()\n",
            False,
        ),
        (
            "from app.api.v1 import review\n"
            "hub.review_scheduler.get_today_review()\n",
            False,
        ),
        (
            "from app.services import review_service\n"
            "review_service.run()\n",
            False,
        ),
        ('"""app.services.review_scheduler"""\n', False),
    ],
)
def test_review_scheduling_reference_detection(module, expected):
    assert bool(review_scheduling_references(module)) is expected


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
