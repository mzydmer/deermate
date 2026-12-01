"""Real Git changes and child processes protect the offline verification boundary."""

import json
import shutil
import subprocess
import sys
from copy import deepcopy

import pytest
import yaml

from scripts import engineering_checks as checks


def git(root, *argv):
    return (
        subprocess.check_output(["git", "-C", str(root), *argv], stderr=subprocess.PIPE)
        .decode()
        .strip()
    )


def checkpoint(root):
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
    return git(root, "rev-parse", "HEAD")


def check(ident, owner, profiles=None):
    return {
        "id": ident,
        "owner": owner,
        "profiles": profiles or ["quick", "full"],
        "command": ["{python}", "probe.py"],
        "cwd": ".",
        "dependencies": [],
        "cost": "offline",
        "timeout": 5,
        "receipt": f".deermate/verification/engineering/{ident}.json",
    }


@pytest.fixture
def repo(tmp_path, monkeypatch):
    global_config = tmp_path / "global.gitconfig"
    global_config.write_text("")
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(global_config))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    root = tmp_path / "repo"
    root.mkdir()
    git(root, "init", "-q")
    (root / ".gitignore").write_text(".deermate/\n__pycache__/\n")
    for folder, name in [("docs", "guide.md"), ("backend", "main.go"), ("src", "app.py")]:
        (root / folder).mkdir()
        (root / folder / name).write_text("fixture\n")
    (root / "scripts").mkdir()
    shutil.copy2(checks.__file__, root / "scripts/engineering_checks.py")
    (root / "probe.py").write_text(
        "from pathlib import Path\n"
        "p=Path('.deermate/effects')\n"
        "p.parent.mkdir(exist_ok=True)\n"
        "p.write_text(p.read_text()+'x' if p.exists() else 'x')\n"
    )
    config = {
        "version": 1,
        "owners": {"docs": ["docs/**"], "go": ["backend/**"], "python": ["src/**"]},
        "shared": ["docs/engineering/**", "scripts/engineering_checks.py"],
        "checks": [
            check("docs.test", "docs"),
            check("go.test", "go", ["full"]),
            check("python.test", "python"),
        ],
    }
    target = root / checks.CONFIG
    target.parent.mkdir(parents=True)
    target.write_text(yaml.safe_dump(config))
    return root, checkpoint(root), config


def ids(selection):
    return {item["id"] for item in selection["checks"]}


def test_unchanged_tree_selects_no_owner_or_child(repo):
    root, base, _ = repo
    selection = checks.plan(root, base=base)
    assert not ids(selection)
    assert not selection["dirty"]
    assert not (root / ".deermate/effects").exists()


def test_new_deleted_renamed_and_untracked_paths_select_all_affected_owners(repo):
    root, base, _ = repo
    (root / "backend/main.go").unlink()
    (root / "docs/guide.md").rename(root / "src/moved.py")
    (root / "docs/new.md").write_text("new")
    selection = checks.plan(root, profile="full", base=base)
    assert ids(selection) == {"docs.test", "go.test", "python.test"}
    assert selection["dirty"]
    assert selection["selection_reason"] == "changed-owners"


def test_unusual_filenames_are_data_not_shell_or_line_delimited(repo):
    root, base, _ = repo
    unusual = "docs/$(touch SHOULD_NOT_EXIST)\tnew\nfile.md"
    (root / unusual).write_text("fixture")
    paths, reason = checks.changed_paths(root, base)
    assert paths == [unusual] and reason is None
    assert ids(checks.plan(root, base=base)) == {"docs.test"}
    assert not (root / "SHOULD_NOT_EXIST").exists()


@pytest.mark.parametrize("base", [None, "missing", "0" * 40])
def test_missing_base_expands_only_offline_checks_and_never_dispatches(repo, base):
    root, _, _ = repo
    selection = checks.plan(root, base=base, profile="full")
    assert ids(selection) == {"docs.test", "go.test", "python.test"}
    assert selection["selection_reason"] == "base-or-diff-unavailable"
    assert all(c["cost"] == "offline" for c in selection["checks"])
    assert "go.test" not in ids(checks.plan(root, base=base))
    assert not (root / ".deermate/effects").exists()


def test_shared_contract_change_expands_owner_union(repo):
    root, base, _ = repo
    with (root / "scripts/engineering_checks.py").open("a") as stream:
        stream.write("\n# fixture change\n")
    selection = checks.plan(root, base=base, profile="full")
    assert selection["selection_reason"] == "shared-change"
    assert ids(selection) == {"docs.test", "go.test", "python.test"}


def test_explicit_check_requires_known_id_and_compatible_profile(repo):
    root, base, _ = repo
    assert ids(checks.plan(root, base=base, profile="full", check_ids=["go.test"])) == {"go.test"}
    for profile, selected in [("quick", ["go.test"]), ("full", ["no.such.check"]), ("live", [])]:
        with pytest.raises(checks.ContractError):
            checks.plan(root, base=base, profile=profile, check_ids=selected)


@pytest.mark.parametrize(
    "field,value",
    [
        ("owner", "missing"),
        ("profiles", ["live"]),
        ("profiles", []),
        ("command", ["sh", "-c", "touch FORBIDDEN"]),
        ("command", []),
        ("command", ["{python}", "{issue_text}"]),
        ("cwd", "../outside"),
        ("cwd", "/tmp"),
        ("receipt", "public.json"),
        ("cost", "live"),
        ("timeout", 0),
        ("timeout", True),
        ("timeout", 1201),
        ("dependencies", ["git;whoami"]),
        ("env", {"HOME": "/tmp"}),
        ("unexpected", "field"),
    ],
)
def test_invalid_registry_fails_before_any_child(repo, field, value):
    root, base, config = repo
    config["checks"][0][field] = value
    (root / checks.CONFIG).write_text(yaml.safe_dump(config))
    with pytest.raises(checks.ContractError):
        checks.plan(root, base=base)
    assert not (root / ".deermate/effects").exists()


def test_duplicate_checks_and_receipts_are_rejected(repo):
    root, _, config = repo
    config["checks"].append(deepcopy(config["checks"][0]))
    (root / checks.CONFIG).write_text(yaml.safe_dump(config))
    with pytest.raises(checks.ContractError):
        checks.load_registry(root)
    config["checks"][-1]["id"] = "different.id"
    (root / checks.CONFIG).write_text(yaml.safe_dump(config))
    with pytest.raises(checks.ContractError):
        checks.load_registry(root)


def test_symlink_cwd_and_receipt_parents_cannot_escape(repo, tmp_path):
    root, base, config = repo
    outside = tmp_path / "outside"
    outside.mkdir()
    (root / "linked").symlink_to(outside, target_is_directory=True)
    config["checks"][0]["cwd"] = "linked"
    (root / checks.CONFIG).write_text(yaml.safe_dump(config))
    with pytest.raises(checks.ContractError):
        checks.plan(root, base=base)
    assert not list(outside.iterdir())


def test_real_pass_preserves_each_receipt_and_exact_side_effect_count(repo):
    root, base, _ = repo
    selection = checks.plan(root, base=base, check_ids=["docs.test"])
    item = selection["checks"][0]
    first = checks.run_check(root, selection, item)
    second = checks.run_check(root, selection, item)
    assert first["status"] == second["status"] == "passed"
    assert (root / ".deermate/effects").read_text() == "xx"
    receipts = list((root / ".deermate/verification/engineering").glob("docs.test.*.json"))
    assert len(receipts) == 2
    assert all(p.stat().st_mode & 0o777 == 0o600 for p in receipts)
    assert checks.aggregate(selection, [second])["checks"] == 1


def test_real_failure_missing_tool_and_timeout_do_not_become_passes(repo):
    root, base, _ = repo
    selection = checks.plan(root, base=base, check_ids=["docs.test"])
    item = selection["checks"][0]
    (root / "probe.py").write_text("raise SystemExit(7)\n")
    failed = checks.run_check(root, selection, item)
    assert (failed["status"], failed["exit_code"]) == ("failed", 7)
    item["dependencies"] = ["deermate-tool-that-does-not-exist"]
    assert checks.run_check(root, selection, item)["status"] == "error"
    item["dependencies"] = []
    item["timeout"] = 1
    (root / "probe.py").write_text("import time\ntime.sleep(30)\n")
    timed = checks.run_check(root, selection, item)
    assert timed["status"] == "timeout" and timed["elapsed_seconds"] < 8
    for record in [failed, timed]:
        with pytest.raises(checks.ContractError):
            checks.aggregate(selection, [record])


def test_timeout_terminates_the_owned_child_process_group(repo):
    root, base, _ = repo
    selection = checks.plan(root, base=base, check_ids=["docs.test"])
    item = selection["checks"][0]
    item["timeout"] = 1
    (root / "child.py").write_text(
        "import signal,time\n"
        "from pathlib import Path\n"
        "def stopped(*_):\n"
        " Path('.deermate/child-stopped').write_text('stopped')\n"
        " raise SystemExit(0)\n"
        "signal.signal(signal.SIGTERM,stopped)\n"
        "Path('.deermate/child-ready').write_text('ready')\n"
        "time.sleep(30)\n"
    )
    (root / "probe.py").write_text(
        "import signal,subprocess,sys,time\n"
        "from pathlib import Path\n"
        "Path('.deermate').mkdir(exist_ok=True)\n"
        "child=subprocess.Popen([sys.executable,'child.py'])\n"
        "def stopped(*_):\n"
        " child.wait(timeout=2)\n"
        " raise SystemExit(0)\n"
        "signal.signal(signal.SIGTERM,stopped)\n"
        "while not Path('.deermate/child-ready').exists(): time.sleep(.01)\n"
        "time.sleep(30)\n"
    )
    record = checks.run_check(root, selection, item)
    assert record["status"] == "timeout"
    assert (root / ".deermate/child-stopped").read_text() == "stopped"


@pytest.mark.parametrize(
    "status", ["failed", "cancelled", "timeout", "unknown", "skipped", "not-applicable"]
)
def test_aggregate_rejects_non_success_even_with_zero_exit_code(repo, status):
    root, base, _ = repo
    selection = checks.plan(root, base=base, check_ids=["docs.test"])
    record = checks.run_check(root, selection, selection["checks"][0])
    record["status"] = status
    with pytest.raises(checks.ContractError):
        checks.aggregate(selection, [record])


def test_aggregate_rejects_missing_duplicate_and_wrong_source_results(repo):
    root, base, _ = repo
    selection = checks.plan(root, base=base, check_ids=["docs.test"])
    record = checks.run_check(root, selection, selection["checks"][0])
    for records in [[], [record, record], [{**record, "source": "0" * 40}]]:
        with pytest.raises(checks.ContractError):
            checks.aggregate(selection, records)


def test_real_cli_plans_without_executing_and_propagates_failure(repo):
    root, base, _ = repo
    cli = root / "scripts/engineering_checks.py"
    planned = subprocess.run(
        [sys.executable, str(cli), "plan", "--base", base, "--check", "docs.test"],
        capture_output=True,
        text=True,
    )
    assert planned.returncode == 0
    assert json.loads(planned.stdout)["checks"][0]["id"] == "docs.test"
    assert not (root / ".deermate/effects").exists()
    (root / "probe.py").write_text("raise SystemExit(13)\n")
    failed = subprocess.run(
        [sys.executable, str(cli), "run", "--base", base, "--check", "docs.test"],
        capture_output=True,
        text=True,
    )
    assert failed.returncode != 0
    records = list((root / ".deermate/verification/engineering").glob("*.json"))
    assert len(records) == 1 and json.loads(records[0].read_text())["exit_code"] == 13
