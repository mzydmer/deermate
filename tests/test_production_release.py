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


def _make_deploy_harness(tmp_path, monkeypatch, *, fail_direct=False, fail_image_ls=False):
    events = []
    removed_images = []
    publish, smoke = receipts()
    payload = release.request_payload(publish, smoke, REPOSITORY, REVISION, 42)
    marker = f"42/{REVISION}"
    old_images = {
        service: f"ghcr.io/owner/deermate-{service}@sha256:" + "d" * 64
        for service in release.SERVICES
    }
    active_ids = {
        payload["images"][service]: f"sha256:{idx:064x}"
        for idx, service in enumerate(release.SERVICES, start=1)
    }
    old_ids = {
        old_images[service]: f"sha256:{idx:064x}"
        for idx, service in enumerate(release.SERVICES, start=11)
    }
    services = {
        **{s: {"image": old_images[s]} for s in release.SERVICES},
        "init": {"image": old_images["gateway"]},
        "edge": {"image": "caddy@sha256:" + "e" * 64},
    }
    current = {
        "name": "deermate-single",
        "services": services,
        "volumes": {"home": {"name": "previous-home", "external": True}},
    }

    (tmp_path / "releases").mkdir()
    (tmp_path / "previous-home").mkdir()
    (tmp_path / "compose.yaml").write_text("services: old\n")
    (tmp_path / ".env").write_text("OLD=1\n")
    (tmp_path / "bundle.json").write_text(
        json.dumps({"port": 2027, "upstream_pin": "b" * 40})
    )
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(host, "config", lambda *a: current)
    monkeypatch.setattr(host, "verify_running", lambda *a: events.append("verify_running"))
    monkeypatch.setattr(host, "probe", lambda *a: events.append("probe"))
    monkeypatch.setattr(host, "volume_path", lambda v: tmp_path / v)
    monkeypatch.setattr(
        host.shutil, "disk_usage", lambda p: type("Disk", (), {"free": 20 * 1024**3})
    )

    def render_candidate(cur, stage, pl, mk, next_home, next_cache):
        for name in host.FILES:
            (stage / name).write_text(f"{name}:{mk}\n")
        return 2027

    monkeypatch.setattr(host, "render_candidate", render_candidate)

    def wait_healthy(fn, expected=None, **kwargs):
        if expected == marker and fn.__name__ == "direct":
            events.append("wait_healthy_direct")
            if fail_direct:
                raise ValueError("direct health failed")
        elif expected == marker and fn.__name__ == "edge":
            events.append("wait_healthy_edge")
        else:
            events.append("wait_healthy_rollback")

    monkeypatch.setattr(host, "wait_healthy", wait_healthy)

    image_rows = [
        *[
            f"{active_ids[ref]}\tghcr.io/owner/deermate-{svc}\t<none>\tsha256:" + "c" * 64
            for svc, ref in payload["images"].items()
        ],
        *[
            f"{old_ids[ref]}\tghcr.io/owner/deermate-{svc}\t<none>\tsha256:" + "d" * 64
            for svc, ref in old_images.items()
        ],
        f"sha256:{99:064x}\tcaddy\t<none>\tsha256:" + "e" * 64,
        f"sha256:{100:064x}\talpine\tlatest\t<none>",
    ]

    def run(*cmd, capture=False):
        events.append(cmd)
        if cmd[:2] == ("docker", "volume") and cmd[2] in ("rm", "prune"):
            pytest.fail(f"Must never remove or prune volumes: {cmd}")
        if cmd[:2] == ("docker", "system"):
            pytest.fail(f"Must never run docker system command: {cmd}")
        if cmd[0] == "du":
            return "1024\t/var/lib/docker/volumes/previous-home"
        if cmd[:2] == ("docker", "info"):
            return str(tmp_path)
        if cmd[:3] == ("docker", "image", "inspect"):
            if "--format" in cmd:
                refs = cmd[cmd.index("{{.Id}}") + 1 :]
                return "\n".join(active_ids[ref] for ref in refs)
            image = cmd[3]
            return json.dumps(
                [
                    {
                        "RepoDigests": [image],
                        "Architecture": "amd64",
                        "Config": {"Labels": {host.REVISION_LABEL: REVISION}},
                    }
                ]
            )
        if cmd[:3] == ("docker", "volume", "ls"):
            return "previous-home\n"
        if cmd[:2] == ("docker", "ps"):
            return ""
        if cmd[:3] == ("docker", "image", "ls"):
            if fail_image_ls:
                raise host.subprocess.CalledProcessError(1, cmd)
            return "\n".join(image_rows)
        if cmd[:3] == ("docker", "image", "rm"):
            assert "-f" not in cmd and "--force" not in cmd
            events.append(("journal_exists_at_rm", (tmp_path / "production-ci-pending").exists()))
            removed_images.append(cmd[3])
            return None
        return ""

    monkeypatch.setattr(host, "run", run)
    return payload, old_images, events, removed_images


def test_cleanup_old_images_removes_only_unused_deermate_images(monkeypatch, capsys):
    active_images = {
        service: f"ghcr.io/owner/deermate-{service}@sha256:" + "1" * 64
        for service in release.SERVICES
    }
    previous_images = {
        service: f"ghcr.io/owner/deermate-{service}@sha256:" + "2" * 64
        for service in release.SERVICES
    }
    active_ids = {
        active_images[service]: f"sha256:{idx:064x}"
        for idx, service in enumerate(release.SERVICES, start=1)
    }
    rows = [
        *[
            f"{active_ids[ref]}\tghcr.io/owner/deermate-{svc}\t<none>\tsha256:" + "1" * 64
            for svc, ref in active_images.items()
        ],
        f"{active_ids[active_images['frontend']]}\tghcr.io/owner/deermate-frontend\tmain\t<none>",
        *[
            f"sha256:{idx:064x}\tghcr.io/owner/deermate-{svc}\t<none>\tsha256:" + "2" * 64
            for idx, svc in enumerate(release.SERVICES, start=11)
        ],
        f"sha256:{20:064x}\tghcr.io/owner/deermate-frontend\tsha-111111111111\t<none>",
        f"sha256:{30:064x}\tcaddy\t<none>\tsha256:" + "e" * 64,
        f"sha256:{31:064x}\talpine\tlatest\t<none>",
    ]
    rm_calls = []

    def run(*cmd, capture=False):
        if cmd[:2] == ("docker", "volume") or cmd[:2] == ("docker", "system"):
            pytest.fail(f"Forbidden cleanup command: {cmd}")
        if cmd[:3] == ("docker", "image", "inspect"):
            refs = cmd[cmd.index("{{.Id}}") + 1 :]
            return "\n".join(active_ids[ref] for ref in refs)
        if cmd[:3] == ("docker", "image", "ls"):
            return "\n".join(rows)
        if cmd[:3] == ("docker", "image", "rm"):
            assert "-f" not in cmd and "--force" not in cmd
            rm_calls.append(cmd[3])
            if cmd[3] == previous_images["gateway"]:
                raise host.subprocess.CalledProcessError(1, cmd)
            return None
        pytest.fail(f"Unexpected command: {cmd}")

    monkeypatch.setattr(host, "run", run)
    removed = host.cleanup_old_images(active_images, previous_images=previous_images)
    expected_attempted = [
        *previous_images.values(),
        "ghcr.io/owner/deermate-frontend:sha-111111111111",
    ]
    assert rm_calls == expected_attempted
    assert removed == [ref for ref in expected_attempted if ref != previous_images["gateway"]]
    out = capsys.readouterr().out
    assert "Warning: could not remove old image" in out
    assert previous_images["gateway"] in out
    assert "Removed 4 unused DeerMate image(s):" in out


def test_cleanup_old_images_skips_when_active_ids_incomplete(monkeypatch, capsys):
    active_images = {
        service: f"ghcr.io/owner/deermate-{service}@sha256:" + "1" * 64
        for service in release.SERVICES
    }

    def run(*cmd, capture=False):
        if cmd[:3] == ("docker", "image", "inspect"):
            return "sha256:" + "1" * 64
        pytest.fail(f"Should not list or remove images when IDs incomplete: {cmd}")

    monkeypatch.setattr(host, "run", run)
    assert host.cleanup_old_images(active_images) == []
    assert "active image IDs could not be verified" in capsys.readouterr().out


def test_deploy_cleans_old_images_only_after_healthy_edge_and_preserves_rollback_volume(
    tmp_path, monkeypatch
):
    payload, old_images, events, removed_images = _make_deploy_harness(tmp_path, monkeypatch)
    host.deploy(42, payload, "https://example.com", confirm=lambda: events.append("confirm"))

    assert not (tmp_path / "production-ci-pending").exists()
    assert removed_images == list(old_images.values())
    assert all(img not in removed_images for img in payload["images"].values())
    assert not any("caddy" in img for img in removed_images)
    assert ("journal_exists_at_rm", False) in events

    edge_start_idx = events.index((*host.DC, "start", "edge"))
    edge_healthy_idx = events.index("wait_healthy_edge")
    first_rm_idx = next(
        i
        for i, e in enumerate(events)
        if isinstance(e, tuple) and e[:3] == ("docker", "image", "rm")
    )
    assert edge_start_idx < edge_healthy_idx < first_rm_idx

    previous_dirs = list((tmp_path / "releases").glob("ci-42-*/previous"))
    assert len(previous_dirs) == 1
    assert (previous_dirs[0] / "compose.yaml").read_text() == "services: old\n"


def test_deploy_rollback_does_not_clean_old_images(tmp_path, monkeypatch):
    payload, _, events, removed_images = _make_deploy_harness(
        tmp_path, monkeypatch, fail_direct=True
    )
    with pytest.raises(ValueError, match="direct health failed"):
        host.deploy(42, payload, "https://example.com", confirm=lambda: events.append("confirm"))

    assert not (tmp_path / "production-ci-pending").exists()
    assert (tmp_path / "compose.yaml").read_text() == "services: old\n"
    assert removed_images == []
    assert not any(
        isinstance(e, tuple) and e[:3] in (("docker", "image", "ls"), ("docker", "image", "rm"))
        for e in events
    )


def test_deploy_tolerates_post_cutover_cleanup_error(tmp_path, monkeypatch, capsys):
    payload, _, events, removed_images = _make_deploy_harness(
        tmp_path, monkeypatch, fail_image_ls=True
    )
    host.deploy(42, payload, "https://example.com", confirm=lambda: events.append("confirm"))

    assert not (tmp_path / "production-ci-pending").exists()
    assert removed_images == []
    assert "Warning: old image cleanup failed" in capsys.readouterr().out
