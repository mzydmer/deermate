"""Read-only engineering metadata checks; do not run tools or read runtime data."""

import hashlib
import json
import re
import subprocess
from urllib.parse import unquote, urlsplit

if __package__:
    from .engineering_checks import ROOT, load_registry, within
    from .product_docs import LINK, local_file
else:
    from engineering_checks import ROOT, load_registry, within
    from product_docs import LINK, local_file


def blob(root, revision, path):
    within(root, path)
    return subprocess.check_output(
        ["git", "-C", str(root), "show", revision + ":" + path],
        stderr=subprocess.DEVNULL,
    )


def verify_secret_exceptions(root=ROOT):
    ledger = json.loads(within(root, "docs/engineering/secret-scan-exceptions.json").read_text())
    if set(ledger) != {"schema", "scope", "exceptions"} or ledger["schema"] != 1:
        raise ValueError("Invalid secret-scan ledger")
    fingerprints = set()
    for entry in ledger["exceptions"]:
        if set(entry) != {"fingerprint", "source_path"}:
            raise ValueError("Invalid source-digest exception")
        fingerprint = entry["fingerprint"]
        parts = fingerprint.split(":")
        if (
            len(parts) != 4
            or not re.fullmatch(r"[0-9a-f]{40}", parts[0])
            or parts[2] != "generic-api-key"
            or not parts[3].isdigit()
            or fingerprint in fingerprints
        ):
            raise ValueError("Exceptions must identify one historical finding")
        revision, receipt, _, line = parts
        if not receipt.startswith(("docs/verification/", "docs/research/")) or not receipt.endswith(
            ".json"
        ):
            raise ValueError("Only source-digest evidence receipts qualify")
        source = blob(root, revision, receipt).decode().splitlines()
        index = int(line) - 1
        if index < 0 or index >= len(source):
            raise ValueError("Missing finding line")
        match = re.fullmatch(r'\s*"([^"\n]+)"\s*:\s*"([0-9a-f]{64})",?\s*', source[index])
        if not match:
            raise ValueError("Finding is not a plain source SHA-256")
        field, expected = match.groups()
        path = entry["source_path"]
        if path not in (field, "src/deermate/" + field):
            raise ValueError("Receipt field differs from source path")
        if hashlib.sha256(blob(root, revision, path)).hexdigest() != expected:
            raise ValueError("Historical source digest does not match")
        fingerprints.add(fingerprint)
    ignored = {
        line.strip()
        for line in within(root, ".gitleaksignore").read_text().splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    }
    if ignored != fingerprints:
        raise ValueError("Secret-scan ignore entries must equal independently verified findings")
    return len(fingerprints)


def verify_navigation(root=ROOT):
    sources = [
        "AGENTS.md",
        "CONTRIBUTING.md",
        "docs/STATUS.md",
        "docs/specs/engineering-verification.md",
    ]
    sources += [str(path.relative_to(root)) for path in (root / "docs/engineering").glob("*.md")]
    count = 0
    for name in sources:
        path = local_file(root / name, root, root, "engineering document")
        text = re.sub(r"^```[^\n]*\n.*?^```[^\n]*$", "", path.read_text(), flags=re.M | re.S)
        for match in LINK.finditer(text):
            href = match.group(3)
            url = urlsplit(href)
            if url.scheme == "https" and url.netloc or href.startswith("#"):
                continue
            if url.scheme or url.netloc or url.query or href.startswith("/"):
                raise ValueError("Unsupported engineering navigation target")
            decoded = unquote(url.path)
            if not decoded or re.search(r"[\x00-\x20\\]", decoded):
                raise ValueError("Invalid engineering navigation path")
            local_file(path.parent / decoded, root, root, "engineering navigation target")
            count += 1
    return count


def main():
    load_registry()
    report = {
        "registry": "valid",
        "navigation_targets": verify_navigation(),
        "verified_historical_source_digests": verify_secret_exceptions(),
        "source_size_ratchet": "not-implemented",
    }
    print(json.dumps(report))


if __name__ == "__main__":
    main()
