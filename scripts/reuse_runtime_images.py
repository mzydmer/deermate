"""Reuse immutable frontend/gateway layers from a verified main build before the release smoke."""

import argparse
import json
import re
import subprocess
import tempfile
from pathlib import Path

if __package__:
    from .production_release import SHA, gh, require
else:
    from production_release import SHA, gh, require


# Everything outside these non-runtime changes forces a fresh runtime build. In particular
# the upstream pin, packaging, Dockerfiles, overlay, assets and build tooling are inputs.
RELEASE_FILES = {
    ".github/workflows/ghcr-images.yml",
    "deploy/single-host/deermate-production.service",
    "deploy/single-host/deermate-production.timer",
    "docs/EVOLUTION.md",
    "docs/STATUS.md",
    "docs/single-host.md",
    "scripts/ghcr_images.py",
    "scripts/production_host.py",
    "scripts/production_release.py",
    "scripts/reuse_runtime_images.py",
}


def unchanged_runtime(paths):
    return all(
        path in RELEASE_FILES or path.startswith(("backend/", "tests/", "docs/change-notes/"))
        for path in paths
    )


def inspect(image):
    return json.loads(subprocess.check_output(["docker", "image", "inspect", image]))[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", type=int, required=True)
    parser.add_argument("--repository", required=True)
    parser.add_argument("--plan", type=Path, required=True)
    args = parser.parse_args()
    plan = json.loads(args.plan.read_text())
    run = gh(f"repos/{args.repository}/actions/runs/{args.run}")
    sha = run["head_sha"]
    require(
        SHA.fullmatch(sha)
        and run["head_repository"]["full_name"].lower() == args.repository.lower()
        and run["path"] == ".github/workflows/ghcr-images.yml"
        and run["head_branch"] == "main"
        and run["event"] in {"push", "workflow_dispatch"}
        and run["conclusion"] == "success",
        "Expected a successful main publisher from this repository",
    )
    subprocess.run(["git", "merge-base", "--is-ancestor", sha, plan["source_sha"]], check=True)
    diff = subprocess.check_output(
        ["git", "diff", "--no-renames", "--name-only", "-z", sha, plan["source_sha"]]
    )
    if not unchanged_runtime(diff.decode().split("\0")[:-1]):
        print("Runtime inputs changed; using the newly built images.")
        return

    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(
            [
                "gh",
                "run",
                "download",
                str(args.run),
                "--repo",
                args.repository,
                "--name",
                f"ghcr-images-{sha}",
                "--dir",
                tmp,
            ],
            check=True,
        )
        publish = json.loads((Path(tmp) / "ghcr/publish-receipt.json").read_text())
        smoke = json.loads((Path(tmp) / "ghcr/workspace-smoke.json").read_text())
    build = json.loads((args.plan.parent.parent / "ack/build-receipt.json").read_text())
    require(
        publish["published"] is True
        and publish["ref"] == "refs/heads/main"
        and publish["source_sha"] == smoke["source_sha"] == sha
        and publish["platform"] == smoke["platform"] == "linux/amd64"
        and publish["upstream_commit"] == build["upstream_commit"]
        and smoke["passed"] is True
        and smoke["go_ready"] is True,
        "Base receipts do not describe a verified release",
    )
    bases = {}
    for service in ("frontend", "gateway"):
        base = publish["images"][service]["digest"]
        prefix = f"ghcr.io/{args.repository.split('/')[0].lower()}/deermate-{service}@sha256:"
        require(re.fullmatch(re.escape(prefix) + "[0-9a-f]{64}", base), "Unexpected runtime base")
        subprocess.run(["docker", "pull", "--quiet", "--platform", "linux/amd64", base], check=True)
        previous = inspect(base)
        revision_label = "org.opencontainers.image.revision"
        require(previous["Config"]["Labels"][revision_label] == sha, "Base revision mismatch")
        target = plan["images"][service]
        labels = {
            revision_label: plan["source_sha"],
            "org.opencontainers.image.base.digest": base.split("@")[1],
        }
        cmd = [
            "docker",
            "buildx",
            "build",
            "--load",
            "--platform",
            "linux/amd64",
            "--provenance=false",
            "--sbom=false",
            "--network=none",
            "--tag",
            target,
        ]
        for key, value in labels.items():
            cmd += ["--label", f"{key}={value}"]
        subprocess.run([*cmd, "-"], input=f"FROM {base}\n", text=True, check=True)
        result = inspect(target)
        require(
            result["RootFS"]["Layers"] == previous["RootFS"]["Layers"], "Runtime layers changed"
        )
        require(
            all(result["Config"]["Labels"].get(k) == v for k, v in labels.items()),
            "Missing image provenance",
        )
        bases[service] = base
    (args.plan.parent / "runtime-base.json").write_text(
        json.dumps({"run": args.run, "source_sha": sha, "images": bases}, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
