"""Static guard: CI's compose env file must define every required variable.

The production compose file declares Redis credentials and the deployment
endpoints as ``${VAR:?...}``, so `docker compose build`/`config` aborts while
loading the project model when one of them is missing. This runs without
docker: it parses the `.env.ci` heredoc that `.github/workflows/ci.yml` writes
and compares it with the required keys of the real compose file.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
CHECKER = ROOT / "deploy" / "scripts" / "check_compose_env_keys.py"
COMPOSE = ROOT / "deploy" / "docker-compose.prod.yml"
WORKFLOW = ROOT / ".github" / "workflows" / "ci.yml"

_HEREDOC_START = re.compile(r"cat > backend/\.env\.ci <<\s*'?CIEOF'?")


def ci_env_lines() -> list[str]:
    """Return the lines the docker-build job writes into `backend/.env.ci`."""
    lines = WORKFLOW.read_text(encoding="utf-8").splitlines()
    for index, line in enumerate(lines):
        if _HEREDOC_START.search(line):
            break
    else:  # pragma: no cover - the workflow always writes this file
        raise AssertionError("the CI workflow no longer writes backend/.env.ci")

    collected: list[str] = []
    for line in lines[index + 1 :]:
        text = line.strip()
        if text == "CIEOF":
            return collected
        collected.append(text)
    raise AssertionError("unterminated .env.ci heredoc in the CI workflow")


def run_checker(env_file: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            sys.executable,
            str(CHECKER),
            "--compose",
            str(COMPOSE),
            "--env-file",
            str(env_file),
        ],
        capture_output=True,
        text=True,
        check=False,
    )


def test_ci_env_file_defines_every_required_compose_variable(tmp_path):
    env_file = tmp_path / ".env.ci"
    env_file.write_text("\n".join(ci_env_lines()) + "\n", encoding="utf-8")

    result = run_checker(env_file)

    assert result.returncode == 0, result.stdout + result.stderr


def test_checker_reports_a_missing_required_variable(tmp_path):
    """Negative self-check: the guard must actually detect a gap."""
    env_file = tmp_path / ".env.ci"
    env_file.write_text(
        "\n".join(
            line for line in ci_env_lines() if not line.startswith("REDIS_URL=")
        )
        + "\n",
        encoding="utf-8",
    )

    result = run_checker(env_file)

    assert result.returncode == 1
    assert "REDIS_URL" in result.stdout


def test_checker_rejects_a_required_variable_with_an_empty_value(tmp_path):
    """``${VAR:?}`` aborts on an empty value, so ``VAR=`` is not "defined"."""
    lines = [
        "REDIS_URL=" if line.startswith("REDIS_URL=") else line
        for line in ci_env_lines()
    ]
    env_file = tmp_path / ".env.ci"
    env_file.write_text("\n".join(lines) + "\n", encoding="utf-8")

    result = run_checker(env_file)

    assert result.returncode == 1
    assert "REDIS_URL" in result.stdout
