"""Queue a verified GHCR publish and check the exact production rollout."""

import argparse
import json
import os
import re
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

TASK = "deermate-single-host-v1"
SERVICES = ("gateway", "control", "frontend", "nginx")
SHA = re.compile(r"[0-9a-f]{40}")
WORKSPACE_LOGIN = "/login?next=%2Fworkspace"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def validate_payload(payload, repository):
    revision = payload["revision"]
    require(SHA.fullmatch(revision) and SHA.fullmatch(payload["upstream"]), "Invalid source SHA")
    require(type(payload["run"]) is int and payload["run"] > 0, "Invalid publisher run")
    require(set(payload["images"]) == set(SERVICES), "Expected four runtime images")
    sizes = payload["size_bytes"]
    require(set(sizes) == set(SERVICES), "Missing image sizes")
    require(all(type(n) is int and n > 0 for n in sizes.values()), "Invalid image sizes")
    owner, _ = repository.lower().split("/")
    for service, image in payload["images"].items():
        prefix = f"ghcr.io/{owner}/deermate-{service}@sha256:"
        require(re.fullmatch(re.escape(prefix) + r"[0-9a-f]{64}", image), "Invalid pinned image")
    return payload


def request_payload(publish, smoke, repository, revision, run_id):
    for receipt in (publish, smoke):
        require(receipt["source_sha"] == revision, "Receipt is for another revision")
        require(receipt["platform"] == "linux/amd64", "Receipt is for another platform")
    require(
        publish["published"] is True
        and publish["ref"] == "refs/heads/main"
        and f"sha-{revision[:12]}" in publish["tags"]
        and smoke["passed"] is True
        and smoke["go_ready"] is True,
        "Production requires published main images and a successful full-stack smoke",
    )
    return validate_payload(
        {
            "revision": revision,
            "upstream": publish["upstream_commit"],
            "run": run_id,
            "size_bytes": {
                service: row["size_bytes"] for service, row in publish["images"].items()
            },
            "images": {service: row["digest"] for service, row in publish["images"].items()},
        },
        repository,
    )


def origin_host(origin):
    host = urlsplit(origin)
    require(
        host.scheme == "https"
        and host.netloc == host.hostname
        and host.path == ""
        and not (host.query or host.fragment),
        "Production origin must be a canonical https:// host",
    )
    return host.hostname


def probe(get, marker=None):
    ready, headers = get("/health/ready")
    require(json.loads(ready)["status"] == "ok", "Go readiness failed")
    require(headers.get("x-deermate-backend") == "go", "Unexpected control backend")
    require(
        headers.get("x-deermate-restore-quarantine") != "true",
        "Existing instance is in restore quarantine",
    )
    if marker is not None:
        require(headers.get("x-deermate-deployment") == marker, "Rollout is not active yet")
    setup, _ = get("/api/v1/auth/setup-status")
    require(json.loads(setup)["needs_setup"] is False, "Existing administrator is unavailable")
    assets = set()
    for route in ("/login", "/workspace"):
        html, _ = get(route)
        page_assets = re.findall(rb'["\'](/_next/static/[^"\'<>\s]+\.js)["\']', html)
        require(page_assets, f"Missing frontend JS on {route}")
        assets.update(page_assets)
    for asset in sorted(assets):
        body, headers = get(asset.decode("ascii"))
        require(
            body and "javascript" in headers.get("content-type", ""), "Frontend JS is unavailable"
        )


def wait_healthy(get, marker=None, *, consecutive=1, timeout=45, interval=3):
    deadline = time.monotonic() + timeout
    passed = 0
    while True:
        try:
            probe(get, marker)
        except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
            passed = 0
            print(f"Health check pending: {error}", flush=True)
        else:
            passed += 1
            if passed == consecutive:
                return
        if time.monotonic() + interval >= deadline:
            raise TimeoutError("Timed out waiting for sustained deployment health")
        time.sleep(interval)


def check_response(origin, path, status, headers, body, get):
    # Both the old (200) and new (307) entries must pass during the upgrade
    # and any rollback. Never request an arbitrary server-provided URL.
    if status == 307 and path == "/workspace":
        require(
            headers.get("location") in (WORKSPACE_LOGIN, origin + WORKSPACE_LOGIN),
            "Unexpected workspace login redirect",
        )
        return get(WORKSPACE_LOGIN)
    require(status == 200, f"Unexpected HTTP {status} for {path}")
    return body, headers


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def public_get(origin, path):
    request = urllib.request.Request(origin + path, headers={"Cache-Control": "no-cache"})
    try:
        response = urllib.request.build_opener(NoRedirect).open(request, timeout=10)
    except urllib.error.HTTPError as error:
        if error.code != 307:
            raise
        response = error
    with response:
        return check_response(
            origin,
            path,
            response.status,
            {k.lower(): v for k, v in response.headers.items()},
            response.read(8 * 1024**2),
            lambda target: public_get(origin, target),
        )


def gh(path, data=None):
    args = ["gh", "api", path]
    if data is not None:
        args += ["--method", "POST", "--input", "-"]
    result = subprocess.run(
        args,
        text=True,
        capture_output=True,
        check=True,
        input=json.dumps(data) if data is not None else None,
    )
    return json.loads(result.stdout)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--receipt-dir", required=True, type=Path)
    parser.add_argument("--origin", required=True)
    args = parser.parse_args()
    origin_host(args.origin)
    repo = os.environ["GITHUB_REPOSITORY"]
    sha = os.environ["GITHUB_SHA"]
    run_id = int(os.environ["GITHUB_RUN_ID"])
    payload = request_payload(
        json.loads((args.receipt_dir / "publish-receipt.json").read_text()),
        json.loads((args.receipt_dir / "workspace-smoke.json").read_text()),
        repo,
        sha,
        run_id,
    )

    prefix = f"repos/{repo}"
    # Require this exact main SHA to pass the regular main CI before requesting deployment.
    for _ in range(45):
        checks = gh(f"{prefix}/actions/workflows/ci.yml/runs?branch=main&event=push&head_sha={sha}")
        runs = checks["workflow_runs"]
        if runs and runs[0]["conclusion"] == "success":
            break
        require(
            not runs or runs[0]["status"] != "completed",
            "DeerMate checks failed on the selected commit",
        )
        time.sleep(20)
    else:
        raise SystemExit("Timed out waiting for DeerMate checks on this commit")

    require(gh(f"{prefix}/git/ref/heads/main")["object"]["sha"] == sha, "main advanced")
    deploy = gh(
        f"{prefix}/deployments",
        {
            "ref": sha,
            "task": TASK,
            "environment": "production",
            "payload": payload,
            "auto_merge": False,
            "required_contexts": [],
            "production_environment": True,
        },
    )
    deploy_id = deploy["id"]
    print(f"Deployment #{deploy_id} requested for {sha}", flush=True)
    statuses = f"{prefix}/deployments/{deploy_id}/statuses"
    gh(statuses, {"state": "in_progress", "auto_inactive": False})
    state = "failure"
    try:
        wait_healthy(
            lambda path: public_get(args.origin, path),
            f"{deploy_id}/{sha}",
            consecutive=3,
            timeout=4 * 60 * 60,
            interval=15,
        )
        state = "success"
        print(f"Verified readiness, account setup, login, workspace and JS for {sha}")
    finally:
        gh(statuses, {"state": state, "environment_url": args.origin, "auto_inactive": False})


if __name__ == "__main__":
    main()
