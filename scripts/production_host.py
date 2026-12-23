"""Poll the repository's production requests and upgrade an initialized single host."""

import argparse
import copy
import fcntl
import json
import os
import re
import shutil
import subprocess
import tempfile
import urllib.request
from datetime import UTC, datetime, timedelta
from pathlib import Path

if __package__:
    from .production_release import (
        SERVICES,
        TASK,
        check_response,
        origin_host,
        probe,
        require,
        validate_payload,
        wait_healthy,
    )
else:
    from production_release import (
        SERVICES,
        TASK,
        check_response,
        origin_host,
        probe,
        require,
        validate_payload,
        wait_healthy,
    )

FILES = ("compose.yaml", ".env", "bundle.json")
DC = ("docker", "compose", "--env-file", ".env", "-f", "compose.yaml")
REVISION_LABEL = "org.opencontainers.image.revision"
DEPLOYMENT_ENV = "DEERMATE_DEPLOYMENT"


def run(*args, capture=False):
    result = subprocess.run(
        args,
        check=True,
        text=True,
        stdout=subprocess.PIPE if capture else None,
    )
    return result.stdout.strip() if capture else None


def config(*options):
    return json.loads(
        run("docker", "compose", *options, "config", "--format", "json", capture=True)
    )


def inspect(project, service):
    return json.loads(run("docker", "inspect", f"{project}-{service}-1", capture=True))[0]


def volume_path(volume):
    data = json.loads(run("docker", "volume", "inspect", volume, capture=True))[0]
    require(data["Driver"] == "local" and not data.get("Options"), "Unexpected data volume driver")
    return Path(data["Mountpoint"])


def replace(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=f".{path.name}.", delete=False) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, path)


def request(repository, last_id, *, max_age=timedelta(minutes=10)):
    prefix = "https://api.github.com/repos/" + repository

    def get(path):
        req = urllib.request.Request(
            prefix + path, headers={"Accept": "application/vnd.github+json"}
        )
        with urllib.request.urlopen(req, timeout=15) as response:
            return json.load(response)

    requests = get(f"/deployments?environment=production&task={TASK}&per_page=1")
    if not requests:
        return None
    deployment = requests[0]
    if deployment["id"] <= last_id:
        return None
    age = datetime.now(UTC) - datetime.fromisoformat(deployment["created_at"])
    if not timedelta(0) <= age <= max_age:
        return None
    require(
        deployment["task"] == TASK
        and deployment["environment"] == "production"
        and deployment["creator"]["login"] == "github-actions[bot]",
        "Unexpected production request source",
    )
    payload = validate_payload(deployment["payload"], repository)
    require(deployment["sha"] == payload["revision"], "Deployment SHA mismatch")
    workflow = get(f"/actions/runs/{payload['run']}")
    require(
        workflow["path"] == ".github/workflows/ghcr-images.yml"
        and workflow["event"] == "workflow_dispatch"
        and workflow["head_branch"] == "main"
        and workflow["head_repository"]["full_name"].lower() == repository.lower()
        and workflow["status"] == "in_progress"
        and workflow["head_sha"] == payload["revision"],
        "Expected a running main-branch publisher in this repository",
    )
    publish_jobs = get(f"/actions/runs/{payload['run']}/jobs?per_page=30")["jobs"]
    require(
        any(
            job["name"] == "build-and-publish" and job["conclusion"] == "success"
            for job in publish_jobs
        ),
        "Publisher job is missing or unsuccessful",
    )
    main = get("/git/ref/heads/main")
    require(main["object"]["sha"] == payload["revision"], "main advanced")
    return deployment["id"], payload


def local_get(origin, port, path, *, through_edge):
    host = origin_host(origin)
    if through_edge:
        args = ["--connect-to", f"{host}:443:127.0.0.1:443", origin + path]
    else:
        args = [
            "-H",
            f"Host: {host}",
            "-H",
            "X-Forwarded-Proto: https",
            f"http://127.0.0.1:{port}{path}",
        ]
    with tempfile.NamedTemporaryFile() as headers_file:
        result = subprocess.run(
            [
                "curl",
                "--silent",
                "--show-error",
                "--fail",
                "--max-time",
                "10",
                "--dump-header",
                headers_file.name,
                "--write-out",
                "%{http_code}",
                *args,
            ],
            check=True,
            capture_output=True,
        ).stdout
        headers = dict(
            (k.lower(), v.strip())
            for line in Path(headers_file.name).read_text().splitlines()
            if ":" in line
            for k, v in [line.split(":", 1)]
        )
    return check_response(
        origin,
        path,
        int(result[-3:]),
        headers,
        result[:-3],
        lambda target: local_get(origin, port, target, through_edge=through_edge),
    )


def render_candidate(current, stage, payload, marker, next_home, next_cache):
    compose = Path("compose.yaml").read_text()
    env = Path(".env").read_text()
    bundle = json.loads(Path("bundle.json").read_text())
    require(
        bundle["upstream_pin"] == payload["upstream"], "Upstream changed; regenerate the bundle"
    )
    expected = copy.deepcopy(current)
    for service, image in payload["images"].items():
        old = current["services"][service]["image"]
        occurrences = 2 if service == "gateway" else 1
        require(compose.count(old) == occurrences and env.count(old) == 1, "Unexpected image pin")
        compose = compose.replace(old, image)
        env = env.replace(old, image)
        key = f"DEERMATE_{service.upper()}_IMAGE"
        require(bundle["images"][key] == old, "Bundle image mismatch")
        bundle["images"][key] = image
        if f"{service}_revision" in bundle:
            bundle[f"{service}_revision"] = payload["revision"]
        expected["services"][service]["image"] = image
    expected["services"]["init"]["image"] = payload["images"]["gateway"]
    bundle["application_revision"] = payload["revision"]

    for key, name in (("home", next_home), ("frontend-cache", next_cache)):
        previous = current["volumes"][key]["name"]
        compose, count = re.subn(
            r"(?m)^([ \t]*name:[ \t]*)" + re.escape(previous) + "$",
            lambda match, name=name: match[1] + name,
            compose,
        )
        require(count == 1, f"Unexpected binding for {key}")
        expected["volumes"][key]["name"] = name

    pattern = r"(?m)^([ \t]*)" + DEPLOYMENT_ENV + r":.*$"
    compose, count = re.subn(pattern, lambda m: f"{m[1]}{DEPLOYMENT_ENV}: {marker}", compose)
    if count == 0:
        compose, count = re.subn(
            r"(?m)^([ \t]*)DEERMATE_ALLOWED_HOSTS:.*$",
            lambda m: f"{m[0]}\n{m[1]}{DEPLOYMENT_ENV}: {marker}",
            compose,
        )
    require(count == 1, "Cannot bind the deployment identifier to the control service")
    expected["services"]["control"]["environment"][DEPLOYMENT_ENV] = marker

    (stage / "compose.yaml").write_text(compose)
    (stage / ".env").write_text(env)
    (stage / "bundle.json").write_text(json.dumps(bundle, indent=2) + "\n")
    candidate = config(
        "--project-directory",
        str(Path.cwd()),
        "--env-file",
        str(stage / ".env"),
        "-f",
        str(stage / "compose.yaml"),
    )
    require(candidate == expected, "Unexpected effective Compose changes")
    return bundle["port"]


def verify_running(project, current, images):
    for service, image in images.items():
        data = inspect(project, service)
        require(data["Config"]["Image"] == image, f"Unexpected running image for {service}")
        require(data["State"]["Health"]["Status"] == "healthy", f"{service} is unhealthy")
        if service in ("gateway", "control"):
            name = current["volumes"]["home"]["name"]
            require(any(m.get("Name") == name for m in data["Mounts"]), "Unexpected data mount")


def _image_repository(ref):
    name = ref.split("@", 1)[0]
    tail = name.rsplit("/", 1)[-1]
    if ":" in tail:
        return name.rsplit(":", 1)[0]
    return name


def cleanup_old_images(active_images, previous_images=None):
    keep_refs = set(active_images.values())
    managed_repos = {_image_repository(ref) for ref in keep_refs}
    if previous_images:
        managed_repos.update(_image_repository(ref) for ref in previous_images.values())

    sorted_keep = sorted(keep_refs)
    raw_keep_ids = run(
        "docker", "image", "inspect", "--format", "{{.Id}}", *sorted_keep, capture=True
    )
    keep_id_lines = [line.strip() for line in raw_keep_ids.splitlines() if line.strip()]
    if len(keep_id_lines) != len(sorted_keep):
        print(
            "Warning: skipping old image cleanup because active image IDs could not be verified",
            flush=True,
        )
        return []
    keep_ids = set(keep_id_lines)

    rows = run(
        "docker",
        "image",
        "ls",
        "--digests",
        "--no-trunc",
        "--format",
        "{{.ID}}\t{{.Repository}}\t{{.Tag}}\t{{.Digest}}",
        capture=True,
    )
    seen = set()
    targets = []
    for line in rows.splitlines():
        if not line.strip():
            continue
        parts = line.split("\t")
        if len(parts) != 4:
            continue
        image_id, repo, tag, digest = parts
        if repo not in managed_repos or image_id in keep_ids:
            continue
        if tag and tag != "<none>":
            ref = f"{repo}:{tag}"
        elif digest and digest != "<none>":
            ref = f"{repo}@{digest}"
        else:
            ref = image_id
        if ref in keep_refs or ref in seen:
            continue
        seen.add(ref)
        targets.append(ref)

    removed = []
    failed = []
    for ref in targets:
        try:
            run("docker", "image", "rm", ref)
            removed.append(ref)
        except (subprocess.CalledProcessError, OSError) as error:
            failed.append((ref, str(error)))

    if removed:
        print(
            f"Removed {len(removed)} unused DeerMate image(s): {', '.join(removed)}",
            flush=True,
        )
    for ref, error in failed:
        print(f"Warning: could not remove old image {ref}: {error}", flush=True)
    return removed


def deploy(deploy_id, payload, origin, *, confirm):
    marker = f"{deploy_id}/{payload['revision']}"
    current = config("--env-file", ".env", "-f", "compose.yaml")
    project = current["name"]
    require(project == "deermate-single", "Unexpected Compose project")
    require(set(current["services"]) == {*SERVICES, "init", "edge"}, "Unexpected Compose services")
    require(current["volumes"]["home"].get("external"), "Expected a preserved external data volume")
    old_images = {service: current["services"][service]["image"] for service in SERVICES}
    verify_running(project, current, old_images)
    bundle = json.loads(Path("bundle.json").read_text())
    require(
        bundle["upstream_pin"] == payload["upstream"], "Upstream changed; regenerate the bundle"
    )
    port = bundle["port"]

    def direct(path):
        return local_get(origin, port, path, through_edge=False)

    def edge(path):
        return local_get(origin, port, path, through_edge=True)

    probe(edge)
    probe(direct)

    old_home = current["volumes"]["home"]["name"]
    source = volume_path(old_home)
    size = int(run("du", "-sb", str(source), capture=True).split()[0])
    reserve = 800 * 1024**2
    docker_root = Path(run("docker", "info", "--format", "{{.DockerRootDir}}", capture=True))
    require(shutil.disk_usage(source).free > size + reserve, "Insufficient rollback space")
    pull_reserve = reserve + (size if source.stat().st_dev == docker_root.stat().st_dev else 0)
    # Stage the largest image first while the host has the most headroom.
    for service in sorted(SERVICES, key=payload["size_bytes"].get, reverse=True):
        image = payload["images"][service]
        try:
            raw = run("docker", "image", "inspect", image, capture=True)
        except subprocess.CalledProcessError:
            # Budget space for both downloaded layers and their unpacked contents.
            needed = 2 * payload["size_bytes"][service] + pull_reserve
            free = shutil.disk_usage(docker_root).free
            require(free > needed, f"{service} pull needs {needed} bytes, {free} available")
            run("docker", "pull", "--quiet", "--platform", "linux/amd64", image)
            raw = run("docker", "image", "inspect", image, capture=True)
        meta = json.loads(raw)[0]
        require(
            image in meta["RepoDigests"]
            and meta["Architecture"] == "amd64"
            and meta["Config"]["Labels"].get(REVISION_LABEL) == payload["revision"],
            f"Published image mismatch for {service}",
        )

    require(shutil.disk_usage(source).free > size + reserve, "Insufficient rollback space")
    stage = Path(tempfile.mkdtemp(prefix=f"ci-{deploy_id}-", dir=Path("releases").resolve()))
    previous = stage / "previous"
    previous.mkdir()
    for path in FILES:
        shutil.copy2(path, previous / path)
    new_home = "deermate-home-" + stage.name
    new_cache = new_home + "-frontend-cache"
    require(
        port == render_candidate(current, stage, payload, marker, new_home, new_cache),
        "Production port changed",
    )

    # Downloads can take hours. Never stop writers for a canceled or superseded job.
    confirm()
    require(
        new_home not in run("docker", "volume", "ls", "-q", capture=True).splitlines(),
        "Staging data volume already exists",
    )
    run("docker", "volume", "create", new_home)
    destination = volume_path(new_home)
    journal = Path("production-ci-pending")
    replace(journal, str(previous).encode())
    print(
        f"Cutover {marker}; rollback configuration: {previous}; old volume: {old_home}", flush=True
    )
    try:
        run(*DC, "stop", "--timeout", "60", "edge")
        run(*DC, "stop", "--timeout", "60", "nginx", "frontend", "control", "gateway")
        require(
            not run("docker", "ps", "-q", "--filter", f"volume={old_home}", capture=True),
            "Previous data volume still has an active writer",
        )
        run("cp", "-a", "--reflink=auto", str(source) + "/.", str(destination))
        run("diff", "-qr", "--no-dereference", str(source), str(destination))
        for path in FILES:
            replace(Path(path), (stage / path).read_bytes())
        run(*DC, "up", "-d", "--pull", "never", "--wait", "--wait-timeout", "240", "nginx")
        verify_running(
            project, config("--env-file", ".env", "-f", "compose.yaml"), payload["images"]
        )
        wait_healthy(direct, marker)
    except Exception:
        print("Local verification failed; restoring previous configuration", flush=True)
        run(*DC, "stop", "--timeout", "60", "nginx", "frontend", "control", "gateway")
        for path in FILES:
            replace(Path(path), (previous / path).read_bytes())
        run(*DC, "up", "-d", "--pull", "never", "--wait", "--wait-timeout", "240")
        wait_healthy(edge)
        journal.unlink()
        print("Previous release is healthy", flush=True)
        raise

    # Once ingress can accept writes, recovery must reconcile data written to the new volume.
    run(*DC, "start", "edge")
    wait_healthy(edge, marker)
    journal.unlink()
    print(f"Release {marker} is serving with data volume {new_home}", flush=True)
    try:
        cleanup_old_images(payload["images"], previous_images=old_images)
    except (subprocess.CalledProcessError, OSError) as error:
        print(f"Warning: old image cleanup failed: {error}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", required=True, type=Path)
    parser.add_argument("--repository", required=True)
    parser.add_argument("--origin", required=True)
    args = parser.parse_args()
    require(os.geteuid() == 0, "Run from the existing deployment administrator account")
    require(re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", args.repository), "Invalid repository")
    origin_host(args.origin)
    os.chdir(args.bundle)
    os.umask(0o077)
    with Path("deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        require(
            not Path("production-ci-pending").exists(), "Unresolved cutover; inspect its journal"
        )
        last = Path("production-ci-last-request")
        last_id = int(last.read_text()) if last.exists() else 0
        pending = request(args.repository, last_id)
        if pending is not None:
            deploy_id, payload = pending
            replace(last, f"{deploy_id}\n".encode())

            def confirm():
                current = request(args.repository, deploy_id - 1, max_age=timedelta(minutes=210))
                require(current == pending, "Release expired or superseded during image staging")

            deploy(deploy_id, payload, args.origin, confirm=confirm)


if __name__ == "__main__":
    main()
