"""Offline checks for the data and health gates used by the production workflow."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from scripts import production_host as host
from scripts import production_release as release
from scripts.reuse_runtime_images import unchanged_runtime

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
            service: {
                "digest": f"ghcr.io/owner/deermate-{service}@sha256:" + "c" * 64,
                "size_bytes": 12345,
            }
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
    "wrong",
    ["revision", "published", "smoke", "mutable", "other_registry", "nested_path", "invalid_size"],
)
def test_release_ticket_requires_pinned_successful_publish(wrong):
    publish, smoke = receipts()
    payload = release.request_payload(publish, smoke, REPOSITORY, REVISION, 100)
    assert payload["run"] == 100
    if wrong == "invalid_size":
        publish["images"]["frontend"]["size_bytes"] = 0
    elif wrong == "revision":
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


def test_intermittent_health_restarts_consecutive_count(monkeypatch):
    results = iter([True, False, True, True, True])

    def probe(get, marker):
        assert marker == "expected"
        if not next(results):
            raise ValueError("not ready")

    monkeypatch.setattr(release, "probe", probe)
    release.wait_healthy(None, "expected", consecutive=3, interval=0)
    assert list(results) == []


@pytest.mark.parametrize("local", [True, False])
def test_workspace_probe_reads_real_login_page_and_does_not_follow_other_redirects(local):
    seen = []
    target = release.WORKSPACE_LOGIN

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append(self.path)
            if self.path == "/workspace":
                self.send_response(307)
                self.send_header("Location", target)
                self.end_headers()
            else:
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'<script src="/_next/static/login.js"></script>')

    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:

            def visit():
                if local:
                    return host.local_get(
                        "https://example.com", server.server_port, "/workspace", through_edge=False
                    )
                return release.public_get(f"http://127.0.0.1:{server.server_port}", "/workspace")

            assert b"login.js" in visit()[0]
            assert seen == ["/workspace", release.WORKSPACE_LOGIN]
            seen.clear()
            target = "/setup"
            with pytest.raises(ValueError, match="Unexpected workspace"):
                visit()
            assert seen == ["/workspace"]
        finally:
            server.shutdown()
            thread.join()


@pytest.mark.parametrize(
    "path, status, location",
    [
        ("/workspace", 302, release.WORKSPACE_LOGIN),
        ("/workspace", 307, "https://other.example" + release.WORKSPACE_LOGIN),
        ("/workspace", 307, "/login?next=%2Fadmin"),
        ("/workspace", 307, "/login?next=%2Fworkspace&next=other"),
        ("/workspace", 307, ""),
        (release.WORKSPACE_LOGIN, 307, release.WORKSPACE_LOGIN),
        ("/_next/static/app.js", 307, release.WORKSPACE_LOGIN),
    ],
)
def test_probes_reject_unexpected_redirects(path, status, location):
    with pytest.raises(ValueError):
        release.check_response(
            "https://example.com",
            path,
            status,
            {"location": location},
            b"",
            lambda _: pytest.fail("Unsafe redirect followed"),
        )


def test_low_space_stops_before_pull_or_cutover(tmp_path, monkeypatch):
    services = {s: {"image": s} for s in (*release.SERVICES, "init", "edge")}
    current = {
        "name": "deermate-single",
        "services": services,
        "volumes": {"home": {"name": "previous", "external": True}},
    }
    (tmp_path / "bundle.json").write_text(json.dumps({"port": 2027, "upstream_pin": "b" * 40}))
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(host, "config", lambda *a: current)
    monkeypatch.setattr(host, "verify_running", lambda *a: None)
    monkeypatch.setattr(host, "probe", lambda *a: None)
    monkeypatch.setattr(host, "volume_path", lambda v: tmp_path)
    monkeypatch.setattr(host.shutil, "disk_usage", lambda p: type("Disk", (), {"free": 1024**3}))

    def run(*cmd, **kwargs):
        if cmd[0] == "du":
            return "1"
        if cmd[:2] == ("docker", "info"):
            return str(tmp_path)
        if cmd[:3] == ("docker", "image", "inspect"):
            raise host.subprocess.CalledProcessError(1, cmd)
        pytest.fail(f"Unexpected command: {cmd}")

    monkeypatch.setattr(host, "run", run)
    publish, smoke = receipts()
    publish["images"]["frontend"]["size_bytes"] = 1024**3
    payload = release.request_payload(publish, smoke, REPOSITORY, REVISION, 1)
    with pytest.raises(ValueError, match="frontend pull needs"):
        host.deploy(
            1, payload, "https://example.com", confirm=lambda: pytest.fail("premature cutover")
        )
    assert not (tmp_path / "production-ci-pending").exists()


@pytest.mark.parametrize(
    "path",
    [
        "frontend/overlay/src/page.tsx",
        "pyproject.toml",
        "src/deermate/worker.py",
        "docs/assets/readme/deermate-showcase.mp4",
        "scripts/ack_deploy.py",
        "README.md",
        "deploy/ack/gateway-layer.dockerfile",
        "scripts/frontend_overlay.py",
        ".dockerignore",
    ],
)
def test_runtime_reuse_falls_back_for_any_runtime_input(path):
    control_only = ["backend/cmd/deermate/main.go", "scripts/production_host.py"]
    assert unchanged_runtime(control_only)
    assert not unchanged_runtime([*control_only, path])
