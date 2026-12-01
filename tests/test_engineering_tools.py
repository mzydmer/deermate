"""Checksum/source failures cannot install executables or change existing hooks."""

import hashlib
import io
import json
import subprocess
import sys
import tarfile
from copy import deepcopy
from pathlib import Path

import pytest

from scripts import engineering_hooks as hooks
from scripts import engineering_tools as tools


@pytest.fixture
def tool_repo(tmp_path, monkeypatch):
    root = tmp_path / "tools"
    root.mkdir()
    target = root / "docs/engineering/tools.json"
    target.parent.mkdir(parents=True)
    data = deepcopy(tools.configuration())
    stream = io.BytesIO()
    executable = b"#!/bin/sh\nexit 0\n"
    with tarfile.open(fileobj=stream, mode="w:gz") as archive:
        member = tarfile.TarInfo("actionlint")
        member.size = len(executable)
        archive.addfile(member, io.BytesIO(executable))
    blob = stream.getvalue()
    asset = data["tools"]["actionlint"]["assets"][tools.current_platform()]
    asset.update(sha256=hashlib.sha256(blob).hexdigest(), bytes=len(blob))
    target.write_text(json.dumps(data))
    monkeypatch.setattr(tools, "urlopen", lambda *_, **__: io.BytesIO(blob))
    return root, target, data, blob


def test_install_verifies_archive_and_executable_then_reuses_without_network(
    tool_repo, monkeypatch
):
    root, _, _, _ = tool_repo
    tools.install("actionlint", root)
    argv = tools.verified_binary("actionlint", root)
    assert Path(argv[0]).read_text() == "#!/bin/sh\nexit 0\n"
    assert Path(argv[0]).stat().st_mode & 0o777 == 0o755
    monkeypatch.setattr(
        tools, "urlopen", lambda *_args, **_kwargs: pytest.fail("Unexpected download")
    )
    tools.install("actionlint", root)


@pytest.mark.parametrize("fault", ["digest", "size", "source", "version"])
def test_bad_manifest_or_transfer_never_creates_executable(tool_repo, fault):
    root, target, data, _ = tool_repo
    item = data["tools"]["actionlint"]
    asset = item["assets"][tools.current_platform()]
    if fault == "digest":
        asset["sha256"] = "0" * 64
    elif fault == "size":
        asset["bytes"] += 1
    elif fault == "source":
        asset["url"] = "https://untrusted.example.invalid/tool.tar.gz"
    else:
        item["version"] = "latest"
    target.write_text(json.dumps(data))
    with pytest.raises(tools.ContractError):
        tools.install("actionlint", root)
    assert not list(root.rglob("actionlint")) or all(p.is_dir() for p in root.rglob("actionlint"))


def test_modified_archive_and_executable_are_rejected(tool_repo):
    root, _, _, _ = tool_repo
    tools.install("actionlint", root)
    _, _, archive, binary = tools.location("actionlint", root)
    original = archive.read_bytes()
    archive.write_bytes(b"corrupted")
    with pytest.raises(tools.ContractError):
        tools.verified_binary("actionlint", root)
    archive.write_bytes(original)
    binary.write_bytes(b"changed executable")
    with pytest.raises(tools.ContractError):
        tools.verified_binary("actionlint", root)


def test_symlink_executable_is_not_followed(tool_repo, tmp_path):
    root, _, _, _ = tool_repo
    tools.install("actionlint", root)
    _, _, _, binary = tools.location("actionlint", root)
    binary.unlink()
    outside = tmp_path / "outside"
    outside.write_text("preserve")
    binary.symlink_to(outside)
    with pytest.raises(tools.ContractError):
        tools.verified_binary("actionlint", root)
    assert outside.read_text() == "preserve"


def test_actionlint_bridge_cannot_pass_without_pinned_shellcheck(tool_repo):
    root, _, _, _ = tool_repo
    tools.install("actionlint", root)
    scripts = root / "scripts"
    scripts.mkdir()
    for name in ("engineering_tools.py", "engineering_checks.py"):
        (scripts / name).write_bytes((tools.ROOT / "scripts" / name).read_bytes())
    result = subprocess.run(
        [sys.executable, str(scripts / "engineering_tools.py"), "run", "actionlint"],
        capture_output=True,
        text=True,
        timeout=10,
    )
    assert result.returncode != 0


@pytest.fixture
def hook_repo(tmp_path, monkeypatch):
    repo = tmp_path / "repo"
    repo.mkdir()
    global_config = tmp_path / "global.gitconfig"
    global_config.write_text("")
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(global_config))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    subprocess.run(["git", "init", "-q", str(repo)], check=True)
    return repo, global_config


def test_audit_is_read_only_and_default_install_is_explicit(hook_repo):
    repo, _ = hook_repo
    before = sorted(p.name for p in (repo / ".git/hooks").iterdir())
    assert hooks.audit(repo)["compatible_for_install"]
    assert before == sorted(p.name for p in (repo / ".git/hooks").iterdir())
    assert not (repo / ".git/hooks/pre-commit").exists()


@pytest.mark.parametrize("scope", ["global", "local"])
def test_custom_hooks_path_is_preserved_and_install_refuses(hook_repo, scope, tmp_path):
    repo, global_config = hook_repo
    custom = tmp_path / "custom-hooks"
    custom.mkdir()
    sentinel = custom / "pre-commit"
    sentinel.write_text("existing owner hook\n")
    argv = ["git", "-C", str(repo), "config"]
    argv += ["--file", str(global_config)] if scope == "global" else []
    subprocess.run([*argv, "core.hooksPath", str(custom)], check=True)
    state = hooks.audit(repo)
    assert state["custom_hooks_path"] and state["hooks_path_scope"] == scope
    with pytest.raises(hooks.ContractError):
        hooks.install(repo)
    assert sentinel.read_text() == "existing owner hook\n"


def test_existing_target_hook_is_not_overwritten(hook_repo):
    repo, _ = hook_repo
    sentinel = repo / ".git/hooks/pre-push"
    sentinel.write_text("owner hook\n")
    with pytest.raises(hooks.ContractError):
        hooks.install(repo)
    assert sentinel.read_text() == "owner hook\n"
