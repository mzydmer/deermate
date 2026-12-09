#!/usr/bin/env python3
"""Plan, publish after smoke verification, and pull DeerMate GHCR container images."""

import argparse
import json
import re
import subprocess
import sys
import time
from pathlib import Path

REGISTRY_HOST = "ghcr.io"
PUBLISHED_COMPONENTS = ("control", "gateway", "frontend", "nginx")
OWNER_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$")
SHA_RE = re.compile(r"^[0-9a-f]{40}$")
TAG_RE = re.compile(r"^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$")
IMAGE_REF_RE = re.compile(
    r"^[a-zA-Z0-9][a-zA-Z0-9.:-]*/[a-z0-9][a-z0-9._/-]*:[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$"
)


def _default_runner(argv):
    result = subprocess.run(argv, text=True, capture_output=True)
    if result.returncode != 0:
        if result.stdout:
            sys.stderr.write(result.stdout)
            if not result.stdout.endswith("\n"):
                sys.stderr.write("\n")
        if result.stderr:
            sys.stderr.write(result.stderr)
            if not result.stderr.endswith("\n"):
                sys.stderr.write("\n")
        raise subprocess.CalledProcessError(
            result.returncode,
            argv,
            output=result.stdout,
            stderr=result.stderr,
        )
    return result.stdout


def _push_with_retry(
    run,
    ref: str,
    *,
    retries: int = 3,
    retry_delay: float = 3.0,
    sleep=time.sleep,
) -> None:
    attempts = max(1, retries)
    for attempt in range(1, attempts + 1):
        if attempt == 1:
            print(f"Pushing {ref}", flush=True)
        try:
            run(["docker", "push", ref])
            return
        except subprocess.CalledProcessError as exc:
            if attempt >= attempts:
                raise
            sys.stderr.write(
                f"Retrying docker push {ref} (attempt {attempt + 1}/{attempts}) "
                f"after exit {exc.returncode}\n"
            )
            sleep(retry_delay * attempt)


def normalize_owner(owner: str) -> str:
    candidate = owner.strip().lower()
    if not OWNER_RE.fullmatch(candidate):
        raise ValueError(f"Invalid GitHub owner/namespace for GHCR: {owner!r}")
    return candidate


def plan_tags(*, owner: str, sha: str, ref: str, publish_moving_tag: bool = True) -> dict:
    normalized_owner = normalize_owner(owner)
    if not SHA_RE.fullmatch(sha):
        raise ValueError(f"Expected 40-character lowercase Git SHA, got: {sha!r}")
    registry = f"{REGISTRY_HOST}/{normalized_owner}"
    primary_tag = f"sha-{sha[:12]}"
    if ref == "refs/heads/main":
        publish_allowed = True
        extra_tags = ["main"] if publish_moving_tag else []
    elif ref == "refs/tags/latest":
        raise ValueError(f"Refusing mutable :latest tag for GHCR publish: {ref!r}")
    elif ref.startswith("refs/tags/v"):
        tag_name = ref.removeprefix("refs/tags/")
        if (
            not tag_name
            or tag_name == "latest"
            or "/" in tag_name
            or ".." in tag_name
            or not TAG_RE.fullmatch(tag_name)
        ):
            raise ValueError(f"Invalid release tag for GHCR publish: {ref!r}")
        publish_allowed = True
        extra_tags = [tag_name]
    else:
        publish_allowed = False
        extra_tags = []
    all_tags = [primary_tag, *extra_tags]
    return {
        "schema_version": 1,
        "registry": registry,
        "owner": normalized_owner,
        "source_sha": sha,
        "ref": ref,
        "primary_tag": primary_tag,
        "extra_tags": extra_tags,
        "all_tags": all_tags,
        "publish_allowed": publish_allowed,
        "components": list(PUBLISHED_COMPONENTS),
        "images": {
            component: f"{registry}/deermate-{component}:{primary_tag}"
            for component in PUBLISHED_COMPONENTS
        },
    }


def write_github_output(plan: dict, path: Path) -> None:
    lines = [
        f"registry={plan['registry']}",
        f"owner={plan['owner']}",
        f"primary_tag={plan['primary_tag']}",
        f"publish_allowed={'true' if plan['publish_allowed'] else 'false'}",
        f"all_tags={','.join(plan['all_tags'])}",
    ]
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n")


def extract_repo_digest(repo_digests: list[str], registry: str, component: str) -> str:
    prefix = f"{registry}/deermate-{component}@sha256:"
    for entry in repo_digests:
        if isinstance(entry, str) and entry.startswith(prefix):
            return entry
    raise ValueError(f"Missing pushed GHCR RepoDigest with prefix {prefix!r}")


def _render_summary(receipt: dict) -> str:
    registry = receipt["registry"]
    primary_tag = receipt["tags"][0]
    owner = registry.split("/", 1)[1]
    lines = [
        "### GHCR Container Images",
        "",
        f"- Source SHA: `{receipt['source_sha']}`",
        f"- Ref: `{receipt['ref']}`",
        f"- Platform: `{receipt['platform']}`",
        f"- Upstream commit: `{receipt['upstream_commit']}`",
        f"- Published: `{receipt['published']}`",
        "",
        "| Component | Primary Ref | Tags | Digest |",
        "| --- | --- | --- | --- |",
    ]
    for component, info in receipt["images"].items():
        tags_text = ", ".join(f"`{t}`" for t in info["tags"])
        lines.append(f"| `{component}` | `{info['primary']}` | {tags_text} | `{info['digest']}` |")
    lines.extend(
        [
            "",
            "#### Quick Single-Host Pull",
            "```bash",
            (
                f"python scripts/ack_deploy.py init --registry {registry} "
                f"--context no-cluster --tag {primary_tag}"
            ),
            (
                "python scripts/single_host.py --images-config .deermate/ack/config.yaml "
                "--output .deermate/single-host --port 2027"
            ),
            f"python scripts/ghcr_images.py pull --owner {owner} --tag {primary_tag}",
            "./.deermate/single-host/start.sh",
            "```",
            "",
        ]
    )
    return "\n".join(lines)


def publish(
    *,
    plan: dict,
    build_receipt_path: Path,
    receipt_out: Path,
    summary_out: Path | None = None,
    dry_run: bool = False,
    runner=None,
    push_retries: int = 3,
    retry_delay: float = 3.0,
    sleep=time.sleep,
) -> dict:
    build_receipt = json.loads(build_receipt_path.read_text(encoding="utf-8"))
    built_images = build_receipt.get("images") or {}
    for component in PUBLISHED_COMPONENTS:
        expected = plan["images"][component]
        actual = built_images.get(component)
        if actual != expected:
            raise ValueError(
                f"Build receipt mismatch for {component}: expected {expected!r}, got {actual!r}"
            )
    if not dry_run and not plan.get("publish_allowed"):
        raise ValueError("Publishing to GHCR is only allowed from main or v* tags")

    run = runner or _default_runner
    registry = plan["registry"]
    published_images = {}
    for component in PUBLISHED_COMPONENTS:
        source_ref = plan["images"][component]
        refs = [source_ref]
        if not dry_run:
            _push_with_retry(
                run,
                source_ref,
                retries=push_retries,
                retry_delay=retry_delay,
                sleep=sleep,
            )
        for extra_tag in plan.get("extra_tags", []):
            extra_ref = f"{registry}/deermate-{component}:{extra_tag}"
            refs.append(extra_ref)
            if not dry_run:
                run(["docker", "tag", source_ref, extra_ref])
                _push_with_retry(
                    run,
                    extra_ref,
                    retries=push_retries,
                    retry_delay=retry_delay,
                    sleep=sleep,
                )
        if dry_run:
            digest = "dry-run"
            size = None
        else:
            metadata = json.loads(run(["docker", "image", "inspect", source_ref]))[0]
            digest = extract_repo_digest(metadata["RepoDigests"], registry, component)
            # Containerd can report only stored (compressed) content through image inspect.
            # The smoke run has unpacked the image, so history also measures its mounted layers.
            history = run(
                [
                    "docker",
                    "image",
                    "history",
                    "--human=false",
                    "--no-trunc",
                    "--format",
                    "{{.Size}}",
                    source_ref,
                ]
            )
            expanded = sum(int(line) for line in history.splitlines())
            if expanded <= 0:
                raise ValueError(f"No unpacked layer sizes for {source_ref}")
            size = max(metadata["Size"], expanded)
        published_images[component] = {
            "primary": source_ref,
            "tags": list(plan["all_tags"]),
            "refs": refs,
            "digest": digest,
            "size_bytes": size,
        }

    receipt = {
        "schema_version": 1,
        "registry": registry,
        "source_sha": plan["source_sha"],
        "ref": plan["ref"],
        "upstream_commit": build_receipt.get("upstream_commit", ""),
        "platform": build_receipt.get("platform", ""),
        "tags": list(plan["all_tags"]),
        "published": not dry_run,
        "images": published_images,
    }
    receipt_out.parent.mkdir(parents=True, exist_ok=True)
    receipt_out.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    if summary_out is not None:
        summary_out.parent.mkdir(parents=True, exist_ok=True)
        with summary_out.open("a", encoding="utf-8") as handle:
            handle.write(_render_summary(receipt))
    return receipt


def _validate_image_ref(ref: object) -> str:
    if not isinstance(ref, str) or not IMAGE_REF_RE.fullmatch(ref):
        raise ValueError(f"Invalid container image reference: {ref!r}")
    if ref.endswith(":latest"):
        raise ValueError(f"Refusing mutable :latest tag: {ref!r}")
    return ref


def resolve_pull_images(
    *, bundle: Path | None = None, owner: str | None = None, tag: str | None = None
) -> list[str]:
    has_bundle = bundle is not None
    has_owner_or_tag = owner is not None or tag is not None
    if has_bundle == has_owner_or_tag:
        raise ValueError("Specify either --bundle or both --owner and --tag")
    if has_bundle:
        bundle_file = bundle / "bundle.json"
        bundle_data = json.loads(bundle_file.read_text(encoding="utf-8"))
        images = bundle_data.get("images")
        if not isinstance(images, dict):
            raise ValueError("bundle.json missing images mapping")
        keys = (
            "DEERMATE_CONTROL_IMAGE",
            "DEERMATE_GATEWAY_IMAGE",
            "DEERMATE_FRONTEND_IMAGE",
            "DEERMATE_NGINX_IMAGE",
        )
        return [_validate_image_ref(images.get(key)) for key in keys]

    if owner is None or tag is None:
        raise ValueError("Both --owner and --tag are required when --bundle is omitted")
    normalized_owner = normalize_owner(owner)
    if tag == "latest" or not TAG_RE.fullmatch(tag):
        raise ValueError(f"Invalid image tag: {tag!r}")
    return [
        f"{REGISTRY_HOST}/{normalized_owner}/deermate-{component}:{tag}"
        for component in PUBLISHED_COMPONENTS
    ]


def pull_images(
    *,
    bundle: Path | None = None,
    owner: str | None = None,
    tag: str | None = None,
    runner=None,
) -> list[str]:
    refs = resolve_pull_images(bundle=bundle, owner=owner, tag=tag)
    run = runner or _default_runner
    for ref in refs:
        run(["docker", "pull", ref])
    return refs


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)

    plan_cmd = sub.add_parser("plan", help="Compute deterministic GHCR image names and tags")
    plan_cmd.add_argument("--owner", required=True)
    plan_cmd.add_argument("--sha", required=True)
    plan_cmd.add_argument("--ref", required=True)
    plan_cmd.add_argument("--no-moving-tag", action="store_true")
    plan_cmd.add_argument("--output", type=Path, required=True)
    plan_cmd.add_argument("--github-output", type=Path)

    pub_cmd = sub.add_parser("publish", help="Tag and push verified built images to GHCR")
    pub_cmd.add_argument("--plan", type=Path, required=True)
    pub_cmd.add_argument("--build-receipt", type=Path, required=True)
    pub_cmd.add_argument("--receipt", type=Path, required=True)
    pub_cmd.add_argument("--summary", type=Path)
    pub_cmd.add_argument("--dry-run", action="store_true")

    pull_cmd = sub.add_parser("pull", help="Pull the four DeerMate runtime images")
    pull_cmd.add_argument("--bundle", type=Path)
    pull_cmd.add_argument("--owner")
    pull_cmd.add_argument("--tag")

    args = parser.parse_args()
    if args.action == "plan":
        plan = plan_tags(
            owner=args.owner,
            sha=args.sha,
            ref=args.ref,
            publish_moving_tag=not args.no_moving_tag,
        )
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")
        if args.github_output is not None:
            write_github_output(plan, args.github_output)
    elif args.action == "publish":
        plan = json.loads(args.plan.read_text(encoding="utf-8"))
        publish(
            plan=plan,
            build_receipt_path=args.build_receipt,
            receipt_out=args.receipt,
            summary_out=args.summary,
            dry_run=args.dry_run,
        )
    elif args.action == "pull":
        refs = pull_images(bundle=args.bundle, owner=args.owner, tag=args.tag)
        for ref in refs:
            print(f"Pulled {ref}")


if __name__ == "__main__":
    main()
