"""Plan and run repository-owned offline checks; never execute issue text."""

import argparse
import fnmatch
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path, PurePosixPath

import yaml

ROOT = Path(__file__).resolve().parents[1]
CONFIG = Path("docs/engineering/verification.yml")
PROFILES = {"quick", "full"}
FIELDS = {
    "id",
    "owner",
    "profiles",
    "command",
    "cwd",
    "dependencies",
    "cost",
    "timeout",
    "receipt",
    "env",
}


class ContractError(ValueError):
    """Invalid configuration, selection, or evidence must fail closed."""


def within(root, name):
    if not isinstance(name, str) or not name or "\\" in name or "\0" in name:
        raise ContractError("Invalid repository path")
    path = PurePosixPath(name)
    if path.is_absolute() or ".." in path.parts:
        raise ContractError("Path leaves repository")
    target = root
    for part in path.parts:
        target = target / part
        if target.is_symlink():
            raise ContractError("Symlink is not a managed path")
    return target


def patterns(value):
    if not isinstance(value, list) or not value:
        raise ContractError("Expected nonempty path patterns")
    for item in value:
        within(ROOT, item)
    return value


def load_registry(root=ROOT):
    raw = within(root, str(CONFIG)).read_bytes()
    data = yaml.safe_load(raw)
    if not isinstance(data, dict) or set(data) != {"version", "owners", "shared", "checks"}:
        raise ContractError("Invalid registry fields")
    if type(data["version"]) is not int or data["version"] != 1:
        raise ContractError("Invalid registry version")
    if not isinstance(data["owners"], dict) or not data["owners"]:
        raise ContractError("Invalid registry version or owners")
    patterns(data["shared"])
    for owner, paths in data["owners"].items():
        if not re.fullmatch(r"[a-z][a-z0-9-]*", owner):
            raise ContractError("Invalid owner")
        patterns(paths)
    if not isinstance(data["checks"], list) or not data["checks"]:
        raise ContractError("Missing checks")
    ids, receipts = set(), set()
    for check in data["checks"]:
        if not isinstance(check, dict) or set(check) - FIELDS or FIELDS - {"env"} - set(check):
            raise ContractError("Invalid check fields")
        ident = check["id"]
        if (
            not isinstance(ident, str)
            or not re.fullmatch(r"[a-z][a-z0-9.]*", ident)
            or ident in ids
        ):
            raise ContractError("Invalid or duplicate check id")
        ids.add(ident)
        if check["owner"] not in data["owners"] or check["cost"] != "offline":
            raise ContractError("Unknown owner or non-offline command")
        if (
            not check["profiles"]
            or not isinstance(check["profiles"], list)
            or set(check["profiles"]) - PROFILES
        ):
            raise ContractError("Unknown profile")
        if type(check["timeout"]) is not int or not 1 <= check["timeout"] <= 1200:
            raise ContractError("Invalid timeout")
        argv = check["command"]
        if (
            not isinstance(argv, list)
            or not argv
            or any(not isinstance(x, str) or not x or "\0" in x for x in argv)
        ):
            raise ContractError("Expected nonempty argv")
        if argv[0] not in {"{python}", "go", "node", "pnpm", "ruff"}:
            raise ContractError("Unsupported executable")
        for arg in argv:
            if set(re.findall(r"\{([^}]+)\}", arg)) - {"python", "base"}:
                raise ContractError("Unknown argument placeholder")
        within(root, check["cwd"])
        receipt = check["receipt"]
        within(root, receipt)
        if (
            not receipt.startswith(".deermate/verification/engineering/")
            or not receipt.endswith(".json")
            or receipt in receipts
        ):
            raise ContractError("Invalid or duplicate receipt")
        receipts.add(receipt)
        deps = check["dependencies"]
        if not isinstance(deps, list) or any(
            not isinstance(x, str) or not re.fullmatch(r"[a-z0-9-]+", x) for x in deps
        ):
            raise ContractError("Invalid dependencies")
        env = check.get("env", {})
        if (
            not isinstance(env, dict)
            or set(env) - {"CGO_ENABLED"}
            or any(not isinstance(x, str) for x in env.values())
        ):
            raise ContractError("Unsupported environment override")
    return data, hashlib.sha256(raw).hexdigest()


def git(root, *args):
    return subprocess.check_output(
        ["git", "-C", str(root), *args], stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    )


def changed_paths(root, base):
    """Name-only -z includes both rename sides, deletions and unusual filenames."""
    try:
        if not base or not re.fullmatch(r"[0-9a-f]{40,64}", base):
            raise ContractError("Missing or invalid base")
        git(root, "cat-file", "-e", base + "^{tree}")
        changed = git(root, "diff", "--name-only", "-z", "--no-renames", base)
        untracked = git(root, "ls-files", "--others", "--exclude-standard", "-z")
        return sorted({os.fsdecode(p) for p in (changed + untracked).split(b"\0") if p}), None
    except (ContractError, subprocess.SubprocessError, OSError):
        return [], "base-or-diff-unavailable"


def plan(root=ROOT, *, profile="quick", base=None, check_ids=()):
    if profile not in PROFILES:
        raise ContractError("Only explicit offline quick/full profiles are implemented")
    registry, digest = load_registry(root)
    paths, fallback = changed_paths(root, base)
    shared = any(fnmatch.fnmatchcase(p, pattern) for p in paths for pattern in registry["shared"])
    owners = (
        set(registry["owners"])
        if fallback or shared
        else {
            owner
            for owner, globs in registry["owners"].items()
            if any(fnmatch.fnmatchcase(p, pattern) for p in paths for pattern in globs)
        }
    )
    available = {c["id"]: c for c in registry["checks"] if profile in c["profiles"]}
    if set(check_ids) - set(available):
        raise ContractError("Check id is unknown or outside this profile")
    selected = [
        c
        for ident, c in available.items()
        if ident in check_ids or not check_ids and c["owner"] in owners
    ]
    # An empty-tree base lets the existing documentation gate stay conservative.
    effective_base = (
        base if not fallback else git(root, "hash-object", "-t", "tree", "--stdin").decode().strip()
    )
    return {
        "schema": 1,
        "coverage": "core-offline-only",
        "source": git(root, "rev-parse", "HEAD").decode().strip(),
        "dirty": bool(git(root, "status", "--porcelain", "-z")),
        "runner_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "registry_sha256": digest,
        "profile": profile,
        "base": effective_base,
        "selection_reason": fallback or ("shared-change" if shared else "changed-owners"),
        "checks": selected,
    }


def run_check(root, selection, check):
    """Child stdout stays local; receipts contain metadata, never raw test output."""
    started = time.monotonic()
    record = {
        **{
            k: selection[k]
            for k in ("source", "dirty", "runner_sha256", "registry_sha256", "profile", "base")
        },
        "schema": 1,
        "id": check["id"],
        "command": check["command"],
        "cwd": check["cwd"],
        "status": "error",
        "reason": "not-started",
        "exit_code": None,
    }
    argv = [
        s.replace("{python}", sys.executable).replace("{base}", selection["base"])
        for s in check["command"]
    ]
    child = None
    try:
        for dependency in check["dependencies"]:
            if not shutil.which(dependency):
                record.update(reason="missing-dependency", dependency=dependency)
                raise ContractError("Required tool missing")
        child = subprocess.Popen(
            argv,
            cwd=within(root, check["cwd"]),
            env={**os.environ, **check.get("env", {})},
            stdin=subprocess.DEVNULL,
            start_new_session=True,
        )
        code = child.wait(timeout=check["timeout"])
        record.update(
            status="passed" if code == 0 else "failed",
            reason="exit-zero" if code == 0 else "nonzero-exit",
            exit_code=code,
        )
    except subprocess.TimeoutExpired:
        record.update(status="timeout", reason="deadline-exceeded")
    except KeyboardInterrupt:
        record.update(status="cancelled", reason="interrupted")
    except (OSError, ContractError):
        record["status"] = "error"
        if record["reason"] == "not-started":
            record["reason"] = "precondition-or-spawn-error"
    finally:
        if child is not None and record["status"] in {"timeout", "cancelled", "error"}:
            try:
                os.killpg(child.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
            finally:
                # A reaped leader does not prove its owned children stopped.
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                child.wait()
    record["elapsed_seconds"] = round(time.monotonic() - started, 3)
    target = within(root, check["receipt"])
    target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    target = target.with_name(target.stem + f".{time.time_ns()}.json")
    target.write_text(json.dumps(record, indent=2) + "\n")
    target.chmod(0o600)
    return record


def aggregate(selection, records):
    expected = {c["id"] for c in selection["checks"]}
    if len(records) != len(expected) or {r.get("id") for r in records} != expected:
        raise ContractError("Missing, duplicate or unexpected results")
    for record in records:
        if any(
            record.get(key) != selection[key]
            for key in ("source", "dirty", "runner_sha256", "registry_sha256", "profile", "base")
        ):
            raise ContractError("Result identity mismatch")
        if record.get("status") != "passed" or record.get("exit_code") != 0:
            raise ContractError("Selected check did not pass")
    return {
        "passed": True,
        "coverage": "core-offline-only",
        "checks": len(records),
        "source": selection["source"],
        "registry_sha256": selection["registry_sha256"],
        "profile": selection["profile"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["plan", "run"])
    parser.add_argument("--profile", choices=sorted(PROFILES), default="quick")
    parser.add_argument("--base")
    parser.add_argument("--check", action="append", default=[])
    args = parser.parse_args()
    try:
        selection = plan(profile=args.profile, base=args.base, check_ids=args.check)
        if args.action == "plan":
            print(json.dumps(selection, indent=2))
            return
        records = []
        for check in selection["checks"]:
            record = run_check(ROOT, selection, check)
            records.append(record)
            if record["status"] != "passed":
                print(
                    json.dumps({k: record[k] for k in ("id", "status", "reason", "exit_code")}),
                    file=sys.stderr,
                )
                break
        print(json.dumps(aggregate(selection, records)))
    except (ContractError, OSError, yaml.YAMLError) as error:
        reason = str(error) if isinstance(error, ContractError) else type(error).__name__
        parser.exit(1, f"Engineering checks failed: {reason}\n")


if __name__ == "__main__":
    main()
