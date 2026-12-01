"""Audit first; install optional hooks only on an explicit --install request."""

import argparse
import json
import subprocess
from pathlib import Path

if __package__:
    from .engineering_checks import ROOT, ContractError
    from .engineering_tools import verified_binary
else:
    from engineering_checks import ROOT, ContractError
    from engineering_tools import verified_binary


def audit(repo):
    repo = repo.resolve()
    result = subprocess.run(
        [
            "git",
            "-C",
            str(repo),
            "config",
            "--show-scope",
            "--show-origin",
            "--get",
            "core.hooksPath",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode not in (0, 1):
        raise ContractError("Cannot inspect effective hooksPath")
    configured = bool(result.stdout.strip())
    output = subprocess.check_output(
        ["git", "-C", str(repo), "rev-parse", "--git-path", "hooks"],
        text=True,
        stderr=subprocess.DEVNULL,
    ).strip()
    hooks = Path(output)
    if not hooks.is_absolute():
        hooks = repo / hooks
    existing = [
        name
        for name in ("pre-commit", "pre-push")
        if (hooks / name).exists() or (hooks / name).is_symlink()
    ]
    return {
        "custom_hooks_path": configured,
        "hooks_path_scope": result.stdout.split()[0] if configured else "default",
        "existing_target_hooks": existing,
        "compatible_for_install": not configured and not existing,
    }


def install(repo=ROOT):
    state = audit(repo)
    if not state["compatible_for_install"]:
        raise ContractError(
            "Existing hooks or hooksPath preserved; use the documented manual integration"
        )
    config = repo / ".pre-commit-config.yaml"
    if not config.is_file() or config.is_symlink():
        raise ContractError("Missing repository hook configuration")
    subprocess.run(
        [
            *verified_binary("pre-commit"),
            "install",
            "--config",
            str(config),
            "--hook-type",
            "pre-commit",
            "--hook-type",
            "pre-push",
        ],
        cwd=repo,
        check=True,
        timeout=60,
    )
    final = audit(repo)
    if final["custom_hooks_path"] or set(final["existing_target_hooks"]) != {
        "pre-commit",
        "pre-push",
    }:
        raise ContractError("Hook installation was not confirmed")
    return final


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--install", action="store_true")
    parser.add_argument("--repository", type=Path, default=ROOT)
    args = parser.parse_args()
    try:
        state = install(args.repository) if args.install else audit(args.repository)
        print(json.dumps({"installed": args.install, **state}))
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        reason = str(error) if isinstance(error, ContractError) else type(error).__name__
        parser.exit(1, f"Engineering hooks failed: {reason}\n")


if __name__ == "__main__":
    main()
