"""Offline checks for the data and health gates used by the production workflow."""

import json

import pytest

from scripts import production_release as release

REVISION = "a" * 40
REPOSITORY = "owner/deermate"


def receipts():
    publish = {
        "source_sha": REVISION,
        "upstream_commit": "b" * 40,
        "platform": "linux/amd64",
        "published": True,
        "ref": "refs/heads/main",
        "tags": ["main", f"sha-{REVISION[:12]}"],
        "images": {
            service: {"digest": f"ghcr.io/owner/deermate-{service}@sha256:" + "c" * 64}
            for service in release.SERVICES
        },
    }
    smoke = {
        "source_sha": REVISION,
        "platform": "linux/amd64",
        "passed": True,
        "go_ready": True,
    }
    return publish, smoke


@pytest.mark.parametrize(
    "wrong", ["revision", "published", "smoke", "mutable", "other_registry", "nested_path"]
)
def test_release_ticket_requires_pinned_successful_publish(wrong):
    publish, smoke = receipts()
    payload = release.request_payload(publish, smoke, REPOSITORY, REVISION, 100)
    assert payload["run"] == 100
    if wrong == "revision":
        smoke["source_sha"] = "0" * 40
    elif wrong == "published":
        publish["published"] = False
    elif wrong == "smoke":
        smoke["passed"] = False
    elif wrong == "mutable":
        publish["images"]["nginx"]["digest"] = "ghcr.io/owner/deermate-nginx:main"
    elif wrong == "nested_path":
        publish["images"]["nginx"]["digest"] = publish["images"]["nginx"]["digest"].replace(
            "owner/", "owner/deermate/"
        )
    elif wrong == "other_registry":
        publish["images"]["nginx"]["digest"] = publish["images"]["nginx"]["digest"].replace(
            "ghcr.io", "other.example"
        )
    with pytest.raises(ValueError):
        release.request_payload(publish, smoke, REPOSITORY, REVISION, 100)


@pytest.mark.parametrize("wrong", ["old_deployment", "setup_needed", "missing_asset", "quarantine"])
def test_public_probe_requires_exact_deployment_and_initialized_app(wrong):
    marker = "42/" + REVISION
    headers = {"x-deermate-backend": "go", "x-deermate-deployment": marker}
    routes = {
        "/health/ready": (b'{"status":"ok"}', headers),
        "/api/v1/auth/setup-status": (b'{"needs_setup":false}', {}),
        "/login": (b'<script src="/_next/static/app.js"></script>', {}),
        "/workspace": (b'<script src="/_next/static/app.js"></script>', {}),
        "/_next/static/app.js": (b"window.start()", {"content-type": "application/javascript"}),
    }
    release.probe(routes.__getitem__, marker)
    if wrong == "old_deployment":
        headers["x-deermate-deployment"] = "41/" + REVISION
    elif wrong == "setup_needed":
        routes["/api/v1/auth/setup-status"] = (json.dumps({"needs_setup": True}).encode(), {})
    elif wrong == "missing_asset":
        routes["/_next/static/app.js"] = (b"<html>Fallback</html>", {"content-type": "text/html"})
    elif wrong == "quarantine":
        headers["x-deermate-restore-quarantine"] = "true"
    with pytest.raises(ValueError):
        release.probe(routes.__getitem__, marker)
