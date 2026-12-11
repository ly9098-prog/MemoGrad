"""Public configuration templates cannot carry reusable credentials."""

from pathlib import Path

import pytest
from dotenv import dotenv_values

REPO_ROOT = Path(__file__).resolve().parents[3]
SKIP_PARTS = {".git", "node_modules", ".next", ".venv", ".venv-ocr-gpu"}
SECRET_KEYS = {
    "ADMIN_JWT_SECRET",
    "AI_CONFIG_ENCRYPT_KEY",
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_KEY",
    "APP_SECRET",
    "AWS_ACCESS_KEY_ID",
    "AWS_SECRET_ACCESS_KEY",
    "DEEPSEEK_API_KEY",
    "EMBEDDING_API_KEY",
    "GITHUB_CLIENT_SECRET",
    "GITHUB_TOKEN",
    "INTERNAL_API_KEY",
    "JWT_SECRET",
    "OPENAI_API_KEY",
    "OPENAI_KEY",
    "OBSERVABILITY_TOKEN",
    "OCR_REMOTE_TOKEN",
    "POSTGRES_PASSWORD",
    "SECRET_KEY",
    "SLACK_BOT_TOKEN",
    "SMTP_PASSWORD",
    "STRIPE_SECRET_KEY",
    "USER_JWT_SECRET",
    "WECHAT_APP_SECRET",
    "WECHAT_WEB_APP_SECRET",
}
PLACEHOLDER_MARKERS = (
    "<",
    "${",
    "{{",
    "change",
    "ci-",
    "dummy",
    "example",
    "fake",
    "fixture",
    "localhost",
    "not-for-production",
    "placeholder",
    "replace",
    "sample",
    "sk-xxx",
    "test",
    "xxx",
    "your-",
)


def _public_templates() -> list[Path]:
    return sorted(
        path
        for path in REPO_ROOT.rglob(".env*example")
        if not SKIP_PARTS.intersection(path.parts)
    )


def _is_placeholder(value: str) -> bool:
    normalized = value.strip().lower()
    if not normalized or normalized.startswith("#"):
        return True
    return any(marker in normalized for marker in PLACEHOLDER_MARKERS)


@pytest.mark.parametrize(
    "template",
    _public_templates(),
    ids=lambda path: path.relative_to(REPO_ROOT).as_posix(),
)
def test_public_env_templates_do_not_contain_reusable_credentials(
    template: Path,
) -> None:
    values = dotenv_values(template)
    exposed = {
        key: value
        for key, value in values.items()
        if key in SECRET_KEYS and value and not _is_placeholder(str(value))
    }
    assert not exposed, (
        f"{template.relative_to(REPO_ROOT)} contains non-placeholder credentials: "
        f"{', '.join(sorted(exposed))}"
    )
