"""Only exact historical findings with independently matching source qualify."""

import hashlib
import json
import subprocess

import pytest

from scripts import engineering_guard as guard


def git(root, *argv):
    return (
        subprocess.check_output(["git", "-C", str(root), *argv], stderr=subprocess.PIPE)
        .decode()
        .strip()
    )


@pytest.fixture
def evidence(tmp_path, monkeypatch):
    root = tmp_path / "repo"
    root.mkdir()
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(tmp_path / "empty.gitconfig"))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    git(root, "init", "-q")
    (root / "src/deermate").mkdir(parents=True)
    source = root / "src/deermate/api.py"
    source.write_text("value = 'public fixture'\n")
    (root / "docs/verification").mkdir(parents=True)
    receipt = root / "docs/verification/fixture.json"
    receipt.write_text(
        json.dumps({"api.py": hashlib.sha256(source.read_bytes()).hexdigest()}, indent=2) + "\n"
    )
    git(root, "add", ".")
    git(
        root,
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "commit",
        "-qm",
        "fixture",
    )
    revision = git(root, "rev-parse", "HEAD")
    fingerprint = revision + ":docs/verification/fixture.json:generic-api-key:2"
    (root / "docs/engineering").mkdir()
    ledger = root / "docs/engineering/secret-scan-exceptions.json"
    ledger.write_text(
        json.dumps(
            {
                "schema": 1,
                "scope": "one public digest",
                "exceptions": [{"fingerprint": fingerprint, "source_path": "src/deermate/api.py"}],
            }
        )
    )
    (root / ".gitleaksignore").write_text(fingerprint + "\n")
    return root, ledger, fingerprint


def test_historical_digest_is_recomputed_and_current_file_does_not_change_proof(evidence):
    root, _, _ = evidence
    assert guard.verify_secret_exceptions(root) == 1
    (root / "src/deermate/api.py").write_text("current file changed\n")
    assert guard.verify_secret_exceptions(root) == 1


def test_unreviewed_ignore_entry_cannot_silently_suppress_a_new_finding(evidence):
    root, _, _ = evidence
    with (root / ".gitleaksignore").open("a") as output:
        output.write("another:unreviewed:finding:1\n")
    with pytest.raises(ValueError, match="ignore entries"):
        guard.verify_secret_exceptions(root)


def test_matching_location_with_wrong_digest_cannot_qualify_for_ignore(evidence):
    root, ledger, _ = evidence
    receipt = root / "docs/verification/fixture.json"
    receipt.write_text(json.dumps({"api.py": "0" * 64}, indent=2) + "\n")
    git(root, "add", "docs/verification/fixture.json")
    git(
        root,
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "commit",
        "-qm",
        "wrong digest fixture",
    )
    fingerprint = (
        git(root, "rev-parse", "HEAD") + ":docs/verification/fixture.json:generic-api-key:2"
    )
    data = json.loads(ledger.read_text())
    data["exceptions"][0]["fingerprint"] = fingerprint
    ledger.write_text(json.dumps(data))
    (root / ".gitleaksignore").write_text(fingerprint + "\n")
    with pytest.raises(ValueError, match="does not match"):
        guard.verify_secret_exceptions(root)


@pytest.mark.parametrize("fault", ["source", "line", "rule", "duplicate"])
def test_exception_rejects_unproven_source_and_non_exact_finding(evidence, fault):
    root, ledger, fingerprint = evidence
    data = json.loads(ledger.read_text())
    entry = data["exceptions"][0]
    if fault == "source":
        entry["source_path"] = "docs/verification/fixture.json"
    elif fault == "line":
        entry["fingerprint"] = fingerprint.rsplit(":", 1)[0] + ":1"
    elif fault == "rule":
        entry["fingerprint"] = fingerprint.replace("generic-api-key", "anything")
    else:
        data["exceptions"].append(dict(entry))
    ledger.write_text(json.dumps(data))
    (root / ".gitleaksignore").write_text(entry["fingerprint"] + "\n")
    with pytest.raises(ValueError):
        guard.verify_secret_exceptions(root)


def test_navigation_uses_real_targets_and_rejects_broken_or_symlink_target(tmp_path):
    root = tmp_path
    for name in [
        "AGENTS.md",
        "CONTRIBUTING.md",
        "docs/STATUS.md",
        "docs/specs/engineering-verification.md",
        "docs/engineering/README.md",
    ]:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("# fixture\n")
    (root / "AGENTS.md").write_text("[Guide](docs/engineering/README.md)\n")
    assert guard.verify_navigation(root) == 1
    (root / "AGENTS.md").write_text("[Missing](docs/missing.md)\n")
    with pytest.raises(ValueError):
        guard.verify_navigation(root)
    (root / "linked.md").symlink_to(root / "docs/engineering/README.md")
    (root / "AGENTS.md").write_text("[Linked](linked.md)\n")
    with pytest.raises(ValueError):
        guard.verify_navigation(root)
