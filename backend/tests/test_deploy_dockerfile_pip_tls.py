from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PRODUCTION_DOCKERFILE = ROOT / "docker" / "Dockerfile"
DOCKERFILES = [
    ROOT / "Dockerfile",
    PRODUCTION_DOCKERFILE,
    ROOT.parent / "deploy" / "Dockerfile.prod",
]


@pytest.mark.parametrize("path", DOCKERFILES, ids=lambda p: p.name)
def test_pip_keeps_tls_verification(path: Path):
    text = path.read_text(encoding="utf-8")
    assert "--trusted-host" not in text
    assert "http://mirrors" not in text
    assert "PIP_TRUSTED_HOST" not in text


def _logical_lines(text: str) -> list[str]:
    lines: list[str] = []
    current = ""
    for raw in text.splitlines():
        line = raw.rstrip()
        if line.endswith("\\"):
            current += line[:-1] + " "
            continue
        current += line
        if current.strip():
            lines.append(current.strip())
        current = ""
    return lines


def test_production_pip_uses_configurable_index_timeout_and_retries():
    text = PRODUCTION_DOCKERFILE.read_text(encoding="utf-8")
    assert "ARG PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/" in text
    assert "ARG PIP_TIMEOUT=120" in text
    assert "ARG PIP_RETRIES=5" in text
    assert "-i https://" not in text
    assert "--timeout=120" not in text
    assert "--retries=5" not in text

    commands = _logical_lines(text)
    lock_install = next(
        line
        for line in commands
        if "requirements.lock" in line and "pip install" in line
    )
    assert '-i "${PIP_INDEX_URL}"' in lock_install
    assert '--timeout="${PIP_TIMEOUT}"' in lock_install
    assert '--retries="${PIP_RETRIES}"' in lock_install
    assert "--require-hashes --no-deps -r requirements.lock" in lock_install

    ocr_install = next(
        line
        for line in commands
        if "requirements-ocr.txt" in line and "pip install" in line
    )
    assert ocr_install.count('-i "${PIP_INDEX_URL}"') == 2
    assert '--timeout="${PIP_TIMEOUT}"' in ocr_install
    assert '--retries="${PIP_RETRIES}"' in ocr_install
