"""Pin frontend consent metadata to the tested release, not the working tree."""

import os
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import consent_versions  # noqa: E402


def config(agreement="2026-12-26", privacy="2026-12-26"):
    return (
        "module.exports = {"
        f"AGREEMENT_VERSION: '{agreement}', PRIVACY_POLICY_VERSION: '{privacy}'"
        "}"
    )


@pytest.mark.parametrize("value", ["", "2026-02-30", "2026-1-2", "bad\noutput=x"])
def test_invalid_or_missing_dates_cannot_become_actions_outputs(value):
    with pytest.raises(ValueError):
        consent_versions.read_versions(config(privacy=value))


def test_ambiguous_config_is_rejected():
    with pytest.raises(ValueError):
        consent_versions.read_versions(config() + "\nAGREEMENT_VERSION: '2027-01-01'")


def test_cli_reads_the_exact_revision_even_when_worktree_versions_differ(
    tmp_path, monkeypatch
):
    def git(*args):
        return subprocess.run(
            ["git", *args],
            cwd=tmp_path,
            check=True,
            text=True,
            capture_output=True,
            env={**os.environ, "GIT_CONFIG_NOSYSTEM": "1"},
        ).stdout.strip()

    git("init", "-q")
    source = tmp_path / "miniprogram/config.js"
    source.parent.mkdir()
    source.write_text(config(), encoding="utf-8")
    git("add", ".")
    git(
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.com",
        "commit",
        "-qm",
        "fixture",
    )
    revision = git("rev-parse", "HEAD")
    source.write_text(config("2027-01-01", "2027-01-02"), encoding="utf-8")
    monkeypatch.setattr(
        consent_versions, "__file__", str(tmp_path / "deploy/k3s/consent_versions.py")
    )
    output = tmp_path / "outputs"
    monkeypatch.setenv("GITHUB_OUTPUT", str(output))
    consent_versions.main(["--revision", revision])
    assert (
        output.read_text()
        == "user_agreement_version=2026-12-26\nprivacy_policy_version=2026-12-26\n"
    )


def test_build_and_promotion_share_revision_bound_consent_outputs():
    root = Path(__file__).resolve().parents[3]
    for filename, job in (("publish-images.yml", "prepare"), ("deploy.yml", "resolve")):
        workflow = yaml.load(
            (root / ".github/workflows" / filename).read_text(), Loader=yaml.BaseLoader
        )
        source = workflow["jobs"][job]
        consent = next(step for step in source["steps"] if step.get("id") == "consent")
        assert consent["env"]["REVISION"] == "${{ steps.source.outputs.revision }}"
        assert (
            consent["run"]
            == 'python3 deploy/k3s/consent_versions.py --revision "$REVISION"'
        )
        label_job = "publish" if job == "prepare" else "promote"
        metadata = next(
            step
            for step in workflow["jobs"][label_job]["steps"]
            if step.get("uses", "").startswith("docker/metadata-action@")
        )
        for key in ("user_agreement_version", "privacy_policy_version"):
            assert source["outputs"][key] == f"${{{{ steps.consent.outputs.{key} }}}}"
            label = "io.memograd." + key.replace("_", "-")
            assert (
                label + "=${{ needs." + job + ".outputs." + key + " }}"
                in metadata["with"]["labels"]
            )
