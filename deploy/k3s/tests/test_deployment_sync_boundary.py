"""Guard the production host against repository-wide source mirroring."""

import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
WORKFLOW = ROOT / ".github/workflows/deploy.yml"
DEPLOY_IGNORE = ROOT / ".deployignore"


def test_workflow_uploads_only_the_private_release_package() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")

    package_refs = set(re.findall(r"\$package/([A-Za-z0-9_.-]+)", workflow))
    assert package_refs == set()
    assert 'upload_args+=(--file "$name")' in workflow
    assert "python3 deploy/k3s/upload_release.py" in workflow
    assert "upload_files=(request.json backend.oci.tar frontend.oci.tar)" in workflow
    assert "upload_files=(request.json)" in workflow
    assert "$package/*" not in workflow
    assert "rsync" not in workflow
    assert "--delete" not in workflow
    assert "Release package contains unexpected files" in workflow
    assert '"upload $RELEASE_ID"' in workflow
    assert "$package/release.py" not in workflow


def test_deployignore_is_an_allowlist_for_runtime_tooling_only() -> None:
    rules = DEPLOY_IGNORE.read_text(encoding="utf-8").splitlines()

    assert "+ /deploy/" in rules
    assert "+ /deploy/**" in rules
    assert "+ /scripts/" in rules
    assert rules.index("+ /scripts/postgres_backup.py") < rules.index("- *")
    assert rules[-1] == "- *"
    for protected in (
        "- /deploy/k3s/.generated",
        "- /deploy/nginx/ssl",
        "- .env",
        "- .env.*",
        "- *.env",
        "- *.key",
    ):
        assert protected in rules
        assert rules.index(protected) < rules.index("+ /deploy/**")


def test_rsync_boundary_keeps_only_deploy_tooling_and_backup_script(
    tmp_path: Path,
) -> None:
    rsync = shutil.which("rsync")
    if rsync is None:
        pytest.skip("rsync is not installed")

    source = tmp_path / "source"
    destination = tmp_path / "destination"
    destination.mkdir()
    included = {
        "deploy/docker-compose.prod.yml",
        "deploy/k3s/release.py",
        "scripts/postgres_backup.py",
    }
    excluded = {
        "README.md",
        "AGENTS.md",
        "run.sh",
        "docker-compose.yml",
        "backend/app/main.py",
        "backend/.env",
        "admin-frontend/src/page.tsx",
        "miniprogram/app.js",
        "docs/guide.md",
        "sql/schema.sql",
        "static/formulas/sample.png",
        "assets/logo.svg",
        "tests/test_sample.py",
        "tasks/task.md",
        "tools/tool.py",
        "utils/util.py",
        "cert/server.pem",
        "certbot/www/token",
        "logs/server.log",
        ".docker/config.json",
        ".codex/state.json",
        ".codebase-memory/graph.db",
        ".admin-runtime-abc/standalone/server.js",
        "scripts/other.py",
        "deploy/k3s/.generated/actions-1-1/request.json",
    }
    for relative in sorted(included | excluded):
        target = source / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("synthetic\n", encoding="utf-8")

    result = subprocess.run(
        [
            rsync,
            "-a",
            f"--exclude-from={DEPLOY_IGNORE}",
            f"{source}/",
            f"{destination}/",
        ],
        text=True,
        capture_output=True,
        timeout=30,
        check=False,
    )
    assert result.returncode == 0, result.stderr

    actual = sorted(
        path.relative_to(destination).as_posix()
        for path in destination.rglob("*")
        if path.is_file()
    )
    assert actual == sorted(included)
    assert not (destination / "backend").exists()
    assert not (destination / "deploy/k3s/.generated").exists()
