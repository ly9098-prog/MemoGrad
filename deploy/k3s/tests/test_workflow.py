"""Workflow wiring and executable shell contracts, using only local subprocesses."""

import json
import os
from pathlib import Path
import re
import subprocess
import sys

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
    assert set(jobs["publish"]["needs"]) == {"resolve", "test"}
    assert set(jobs["deploy"]["needs"]) == {"resolve", "test", "publish"}
    assert (
        jobs["test"]["steps"][0]["with"]["ref"]
        == "${{ needs.resolve.outputs.revision }}"
    )
    call = jobs["publish"]
    assert call["uses"] == "./.github/workflows/publish-images.yml"
    assert call["with"]["source_revision"] == "${{ needs.resolve.outputs.revision }}"
    assert call["with"]["require_origins"] == "true"
    assert jobs["deploy"]["environment"] == "production"
    run_tests = step(DEPLOY, "test", "Run backend regression tests")
    assert run_tests["env"] == {
        "APP_ENV": "test",
        "DEPLOYMENT_PROFILE": "local_import",
        "DATABASE_URL": "sqlite+aiosqlite:///:memory:",
        "REDIS_URL": "",
        "SENTRY_DSN": "",
        "STAGING_STORAGE_DIR": "${{ runner.temp }}/deploy-staging",
    }
    for name in (
        "Static architecture & non-GPU regression tests",
        "Mocked readiness boundary regression",
        "Cloud OCR profile boundary regression",
    ):
        assert name in run_tests["run"]
    assert "../.github/workflows/ci.yml" in run_tests["run"]
    assert "deploy/k3s/tests" in step(DEPLOY, "test", "Test K3s tools")["run"]
    assert jobs["deploy"]["steps"][0]["with"]["ref"] == "${{ github.sha }}"
    assert DEPLOY["permissions"] == PUBLISH["permissions"] == {}
    assert jobs["test"]["permissions"] == {"contents": "read"}
    assert jobs["deploy"]["permissions"] == {"contents": "read", "packages": "read"}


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
    assert "SECONDS + 2100" in script and 'sleep "$pause"' in script
    assert (
        "journalctl" not in script
        and "docker compose" not in script
        and "kubectl" not in script
    )
    assert "$package/release.py" not in script and "ops.sh" not in script


@pytest.mark.parametrize(
    "load,active,sub,result,code,status,started,expected",
    [
        ("not-found", "inactive", "dead", "success", "0", "0", "0", 0),
        ("loaded", "inactive", "dead", "success", "0", "0", "0", 0),
        ("loaded", "activating", "start", "success", "0", "0", "100", 0),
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
    ],
)
def test_transport_requires_both_successful_unit_and_successful_matching_result(
    tmp_path, unit_exit, result_status, release_id, expected
):
    package_dir = tmp_path / "actions-123-2"
    package_dir.mkdir()
    for name in ("request.json", "backend.oci.tar", "frontend.oci.tar"):
        (package_dir / name).write_text("synthetic upload")
    executable(tmp_path / "ssh-keygen", "pass\n")
    executable(tmp_path / "sleep", "pass\n")
    executable(
        tmp_path / "ssh",
        r"""import json, os, sys
from pathlib import Path
with open(os.environ['CALLS'], 'a') as log:
    log.write(json.dumps(sys.argv[1:]) + '\n')
if sys.argv[-1].startswith('upload '):
    sys.stdin.buffer.read()
    raise SystemExit(0)
if sys.argv[-1].startswith('status '):
    marker = Path(os.environ['CALLS'] + '.polled')
    if not marker.exists():
        marker.touch()
        raise SystemExit(255)  # A disconnected monitor must reconnect.
    print(os.environ['RESULT'])
    raise SystemExit(int(os.environ['UNIT_EXIT']))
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
        transport(),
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
            "RESULT": json.dumps(
                {
                    "status": result_status,
                    "release_id": release_id,
                    "stage": "private-value-must-not-be-printed",
                    "new_writers_started": True,
                    "recovered": False,
                }
            ),
        },
    )
    assert checked.returncode == expected, checked.stdout + checked.stderr
    assert "private-value-must-not-be-printed" not in checked.stdout + checked.stderr
    invocations = [json.loads(line) for line in calls.read_text().splitlines()]
    assert len(invocations) == 4
    assert invocations[0][-1] == "upload 123-2"
    assert invocations[1][-1] == "start 123-2"
    for args in invocations:
        assert args[-2] == "memograd-deploy@host.test"
        assert "StrictHostKeyChecking=yes" in args
        assert "GlobalKnownHostsFile=/dev/null" in args
        assert "ForwardAgent=no" in args
    assert list(tmp_path.glob("k3s-ssh.*")) == []
