"""Install checksum-pinned public tools in this checkout, without global changes."""

import argparse
import hashlib
import json
import os
import platform
import re
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path
from urllib.parse import unquote, urlsplit
from urllib.request import urlopen

if __package__:
    from .engineering_checks import ROOT, ContractError, within
else:
    from engineering_checks import ROOT, ContractError, within

REPOSITORIES = {
    "actionlint": "rhysd/actionlint",
    "gitleaks": "gitleaks/gitleaks",
    "pre-commit": "pre-commit/pre-commit",
    "shellcheck": "koalaman/shellcheck",
}


def configuration(root=ROOT):
    data = json.loads(within(root, "docs/engineering/tools.json").read_text())
    if data.get("schema") != 1 or set(data.get("tools", {})) != set(REPOSITORIES):
        raise ContractError("Invalid public tool registry")
    for name, item in data["tools"].items():
        if item.get("repository") != REPOSITORIES[name]:
            raise ContractError("Unexpected tool repository")
        version = item.get("version", "")
        if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
            raise ContractError("Tool version must be fixed")
        for asset in item["assets"].values():
            url = urlsplit(asset["url"])
            prefix = f"/{item['repository']}/releases/download/v{version}/"
            if (url.scheme, url.netloc) != ("https", "github.com") or not url.path.startswith(
                prefix
            ):
                raise ContractError("Unexpected tool asset source")
            if url.query or url.fragment or ".." in Path(unquote(url.path)).parts:
                raise ContractError("Invalid tool asset URL")
            if not re.fullmatch(r"[0-9a-f]{64}", asset["sha256"]):
                raise ContractError("Missing SHA-256")
            if type(asset["bytes"]) is not int or not 0 < asset["bytes"] < 32 * 1024**2:
                raise ContractError("Invalid asset size")
    return data


def current_platform():
    os_name = platform.system().lower()
    arch = {"x86_64": "amd64", "aarch64": "arm64", "arm64": "arm64"}.get(platform.machine())
    if os_name not in {"darwin", "linux"} or not arch:
        raise ContractError("Supported tool platforms: macOS/Linux amd64/arm64")
    return os_name + "-" + arch


def location(name, root=ROOT):
    item = configuration(root)["tools"][name]
    key = "any" if name == "pre-commit" else current_platform()
    asset = item["assets"][key]
    directory = within(
        root,
        ".deermate/engineering-tools/" + name + "/" + item["version"] + "/" + asset["sha256"][:12],
    )
    archive = directory / Path(urlsplit(asset["url"]).path).name
    binary = archive if name == "pre-commit" else directory / name
    return asset, directory, archive, binary


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def member_name(name, root):
    if name == "shellcheck":
        return "shellcheck-v" + configuration(root)["tools"][name]["version"] + "/shellcheck"
    return name


def verified_binary(name, root=ROOT):
    asset, _, archive, binary = location(name, root)
    if not archive.is_file() or archive.is_symlink() or digest(archive) != asset["sha256"]:
        raise ContractError("Pinned tool is missing or its archive checksum changed; install first")
    if name == "pre-commit":
        return [sys.executable, str(archive)]
    with tarfile.open(archive, "r:gz") as source:
        member = source.getmember(member_name(name, root))
        if not member.isfile() or not 0 < member.size < 64 * 1024**2:
            raise ContractError("Invalid executable in tool archive")
        expected = hashlib.sha256(source.extractfile(member).read()).hexdigest()
    if not binary.is_file() or binary.is_symlink() or digest(binary) != expected:
        raise ContractError("Pinned tool executable checksum changed; install first")
    return [str(binary)]


def install(name, root=ROOT):
    asset, directory, archive, binary = location(name, root)
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    if not archive.is_file():
        started = time.monotonic()
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(dir=directory, delete=False) as output:
                temporary = Path(output.name)
                with urlopen(asset["url"], timeout=20) as response:
                    count = 0
                    while chunk := response.read(64 * 1024):
                        count += len(chunk)
                        if count > asset["bytes"] or time.monotonic() - started > 120:
                            raise ContractError("Tool download exceeded its size or time budget")
                        output.write(chunk)
            if temporary.stat().st_size != asset["bytes"] or digest(temporary) != asset["sha256"]:
                raise ContractError("Tool archive checksum or size mismatch")
            os.replace(temporary, archive)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
    if archive.is_symlink() or digest(archive) != asset["sha256"]:
        raise ContractError("Existing tool archive checksum mismatch")
    if name != "pre-commit" and not binary.exists():
        with tarfile.open(archive, "r:gz") as source:
            member = source.getmember(member_name(name, root))
            if not member.isfile() or not 0 < member.size < 64 * 1024**2:
                raise ContractError("Invalid executable in tool archive")
            with binary.open("xb") as output:
                output.write(source.extractfile(member).read())
            binary.chmod(0o755)
    verified_binary(name, root)
    print(f"Verified pinned {name}; installed only in this checkout")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["install", "run"])
    parser.add_argument("name", choices=sorted(REPOSITORIES))
    parser.add_argument("arguments", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    try:
        if args.action == "install":
            if args.arguments:
                raise ContractError("Install accepts only a fixed tool name")
            if args.name == "actionlint":
                install("shellcheck")
            install(args.name)
        else:
            extra = []
            if args.name == "actionlint":
                extra = ["-shellcheck=" + verified_binary("shellcheck")[0]]
            result = subprocess.run(
                [*verified_binary(args.name), *extra, *args.arguments], check=False
            )
            raise SystemExit(result.returncode)
    except (OSError, ValueError, KeyError, tarfile.TarError) as error:
        reason = str(error) if isinstance(error, ContractError) else type(error).__name__
        parser.exit(1, f"Engineering tool failed: {reason}\n")


if __name__ == "__main__":
    main()
