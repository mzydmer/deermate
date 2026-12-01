"""Opt-in real pinned tools on disposable repositories; no models or remote service."""

import os
import secrets
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

from scripts import engineering_hooks as hooks
from scripts import engineering_tools as tools

pytestmark = pytest.mark.skipif(
    os.environ.get("DEERMATE_TEST_PINNED_TOOLS") != "1",
    reason="Explicit isolated pinned-tool acceptance; install tools first",
)


def git(repo, *args, check=True):
    return subprocess.run(
        [
            "git",
            "-C",
            str(repo),
            "-c",
            "user.name=Fixture",
            "-c",
            "user.email=fixture@example.invalid",
            *args,
        ],
        capture_output=True,
        text=True,
        check=check,
        timeout=60,
    )


@pytest.fixture
def enabled_repo(tmp_path, monkeypatch):
    for name in ("actionlint", "gitleaks", "pre-commit", "shellcheck"):
        tools.verified_binary(name)
    repo = tmp_path / "repository"
    repo.mkdir()
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(tmp_path / "empty.gitconfig"))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    monkeypatch.setenv("PRE_COMMIT_HOME", str(tmp_path / "pre-commit-cache"))
    monkeypatch.setenv("PATH", str(Path(sys.executable).parent) + os.pathsep + os.environ["PATH"])
    monkeypatch.delenv("SKIP", raising=False)
    git(repo, "init", "-q")
    (repo / ".gitignore").write_text(".deermate/\n__pycache__/\n.pytest_cache/\n")
    (repo / "scripts").mkdir()
    for name in ("engineering_checks.py", "engineering_tools.py", "engineering_hooks.py"):
        shutil.copy2(tools.ROOT / "scripts" / name, repo / "scripts" / name)
    for name in (".pre-commit-config.yaml", ".gitleaks.toml", ".gitleaksignore"):
        shutil.copy2(tools.ROOT / name, repo / name)
    directory = repo / "docs/engineering"
    directory.mkdir(parents=True)
    shutil.copy2(tools.ROOT / "docs/engineering/tools.json", directory / "tools.json")
    (repo / "tests").mkdir()
    (repo / "tests/test_case.py").write_text("def test_behavior():\n    assert True\n")
    config = {
        "version": 1,
        "owners": {"python": ["**"]},
        "shared": ["docs/**"],
        "checks": [
            {
                "id": "fixture.assertion",
                "owner": "python",
                "profiles": ["quick", "full"],
                "command": ["{python}", "-m", "pytest", "-q", "tests/test_case.py"],
                "cwd": ".",
                "dependencies": [],
                "cost": "offline",
                "timeout": 30,
                "receipt": ".deermate/verification/engineering/fixture.assertion.json",
            }
        ],
    }
    (directory / "verification.yml").write_text(yaml.safe_dump(config))
    _, source_dir, _, _ = tools.location("gitleaks")
    _, destination, _, _ = tools.location("gitleaks", repo)
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(source_dir, destination)
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "test: initial fixture")
    hooks.install(repo)
    return repo


def test_real_secret_hook_rejects_unissued_synthetic_value_without_echoing_it(enabled_repo):
    repo = enabled_repo
    before = git(repo, "rev-parse", "HEAD").stdout.strip()
    synthetic = secrets.token_urlsafe(32)
    (repo / "synthetic.txt").write_text("api_key = '" + synthetic + "'\n")
    git(repo, "add", "synthetic.txt")
    result = git(repo, "commit", "-m", "test: rejected synthetic secret", check=False)
    assert result.returncode != 0
    assert synthetic not in result.stdout + result.stderr
    assert git(repo, "rev-parse", "HEAD").stdout.strip() == before
    assert (repo / "synthetic.txt").read_text() == "api_key = '" + synthetic + "'\n"


def test_real_ruff_hook_rejects_format_error_without_changing_staged_source(enabled_repo):
    repo = enabled_repo
    source = "import os\n"
    (repo / "bad.py").write_text(source)
    git(repo, "add", "bad.py")
    before = git(repo, "rev-parse", "HEAD").stdout.strip()
    result = git(repo, "commit", "-m", "test: invalid unused import", check=False)
    assert result.returncode != 0 and "F401" in result.stdout + result.stderr
    assert git(repo, "rev-parse", "HEAD").stdout.strip() == before
    assert git(repo, "show", ":bad.py").stdout == source


def test_real_pre_push_rejects_failed_assertion_then_allows_corrected_push(enabled_repo, tmp_path):
    repo = enabled_repo
    target = tmp_path / "bare.git"
    subprocess.run(["git", "init", "--bare", "-q", str(target)], check=True)
    (repo / "tests/test_case.py").write_text("def test_behavior():\n    assert False\n")
    git(repo, "add", "tests/test_case.py")
    git(repo, "commit", "-qm", "test: intentionally failing assertion")
    rejected = git(repo, "push", str(target), "HEAD:main", check=False)
    assert rejected.returncode != 0
    assert git(target, "show-ref", "--verify", "refs/heads/main", check=False).returncode != 0
    (repo / "tests/test_case.py").write_text("def test_behavior():\n    assert True\n")
    git(repo, "add", "tests/test_case.py")
    git(repo, "commit", "-qm", "test: corrected assertion")
    git(repo, "push", str(target), "HEAD:main")
    assert git(target, "rev-parse", "main").stdout == git(repo, "rev-parse", "HEAD").stdout


def test_real_actionlint_rejects_invalid_expression_and_accepts_existing_workflows(tmp_path):
    command = [sys.executable, str(Path(tools.__file__)), "run", "actionlint"]
    result = subprocess.run(command, cwd=tools.ROOT, capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, result.stderr
    bad = tmp_path / "bad.yml"
    bad.write_text(
        "name: fixture\non: push\njobs:\n  check:\n    runs-on: ubuntu-latest\n"
        "    steps:\n      - run: echo fixture\n        if: ${{ definitely_missing }}\n"
    )
    failed = subprocess.run([*command, str(bad)], capture_output=True, text=True, timeout=30)
    assert failed.returncode != 0


def test_real_actionlint_bridge_requires_the_pinned_shellcheck(tmp_path):
    bad = tmp_path / "unused.yml"
    bad.write_text(
        "name: fixture\non: push\njobs:\n  check:\n    runs-on: ubuntu-latest\n"
        "    steps:\n      - run: |\n"
        "          for attempt in $(seq 1 2); do\n"
        "            echo fixture\n"
        "          done\n"
    )
    command = [sys.executable, str(Path(tools.__file__)), "run", "actionlint", str(bad)]
    result = subprocess.run(command, capture_output=True, text=True, timeout=30)
    assert result.returncode != 0 and "SC2034" in result.stdout + result.stderr
