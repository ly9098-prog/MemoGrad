"""Workflow wiring and executable shell contracts, using only local subprocesses."""

import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[3]
DEPLOY = yaml.load(
    (ROOT / ".github/workflows/deploy.yml").read_text(), Loader=yaml.BaseLoader
)
PUBLISH = yaml.load(
    (ROOT / ".github/workflows/publish-images.yml").read_text(), Loader=yaml.BaseLoader
)
REVISION = "c" * 40
FIXED_CLOCK = "unset EPOCHSECONDS\nEPOCHSECONDS=100000\n"
sys.path.insert(0, str(ROOT / "deploy/k3s"))
import deploy_gateway  # noqa: E402


def step(workflow, job, name):
    return next(s for s in workflow["jobs"][job]["steps"] if s.get("name") == name)


def run(script, tmp_path, extra=None, args=()):
    script = 'python() { python3 "$@"; }\n' + script
    env = {**os.environ, "GITHUB_OUTPUT": str(tmp_path / "outputs"), **(extra or {})}
    return subprocess.run(
        ["bash", "-s", "--", *args],
        input=script,
        text=True,
        capture_output=True,
        cwd=tmp_path,
        env=env,
        timeout=10,
    )


def executable(path, source):
    path.write_text("#!/usr/bin/python3\n" + source)
    path.chmod(0o700)


def transport():
    return step(
        DEPLOY, "deploy", "Upload private package and monitor detached release"
    )["run"]


def remote_scripts():
    return re.findall(r"<<'REMOTE'[^\n]*\n(.*?)^REMOTE$", transport(), re.M | re.S)


def test_manual_only_main_and_tested_revision_dependency_chain():
    assert set(DEPLOY["on"]) == {"workflow_dispatch"}
    assert DEPLOY["on"]["workflow_dispatch"]["inputs"]["tag"]["required"] == "true"
    assert DEPLOY["concurrency"] == {
        "group": "production-k3s",
        "cancel-in-progress": "false",
    }
    jobs = DEPLOY["jobs"]
    assert jobs["resolve"]["if"] == "github.ref == 'refs/heads/main'"
    assert jobs["deploy"]["if"] == "github.ref == 'refs/heads/main'"
    assert jobs["test"]["needs"] == "resolve"
    assert jobs["publish"]["needs"] == "resolve"
    assert set(jobs["promote"]["needs"]) == {"resolve", "test", "tooling", "publish"}
    assert set(jobs["deploy"]["needs"]) == {
        "resolve",
        "test",
        "tooling",
        "publish",
        "promote",
    }
    assert jobs["test"]["strategy"]["matrix"]["shard"] == [
        "architecture",
        "api",
        "services",
    ]
    assert jobs["test"]["strategy"]["fail-fast"] == "false"
    assert jobs["test"]["steps"][0]["with"]["path"] == "release-source"
    assert (
        jobs["test"]["defaults"]["run"]["working-directory"] == "release-source/backend"
    )
    assert (
        jobs["test"]["steps"][0]["with"]["ref"]
        == "${{ needs.resolve.outputs.revision }}"
    )
    call = jobs["publish"]
    assert call["uses"] == "./.github/workflows/publish-images.yml"
    assert call["with"]["source_revision"] == "${{ needs.resolve.outputs.revision }}"
    assert call["with"]["require_origins"] == "true"
    assert call["with"]["candidate_only"] == "true"
    assert jobs["deploy"]["environment"] == "production"
    run_tests = step(DEPLOY, "test", "Run backend regression tests")
    assert run_tests["env"] == {
        "APP_ENV": "test",
        "DEPLOYMENT_PROFILE": "local_import",
        "DATABASE_URL": "sqlite+aiosqlite:///:memory:",
        "REDIS_URL": "",
        "SENTRY_DSN": "",
        "STAGING_STORAGE_DIR": "${{ runner.temp }}/deploy-staging",
        "REGRESSION_SHARD": "${{ matrix.shard }}",
        "REVIEW_TEST_POSTGRES_URL": "postgresql+asyncpg://postgres:review-test-only@127.0.0.1:5432/test_review_ci",
        "REVIEW_TEST_REQUIRE_POSTGRES": "1",
    }
    postgres = jobs["test"]["services"]["postgres"]
    assert postgres["image"] == "pgvector/pgvector:pg15"
    assert postgres["env"]["POSTGRES_DB"] == "test_review_ci"
    assert (
        '../../release-tools/deploy/k3s/regression.py --shard "$REGRESSION_SHARD"'
        in run_tests["run"]
    )
    assert "deploy/k3s/tests" in step(DEPLOY, "tooling", "Test K3s tools")["run"]
    assert jobs["deploy"]["steps"][0]["with"]["ref"] == "${{ github.sha }}"
    assert DEPLOY["permissions"] == PUBLISH["permissions"] == {}
    assert jobs["test"]["permissions"] == {"contents": "read"}
    assert jobs["deploy"]["permissions"] == {"contents": "read", "packages": "read"}
    assert jobs["promote"]["permissions"] == {"contents": "read", "packages": "write"}
    setup_python = next(
        item
        for item in jobs["test"]["steps"]
        if item.get("uses", "").startswith("actions/setup-python@")
    )
    assert setup_python["with"]["cache"] == "pip"
    assert "backend/requirements*.txt" in setup_python["with"]["cache-dependency-path"]
    assert "backend/pyproject.toml" in setup_python["with"]["cache-dependency-path"]


def test_reusable_publish_compatibility_and_digest_outputs():
    assert set(PUBLISH["on"]) == {"release", "workflow_dispatch", "workflow_call"}
    assert (
        PUBLISH["on"]["workflow_call"]["inputs"]["source_revision"]["required"]
        == "true"
    )
    assert set(PUBLISH["on"]["workflow_call"]["outputs"]) == {
        "backend_image",
        "frontend_image",
        "revision",
    }
    jobs = PUBLISH["jobs"]
    assert set(jobs["images"]["needs"]) == {"prepare", "publish"}
    build = step(PUBLISH, "publish", "Build and push image")
    assert build["with"]["platforms"] == "linux/amd64"
    assert build["with"]["provenance"] == "mode=max"
    assert {m["role"] for m in jobs["publish"]["strategy"]["matrix"]["include"]} == {
        "backend",
        "frontend",
    }
    assert (
        jobs["publish"]["steps"][0]["with"]["ref"]
        == "${{ needs.prepare.outputs.revision }}"
    )
    labels = step(PUBLISH, "publish", "Generate image metadata")["with"]["labels"]
    for label, output in (
        ("io.memograd.user-web-origin", "user_web_base_url"),
        ("io.memograd.admin-web-origin", "admin_web_base_url"),
        ("org.opencontainers.image.revision", "revision"),
    ):
        assert label + "=${{ needs.prepare.outputs." + output + " }}" in labels
    upload = next(
        s
        for s in jobs["publish"]["steps"]
        if s.get("uses", "").startswith("actions/upload-artifact@")
    )
    assert upload["with"]["name"] == "image-digest-${{ matrix.role }}"
    assert upload["with"]["if-no-files-found"] == "error"
    assert jobs["prepare"]["permissions"] == {"contents": "read"}
    assert jobs["publish"]["permissions"] == {"contents": "read", "packages": "write"}
    assert (
        PUBLISH["on"]["workflow_call"]["inputs"]["candidate_only"]["default"] == "false"
    )
    assert build["if"] == "steps.reuse.outputs.digest == ''"
    assert build["with"]["tags"] == (
        "${{ inputs.candidate_only && steps.source.outputs.candidate_ref || steps.metadata.outputs.tags }}"
    )
    assert (
        step(PUBLISH, "publish", "Reuse matching release digest")["if"]
        == "inputs.candidate_only"
    )
    assert step(DEPLOY, "promote", "Promote tested image")["run"].strip() == (
        "python3 deploy/k3s/release_images.py promote"
    )


def _resolve_compose_default(expression, environment):
    match = re.fullmatch(r"\$\{([A-Z_][A-Z0-9_]*):-(.*)\}", expression)
    assert match, expression
    name, default = match.groups()
    return environment.get(name) or default


def test_github_backend_builds_use_official_pypi_while_local_default_stays_aliyun():
    backend = next(
        item
        for item in PUBLISH["jobs"]["publish"]["strategy"]["matrix"]["include"]
        if item["role"] == "backend"
    )
    assert backend["dockerfile"] == "./backend/docker/Dockerfile"
    assert "INSTALL_OCR=false" in backend["build_args"]
    assert "PIP_INDEX_URL=https://pypi.org/simple/" in backend["build_args"]

    ci = yaml.safe_load((ROOT / ".github/workflows/ci.yml").read_text())
    env_step = step(ci, "docker-build", "Create CI env file for docker compose")
    heredoc = re.search(
        r"cat > backend/\.env\.ci << 'CIEOF'\n(.*?)\nCIEOF",
        env_step["run"],
        re.S,
    )
    assert heredoc
    ci_env = dict(
        line.split("=", 1)
        for line in heredoc.group(1).splitlines()
        if line and not line.startswith("#")
    )
    assert ci_env["PIP_INDEX_URL"] == "https://pypi.org/simple/"

    build_step = step(ci, "docker-build", "Build app Docker image")
    assert build_step["timeout-minutes"] == 90
    assert (
        "docker compose --progress=plain -f deploy/docker-compose.prod.yml "
        "--env-file backend/.env.ci build app" in build_step["run"]
    )

    compose = yaml.safe_load((ROOT / "deploy/docker-compose.prod.yml").read_text())
    for role in ("app", "scheduler", "worker"):
        args = compose["services"][role]["build"]["args"]
        assert args["INSTALL_OCR"] == "false"
        expression = args["PIP_INDEX_URL"]
        assert (
            _resolve_compose_default(expression, {})
            == "https://mirrors.aliyun.com/pypi/simple/"
        )
        assert (
            _resolve_compose_default(expression, ci_env) == "https://pypi.org/simple/"
        )


def test_release_tag_writers_share_a_lock_and_deploy_leaves_floating_tags_alone():
    promote = DEPLOY["jobs"]["promote"]["concurrency"]
    publish = PUBLISH["jobs"]["publish"]["concurrency"]
    assert promote["group"] == "release-images-${{ matrix.package }}"
    assert "format('release-images-{0}', matrix.package)" in publish["group"]
    assert "inputs.candidate_only" in publish["group"]
    assert "github.run_id, github.run_attempt, matrix.package" in publish["group"]
    assert promote["cancel-in-progress"] == publish["cancel-in-progress"] == "false"
    metadata = step(DEPLOY, "promote", "Generate tested image tags")["with"]
    assert "{{major}}" not in metadata["tags"]
    assert "{{minor}}" not in metadata["tags"]
    assert "latest=false" in metadata["flavor"]
    assert "type=raw,value=sha-" in metadata["tags"]
    assert "pattern={{version}}" in metadata["tags"]


@pytest.mark.parametrize(
    "tag,valid",
    [
        ("v1.2.3", True),
        ("v0.0.0", True),
        ("v1.2.3-rc.1+build.2", True),
        ("v1.2.3-alpha.01a", True),
        ("v01.2.3", False),
        ("v1.2.3-01", False),
        ("v1.2", False),
        ("v1.2.3;exit 0", False),
        ("v1.2.3\n", False),
        ("v1.2.3-rc..1", False),
    ],
)
def test_semver_validation_is_full_and_consistent(tmp_path, tag, valid):
    for script in (
        step(DEPLOY, "resolve", "Resolve tested release on main")["run"],
        step(PUBLISH, "prepare", "Resolve release metadata")["run"],
    ):
        pattern = re.search(r"semver='([^']+)'", script).group(1)
        checked = run(
            "pattern='" + pattern + '\'\n[[ "$TAG" =~ $pattern ]]',
            tmp_path,
            {"TAG": tag},
        )
        assert (checked.returncode == 0) is valid


@pytest.mark.parametrize(
    "user,admin,required,valid",
    [
        ("", "", "false", True),
        ("", "", "true", False),
        ("https://web.test/", "https://admin.test", "true", True),
        ("https://web.test", "", "false", False),
        ("http://web.test", "https://admin.test", "true", False),
        ("https://web.test/a", "https://admin.test", "true", False),
        ("https://web.test?x=1", "https://admin.test", "true", False),
        ("https://user:pass@web.test", "https://admin.test", "true", False),
        ("https://web.test\nINJECTED=true", "https://admin.test", "true", False),
        ("https://web.test:99999", "https://admin.test", "true", False),
        ("https://web.test/$(id)", "https://admin.test", "true", False),
    ],
)
def test_frontend_origins_before_build(tmp_path, user, admin, required, valid):
    script = step(PUBLISH, "prepare", "Validate frontend build origins")["run"]
    checked = run(
        script,
        tmp_path,
        {"USER_ORIGIN": user, "ADMIN_ORIGIN": admin, "REQUIRE_ORIGINS": required},
    )
    assert (checked.returncode == 0) is valid
    if valid:
        assert (tmp_path / "outputs").read_text() == (
            f"user_web_base_url={user.rstrip('/')}\nadmin_web_base_url={admin.rstrip('/')}\n"
        )


def test_tag_move_is_rejected_before_build(tmp_path):
    executable(
        tmp_path / "git",
        "import sys\nprint('a' * 40) if sys.argv[1] == 'rev-parse' else None\n",
    )
    checked = run(
        step(PUBLISH, "prepare", "Resolve immutable tag commit")["run"],
        tmp_path,
        {
            "PATH": str(tmp_path) + os.pathsep + os.environ["PATH"],
            "TAG": "v1.2.3",
            "EXPECTED_REVISION": REVISION,
        },
    )
    assert checked.returncode != 0
    assert "tag moved" in checked.stdout
    assert not (tmp_path / "outputs").exists()


@pytest.mark.parametrize(
    "workflow,job,step_name,tag_variable",
    [
        (PUBLISH, "prepare", "Resolve immutable tag commit", "TAG"),
        (DEPLOY, "resolve", "Resolve tested release on main", "INPUT_TAG"),
    ],
)
def test_annotated_release_tag_replaces_checkout_dereferenced_tag(
    tmp_path, workflow, job, step_name, tag_variable
):
    remote = tmp_path / "remote.git"
    source = tmp_path / "source"
    checkout = tmp_path / "checkout"
    identity = {
        "GIT_AUTHOR_NAME": "Test",
        "GIT_AUTHOR_EMAIL": "test@example.com",
        "GIT_COMMITTER_NAME": "Test",
        "GIT_COMMITTER_EMAIL": "test@example.com",
    }
    subprocess.run(
        ["git", "init", "--bare", "--initial-branch=main", str(remote)],
        check=True,
        capture_output=True,
    )
    subprocess.run(
        ["git", "init", "--initial-branch=main", str(source)],
        check=True,
        capture_output=True,
    )
    (source / "release.txt").write_text("release\n")
    git_env = {**os.environ, **identity}
    for command in (
        ["git", "add", "release.txt"],
        ["git", "commit", "-m", "release"],
        ["git", "tag", "-a", "v1.2.3", "-m", "MemoGrad v1.2.3"],
        ["git", "remote", "add", "origin", str(remote)],
        ["git", "push", "origin", "main", "--tags"],
    ):
        subprocess.run(
            command, cwd=source, env=git_env, check=True, capture_output=True
        )
    revision = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], cwd=source, text=True
    ).strip()
    subprocess.run(
        ["git", "clone", "--no-tags", str(remote), str(checkout)],
        check=True,
        capture_output=True,
    )
    subprocess.run(
        ["git", "tag", "v1.2.3", "HEAD"],
        cwd=checkout,
        check=True,
        capture_output=True,
    )
    environment = {tag_variable: "v1.2.3"}
    if workflow is PUBLISH:
        environment["EXPECTED_REVISION"] = revision
    checked = run(
        step(workflow, job, step_name)["run"],
        checkout,
        environment,
    )
    assert checked.returncode == 0, checked.stdout + checked.stderr
    assert f"revision={revision}" in (checkout / "outputs").read_text()


@pytest.mark.parametrize("ancestor", [True, False])
def test_tag_must_be_on_main_before_tests(tmp_path, ancestor):
    executable(
        tmp_path / "git",
        "import sys\n"
        "if sys.argv[1] == 'rev-parse': print('c' * 40)\n"
        f"if sys.argv[1] == 'merge-base': sys.exit({0 if ancestor else 1})\n",
    )
    checked = run(
        step(DEPLOY, "resolve", "Resolve tested release on main")["run"],
        tmp_path,
        {
            "PATH": str(tmp_path) + os.pathsep + os.environ["PATH"],
            "INPUT_TAG": "v1.2.3",
        },
    )
    assert (checked.returncode == 0) is ancestor


@pytest.mark.parametrize(
    "role,revision,digest,valid",
    [
        ("backend", REVISION, "a" * 64, True),
        ("frontend", "d" * 40, "a" * 64, False),
        ("backend", REVISION, "latest", False),
    ],
)
def test_digest_metadata_aggregation(tmp_path, role, revision, digest, valid):
    directory = tmp_path / "image-metadata"
    directory.mkdir()
    for name, package in (("backend", "backend"), ("frontend", "admin")):
        data = {
            "image": f"ghcr.io/test/postgraduate-exam-ai-{package}@sha256:" + "a" * 64,
            "revision": REVISION,
        }
        if name == role:
            data.update(
                revision=revision,
                image=data["image"].split("@sha256:")[0] + "@sha256:" + digest,
            )
        (directory / f"{name}.json").write_text(json.dumps(data))
    checked = run(
        step(PUBLISH, "images", "Verify image metadata")["run"],
        tmp_path,
        {"EXPECTED_REVISION": REVISION, "OWNER": "Test"},
    )
    assert (checked.returncode == 0) is valid


def test_transport_and_auth_are_bounded_and_do_not_forward_registry_auth():
    script = transport()
    package = step(DEPLOY, "deploy", "Package immutable OCI images on the runner")[
        "run"
    ]
    assert "--password-stdin" in package and "REGISTRY_AUTH_FILE" in package
    assert "chmod 0600" in package
    assert "REGISTRY_TOKEN" not in script and "REGISTRY_AUTH_FILE" not in script
    assert "DEPLOY_KNOWN_HOSTS" in script and "StrictHostKeyChecking=yes" in script
    assert "ssh-keygen -F" in script and "-F /dev/null" in script
    assert "ssh-keyscan" not in script and "StrictHostKeyChecking=no" not in script
    assert "sudo" not in script and "scp" not in script
    assert '"upload $RELEASE_ID"' in script
    assert '"start $RELEASE_ID"' in script
    assert '"status $RELEASE_ID"' in script
    assert "SECONDS + 3900" in script and 'sleep "$pause"' in script
    assert '--stall-seconds 120 --budget-seconds "$upload_limit"' in script
    assert 'timeout --signal=TERM --kill-after=15s "${upload_limit}s"' in script
    assert 'python3 deploy/k3s/upload_release.py "${upload_args[@]}" -- \\' in script
    assert (
        "journalctl" not in script
        and "docker compose" not in script
        and "kubectl" not in script
    )
    assert "$package/release.py" not in script and "ops.sh" not in script


def test_offline_budget_covers_slow_v563_upload_and_detached_monitor(tmp_path):
    job = DEPLOY["jobs"]["deploy"]
    checkout = step(DEPLOY, "deploy", "Check out current release tooling")
    package = step(DEPLOY, "deploy", "Package immutable OCI images on the runner")
    env_file = tmp_path / "env"
    deadline = next(
        line for line in package["run"].splitlines() if "UPLOAD_DEADLINE=" in line
    )
    checked = run(FIXED_CLOCK + deadline, tmp_path, {"GITHUB_ENV": str(env_file)})
    assert checked.returncode == 0
    shared_seconds = int(env_file.read_text().split("=")[1]) - 100_000
    job_seconds = int(job["timeout-minutes"]) * 60
    assert job_seconds <= 6 * 3600
    checkout_seconds = int(checkout["timeout-minutes"]) * 60
    assert checkout_seconds + shared_seconds + 3900 + 300 <= job_seconds
    assert int(package["timeout-minutes"]) * 60 < shared_seconds
    assert 38 + 406_560_435 / 27_000 + 120 < shared_seconds


@pytest.mark.parametrize(
    "budget,exit_code,message",
    [
        (-1, 0, "exhausted upload budget"),
        (16000, 124, "timed out"),
        (16000, 1, "failed"),
    ],
)
def test_upload_failure_never_queues_release(tmp_path, budget, exit_code, message):
    package = tmp_path / "actions-123-2"
    package.mkdir()
    for name in ("request.json", "backend.oci.tar", "frontend.oci.tar"):
        (package / name).touch()
    executable(tmp_path / "ssh-keygen", "pass\n")
    executable(
        tmp_path / "timeout",
        "import sys\nif sys.argv[-1].startswith('layers '): raise SystemExit(2)\n"
        "with open('calls', 'a') as calls:\n"
        "    print(sys.argv[-1], file=calls)\n"
        f"raise SystemExit({exit_code})\n",
    )
    checked = run(
        FIXED_CLOCK + transport(),
        tmp_path,
        {
            "PATH": str(tmp_path) + os.pathsep + os.environ["PATH"],
            "UPLOAD_DEADLINE": str(100_000 + budget),
            "RUNNER_TEMP": str(tmp_path),
            "DEPLOY_HOST": "host.test",
            "DEPLOY_USER": "memograd-deploy",
            "DEPLOY_KEY": "test-key",
            "DEPLOY_KNOWN_HOSTS": "test-host",
            "IMAGE_TRANSPORT": "offline",
            "RELEASE_ID": "123-2",
        },
    )
    assert checked.returncode == 1 and message in checked.stdout
    calls = tmp_path / "calls"
    if budget < 0:
        assert not calls.exists()
    else:
        assert calls.read_text().splitlines() == ["upload 123-2"]
        assert "start not sent" in checked.stdout


def test_server_preparation_and_maintenance_have_independent_timeouts(
    tmp_path, monkeypatch
):
    (tmp_path / "UPLOADED").touch()
    monkeypatch.setattr(deploy_gateway, "private_root", lambda path: None)
    calls = []
    monkeypatch.setattr(
        deploy_gateway.subprocess, "run", lambda args, **kwargs: calls.append(args)
    )
    deploy_gateway.start(tmp_path, "123-2")
    command = calls[0]
    assert "--property=Type=notify" in command
    assert "--property=NotifyAccess=main" in command
    assert "--property=TimeoutStartSec=1800" in command
    assert "--property=RuntimeMaxSec=1800" in command
    assert "--property=TimeoutStopSec=180" in command


@pytest.mark.parametrize(
    "load,active,sub,result,code,status,started,expected",
    [
        ("not-found", "inactive", "dead", "success", "0", "0", "0", 0),
        ("loaded", "inactive", "dead", "success", "0", "0", "0", 0),
        ("loaded", "activating", "start", "success", "0", "0", "100", 0),
        ("loaded", "active", "running", "success", "0", "0", "100", 0),
        ("loaded", "active", "exited", "success", "1", "0", "100", 10),
        ("loaded", "inactive", "dead", "success", "1", "0", "100", 10),
        ("loaded", "failed", "failed", "exit-code", "1", "1", "100", 20),
        ("loaded", "inactive", "dead", "timeout", "2", "0", "100", 20),
    ],
)
def test_systemd_state_machine_never_accepts_unstarted_unit(
    tmp_path, monkeypatch, load, active, sub, result, code, status, started, expected
):
    state = dict(
        LoadState=load,
        ActiveState=active,
        SubState=sub,
        Result=result,
        ExecMainCode=code,
        ExecMainStatus=status,
        ExecMainStartTimestampMonotonic=started,
    )
    monkeypatch.setattr(
        deploy_gateway.subprocess,
        "run",
        lambda *a, **k: subprocess.CompletedProcess(
            a, 0, "\n".join(f"{key}={value}" for key, value in state.items())
        ),
    )
    (tmp_path / "result.json").write_text(
        json.dumps(
            {
                "status": "succeeded",
                "release_id": "123-2",
                "stage": "complete",
                "new_writers_started": True,
                "recovered": False,
            }
        )
    )
    assert deploy_gateway.status(tmp_path, "123-2") == expected


def test_running_unit_reports_only_public_stage_timings(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(
        deploy_gateway,
        "unit_state",
        lambda _: {
            "LoadState": "loaded",
            "ActiveState": "activating",
            "SubState": "start",
            "ExecMainStartTimestampMonotonic": "100",
        },
    )
    result = {
        "status": "running",
        "release_id": "123-2",
        "stage": "import-and-verify-images",
        "new_writers_started": False,
        "recovered": False,
        "elapsed_seconds": 12,
        "stage_durations": {"preflight": 2, "import-and-verify-images": 10},
        "private_diagnostics": "do-not-publish",
    }
    (tmp_path / "result.json").write_text(json.dumps(result))
    assert deploy_gateway.status(tmp_path, "123-2") == 0
    public = json.loads(capsys.readouterr().out)
    assert public["stage"] == result["stage"]
    assert public["elapsed_seconds"] == 12
    assert public["stage_durations"] == result["stage_durations"]
    assert "private_diagnostics" not in public
    result["release_id"] = "999-2"
    (tmp_path / "result.json").write_text(json.dumps(result))
    with pytest.raises(ValueError):
        deploy_gateway.status(tmp_path, "123-2")
    assert capsys.readouterr().out == ""


@pytest.mark.parametrize(
    "changes",
    [
        {"stage": "private-value-must-not-be-printed"},
        {"elapsed_seconds": True},
        {"elapsed_seconds": -1},
        {"elapsed_seconds": 86401},
        {"stage_durations": {"preflight": 1.5}},
        {"stage_durations": {"preflight": False}},
        {"stage_durations": {"private-value-must-not-be-printed": 1}},
    ],
)
def test_gateway_rejects_invalid_public_stage_timings(tmp_path, changes, capsys):
    data = {
        "status": "running",
        "stage": "preflight",
        "release_id": "123-2",
        "new_writers_started": False,
        "recovered": False,
        "elapsed_seconds": 1,
        "stage_durations": {"preflight": 1},
        **changes,
    }
    (tmp_path / "result.json").write_text(json.dumps(data))
    with pytest.raises(ValueError):
        deploy_gateway.public_result(tmp_path, "123-2")
    assert capsys.readouterr().out == ""


@pytest.mark.parametrize(
    "failed_stage",
    [
        "server-dry-run-and-schema-check",
        "record-release",
        "private-value-must-not-be-printed",
        None,
        [],
        12,
    ],
)
def test_failed_gateway_exposes_only_valid_original_failure_stage(
    tmp_path, monkeypatch, capsys, failed_stage
):
    monkeypatch.setattr(
        deploy_gateway, "unit_state", lambda _: {"ActiveState": "failed"}
    )
    data = {
        "status": "failed",
        "stage": "restore-maintenance-timers",
        "failed_stage": failed_stage,
        "release_id": "123-2",
        "new_writers_started": False,
        "recovered": False,
        "private_diagnostic": "private-value-must-not-be-printed",
    }
    (tmp_path / "result.json").write_text(json.dumps(data))
    if failed_stage in ("server-dry-run-and-schema-check", "record-release"):
        assert deploy_gateway.status(tmp_path, "123-2") == 20
        public = json.loads(capsys.readouterr().out)
        assert public["failed_stage"] == failed_stage
        assert "private_diagnostic" not in public
    else:
        with pytest.raises(ValueError):
            deploy_gateway.status(tmp_path, "123-2")
        assert capsys.readouterr().out == ""


@pytest.mark.parametrize(
    "failed_stage",
    ["backup-with-writers-stopped", "private-value-must-not-be-printed", None, []],
)
def test_reporter_validates_and_displays_original_failure_stage(tmp_path, failed_stage):
    body = transport().split("report_result() {\n", 1)[1].split("\n}\n", 1)[0]
    data = {
        "status": "failed",
        "stage": "restore-maintenance-timers",
        "failed_stage": failed_stage,
        "release_id": "123-2",
        "new_writers_started": False,
        "recovered": True,
    }
    (tmp_path / "result.json").write_text(json.dumps(data))
    checked = run(
        "report_result() {\n" + body + "\n}\nreport_result failed",
        tmp_path,
        {"ssh_dir": str(tmp_path), "RELEASE_ID": "123-2"},
    )
    if failed_stage == "backup-with-writers-stopped":
        assert checked.returncode == 0
        assert "Original failure stage: backup-with-writers-stopped" in checked.stdout
    else:
        assert checked.returncode == 1
        assert (
            "private-value-must-not-be-printed" not in checked.stdout + checked.stderr
        )


def test_queue_start_is_bounded_even_when_ssh_keeps_the_connection_alive(tmp_path):
    script = (
        transport()
        .split("start_started=$SECONDS\n", 1)[1]
        .split("\nreport_result()", 1)[0]
    )
    assert "timeout --signal=TERM --kill-after=5s 30s" in script
    executable(
        tmp_path / "ssh",
        "import signal,time,os\nfrom pathlib import Path\n"
        "signal.signal(signal.SIGTERM,signal.SIG_IGN)\n"
        "Path(os.environ['START_MARKER']).write_text(str(os.getpid()))\n"
        "time.sleep(60)\n",
    )
    checked = run(
        "ssh_options=()\n"
        + script.replace("--kill-after=5s 30s", "--kill-after=0.1s 0.3s"),
        tmp_path,
        {
            "PATH": str(tmp_path) + os.pathsep + os.environ["PATH"],
            "target": "host.test",
            "RELEASE_ID": "123-2",
            "START_MARKER": str(tmp_path / "start.pid"),
        },
    )
    assert checked.returncode == 1
    assert "inspect server status before retrying" in checked.stdout
    process_id = int((tmp_path / "start.pid").read_text())
    deadline = time.monotonic() + 2
    while True:
        try:
            os.kill(process_id, 0)
        except ProcessLookupError:
            break
        assert time.monotonic() < deadline, "Timed-out SSH process is still present"
        time.sleep(0.01)


@pytest.mark.parametrize(
    "timings,valid",
    [
        ({}, True),
        ({"elapsed_seconds": 12, "stage_durations": {"preflight": 12}}, True),
        ({"elapsed_seconds": True}, False),
        ({"elapsed_seconds": -1}, False),
        ({"stage_durations": []}, False),
        ({"stage_durations": {"preflight": 1.5}}, False),
        ({"stage_durations": {"private-value-must-not-be-printed": 1}}, False),
    ],
)
def test_progress_reporter_handles_old_gateway_and_redacts_values(
    tmp_path, timings, valid
):
    body = transport().split("report_result() {\n", 1)[1].split("\n}\n", 1)[0]
    data = {
        "status": "succeeded",
        "stage": "complete",
        "release_id": "123-2",
        "new_writers_started": True,
        "recovered": False,
        "private_diagnostics": "private-value-must-not-be-printed",
        **timings,
    }
    (tmp_path / "result.json").write_text(json.dumps(data))
    summary = tmp_path / "summary.md"
    checked = run(
        "report_result() {\n" + body + "\n}\nreport_result succeeded",
        tmp_path,
        {
            "ssh_dir": str(tmp_path),
            "RELEASE_ID": "123-2",
            "GITHUB_STEP_SUMMARY": str(summary),
        },
    )
    assert (checked.returncode == 0) is valid, checked.stdout + checked.stderr
    assert "private-value-must-not-be-printed" not in checked.stdout + checked.stderr
    if valid and timings:
        assert "preflight: 12s" in summary.read_text()
    else:
        assert not summary.exists()


@pytest.mark.parametrize(
    "host,user",
    [
        ("host;id", "root"),
        ("-oProxyCommand=id", "root"),
        ("host.test", "root;id"),
        ("host.test\n", "root"),
    ],
)
def test_ssh_secret_operands_reject_injection_before_connect(tmp_path, host, user):
    checked = run(
        transport(),
        tmp_path,
        {"DEPLOY_HOST": host, "DEPLOY_USER": user, "RELEASE_ID": "123-2"},
    )
    assert checked.returncode != 0
    assert list(tmp_path.iterdir()) == []


def test_all_shell_and_embedded_remote_scripts_parse(tmp_path):
    scripts = remote_scripts()
    assert scripts == []
    scripts += re.findall(r"<<'WRAPPER'\n(.*?)^WRAPPER$", transport(), re.M | re.S)
    for workflow in (DEPLOY, PUBLISH):
        for job in workflow["jobs"].values():
            scripts += [s["run"] for s in job.get("steps", []) if "run" in s]
    for script in scripts:
        checked = subprocess.run(
            ["bash", "-n"], input=script, text=True, capture_output=True
        )
        assert checked.returncode == 0, checked.stderr
        assert "${{" not in script  # All dynamic shell values arrive via env.


@pytest.mark.parametrize(
    "missing",
    [
        "DEPLOY_HOST",
        "DEPLOY_USER",
        "DEPLOY_KEY",
        "DEPLOY_KNOWN_HOSTS",
        "USER_ORIGIN",
        "ADMIN_ORIGIN",
    ],
)
def test_preflight_names_missing_configuration_without_values(tmp_path, missing):
    values = {
        name: "synthetic-private-value"
        for name in (
            "DEPLOY_HOST",
            "DEPLOY_USER",
            "DEPLOY_KEY",
            "DEPLOY_KNOWN_HOSTS",
            "USER_ORIGIN",
            "ADMIN_ORIGIN",
        )
    }
    values[missing] = ""
    checked = run(
        step(DEPLOY, "resolve", "Preflight production configuration")["run"],
        tmp_path,
        values,
    )
    assert checked.returncode != 0
    assert missing in checked.stdout
    assert "synthetic-private-value" not in checked.stdout + checked.stderr
    assert DEPLOY["jobs"]["resolve"]["environment"] == "production"


@pytest.mark.parametrize(
    "unit_exit,result_status,release_id,expected",
    [
        (10, "succeeded", "123-2", 0),
        (10, "running", "123-2", 1),
        (10, "failed", "123-2", 1),
        (10, "succeeded", "999-2", 1),
        (20, "succeeded", "123-2", 1),
        (0, "running", "123-2", 0),
        (0, "running", "999-2", 1),
    ],
)
@pytest.mark.parametrize("image_transport", ["offline", "offline-full", "registry"])
def test_transport_requires_both_successful_unit_and_successful_matching_result(
    tmp_path, unit_exit, result_status, release_id, expected, image_transport
):
    package_dir = tmp_path / "actions-123-2"
    package_dir.mkdir()
    names = (
        ("request.json", "backend.oci.tar", "frontend.oci.tar")
        if image_transport != "registry"
        else ("request.json",)
    )
    for name in names:
        (package_dir / name).write_text("synthetic upload")
    helper = tmp_path / "deploy/k3s/upload_release.py"
    helper.parent.mkdir(parents=True)
    helper.symlink_to(ROOT / "deploy/k3s/upload_release.py")
    executable(tmp_path / "ssh-keygen", "pass\n")
    executable(tmp_path / "sleep", "pass\n")
    executable(
        tmp_path / "pv",
        "import sys\ncontent = sys.stdin.buffer.read()\n"
        "sys.stdout.buffer.write(content)\n"
        "print('1024', file=sys.stderr, flush=True)\n",
    )
    executable(
        tmp_path / "ssh",
        r"""import json, os, sys, tarfile
from pathlib import Path
with open(os.environ['CALLS'], 'a') as log:
    log.write(json.dumps(sys.argv[1:]) + '\n')
if sys.argv[-1].startswith('layers '):
    raise SystemExit(2)
if sys.argv[-1].startswith('upload '):
    with tarfile.open(fileobj=sys.stdin.buffer, mode='r|') as archive:
        names = [item.name for item in archive]
    expected = ['request.json'] if os.environ['IMAGE_TRANSPORT'] == 'registry' else ['request.json', 'backend.oci.tar', 'frontend.oci.tar']
    assert names == expected
    raise SystemExit(0)
if sys.argv[-1].startswith('status '):
    marker = Path(os.environ['CALLS'] + '.polled')
    if not marker.exists():
        marker.touch()
        raise SystemExit(255)  # A disconnected monitor must reconnect.
    result = json.loads(os.environ['RESULT'])
    unit_exit = int(os.environ['UNIT_EXIT'])
    if unit_exit == 0:
        running = Path(os.environ['CALLS'] + '.running')
        if running.exists():
            result.update(status='succeeded', stage='complete')
            unit_exit = 10
        else:
            running.touch()
    print(json.dumps(result))
    raise SystemExit(unit_exit)
""",
    )
    executable(
        tmp_path / "scp",
        """import subprocess, sys
args = sys.argv[1:]
wrapper_index = args.index('-S') + 1
assert args[:2] == ['-O', '-p']
assert [p.rsplit('/', 1)[-1] for p in args[-5:-1]] == [
    'request.json', 'backend.oci.tar', 'frontend.oci.tar', 'release.py']
target, remote = args[-1].split(':', 1)
assert remote == '/opt/22408-ai/deploy/k3s/.generated/actions-123-2/'
raise SystemExit(subprocess.run([
    args[wrapper_index], *args[wrapper_index + 1:-5], target, 'scp -p -t ' + remote
]).returncode)
""",
    )
    calls = tmp_path / "calls.jsonl"
    checked = run(
        FIXED_CLOCK + transport(),
        tmp_path,
        {
            "PATH": str(tmp_path) + os.pathsep + os.environ["PATH"],
            "RUNNER_TEMP": str(tmp_path),
            "DEPLOY_HOST": "host.test",
            "DEPLOY_USER": "memograd-deploy",
            "DEPLOY_KEY": "synthetic-key",
            "DEPLOY_KNOWN_HOSTS": "synthetic-pinned-host",
            "RELEASE_ID": "123-2",
            "CALLS": str(calls),
            "UNIT_EXIT": str(unit_exit),
            "UPLOAD_DEADLINE": "116000",
            "RESULT": json.dumps(
                {
                    "status": result_status,
                    "release_id": release_id,
                    "stage": "private-value-must-not-be-printed",
                    "new_writers_started": True,
                    "recovered": False,
                    "elapsed_seconds": 12,
                    "stage_durations": {"preflight": 2, "import-and-verify-images": 10},
                    "private_diagnostics": "private-value-must-not-be-printed",
                }
            ),
            "IMAGE_TRANSPORT": image_transport,
        },
    )
    assert checked.returncode == expected, checked.stdout + checked.stderr
    assert "private-value-must-not-be-printed" not in checked.stdout + checked.stderr
    assert "Upload completed:" in checked.stdout
    assert "Upload started:" in checked.stdout
    limit = int(re.search(r"limit (\d+)s", checked.stdout).group(1))
    if image_transport == "registry":
        assert limit == 3600
    else:
        assert limit == 16_000
    assert "Upload progress:" in checked.stderr
    if expected == 0:
        assert "preflight: 2s" in checked.stdout
        assert "import-and-verify-images: 10s" in checked.stdout
    invocations = [json.loads(line) for line in calls.read_text().splitlines()]
    if image_transport == "offline":
        assert invocations.pop(0)[-1] == "layers 123-2"
        assert "using full offline upload" in checked.stdout
    assert len(invocations) == (5 if unit_exit == 0 and expected == 0 else 4)
    assert invocations[0][-1] == "upload 123-2"
    assert invocations[1][-1] == "start 123-2"
    for args in invocations:
        assert args[-2] == "memograd-deploy@host.test"
        assert "StrictHostKeyChecking=yes" in args
        assert "GlobalKnownHostsFile=/dev/null" in args
        assert "ForwardAgent=no" in args
    assert list(tmp_path.glob("k3s-ssh.*")) == []
