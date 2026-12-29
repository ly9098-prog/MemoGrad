"""The shipped clients must agree with the API even without build overrides."""

import re
from pathlib import Path

import pytest
import yaml

from app.core.config import Settings

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize(
    ("key", "mini_key"),
    [
        ("USER_AGREEMENT_VERSION", "AGREEMENT_VERSION"),
        ("PRIVACY_POLICY_VERSION", "PRIVACY_POLICY_VERSION"),
    ],
)
def test_consent_versions_match_across_builds(key, mini_key):
    default = Settings.model_fields[key].default
    mini = (ROOT / "miniprogram/config.js").read_text(encoding="utf-8")
    web = (ROOT / "admin-frontend/src/lib/auth/consent-versions.ts").read_text(
        encoding="utf-8"
    )
    public_key = f"NEXT_PUBLIC_{key}"
    assert re.findall(rf"""\b{mini_key}:\s*['"]([^'"]+)""", mini) == [default]
    assert re.findall(rf"""\b{public_key}\s*\|\|\s*['"]([^'"]+)""", web) == [default]

    compose = yaml.safe_load(
        (ROOT / "deploy/docker-compose.prod.yml").read_text(encoding="utf-8")
    )["services"]
    source = compose["app"]["environment"][key]
    assert source == f"${{{key}:-{default}}}"
    for service in ("admin", "web"):
        assert compose[service]["build"]["args"][public_key] == source

    workflow = yaml.safe_load(
        (ROOT / ".github/workflows/publish-images.yml").read_text(encoding="utf-8")
    )
    frontend = next(
        item
        for item in workflow["jobs"]["publish"]["strategy"]["matrix"]["include"]
        if item["role"] == "frontend"
    )
    output = key.lower()
    assert (
        f"{public_key}=${{{{ needs.prepare.outputs.{output} }}}}"
        in frontend["build_args"]
    )
    assert (
        workflow["jobs"]["prepare"]["outputs"][output]
        == f"${{{{ steps.consent.outputs.{output} }}}}"
    )
    dockerfile = (ROOT / "admin-frontend/Dockerfile").read_text(encoding="utf-8")
    assert f"ARG {public_key}=" in dockerfile
    assert f"ENV {public_key}=${{{public_key}}}" in dockerfile
