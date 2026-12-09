"""Offline tests for GHCR planning, publish verification, pull, OCI labels & workflow gates."""

import json
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

from scripts import ack_deploy as ack
from scripts import ghcr_images as ghcr

SHA = "a1b89d0432de4e45adc59f512cb25bb386ea1e51"


def test_normalize_owner():
    assert ghcr.normalize_owner("  Mzydmer ") == "mzydmer"
    assert ghcr.normalize_owner("org-123") == "org-123"
    for bad in ("", "bad/owner", "bad_owner", "-leading", "trailing-", "a" * 40):
        with pytest.raises(ValueError):
            ghcr.normalize_owner(bad)


def test_plan_tags_main_tag_branch_and_rejections():
    main_plan = ghcr.plan_tags(owner="Mzydmer", sha=SHA, ref="refs/heads/main")
    assert main_plan["registry"] == "ghcr.io/mzydmer"
    assert main_plan["primary_tag"] == f"sha-{SHA[:12]}"
    assert main_plan["extra_tags"] == ["main"]
    assert main_plan["all_tags"] == [f"sha-{SHA[:12]}", "main"]
    assert main_plan["publish_allowed"] is True
    assert main_plan["images"]["gateway"] == f"ghcr.io/mzydmer/deermate-gateway:sha-{SHA[:12]}"

    no_move = ghcr.plan_tags(
        owner="mzydmer", sha=SHA, ref="refs/heads/main", publish_moving_tag=False
    )
    assert no_move["extra_tags"] == []
    assert no_move["all_tags"] == [f"sha-{SHA[:12]}"]
    assert no_move["publish_allowed"] is True

    tag_plan = ghcr.plan_tags(owner="mzydmer", sha=SHA, ref="refs/tags/v0.2.0-alpha.1")
    assert tag_plan["extra_tags"] == ["v0.2.0-alpha.1"]
    assert tag_plan["all_tags"] == [f"sha-{SHA[:12]}", "v0.2.0-alpha.1"]
    assert tag_plan["publish_allowed"] is True

    branch_plan = ghcr.plan_tags(owner="mzydmer", sha=SHA, ref="refs/heads/feat/ghcr")
    assert branch_plan["publish_allowed"] is False
    assert branch_plan["extra_tags"] == []

    for bad_sha in ("1234", "G" * 40, "a" * 39):
        with pytest.raises(ValueError):
            ghcr.plan_tags(owner="mzydmer", sha=bad_sha, ref="refs/heads/main")

    for bad_ref in ("refs/tags/latest", "refs/tags/v1/sub", "refs/tags/v1..2"):
        with pytest.raises(ValueError):
            ghcr.plan_tags(owner="mzydmer", sha=SHA, ref=bad_ref)


def test_write_github_output(tmp_path):
    plan = ghcr.plan_tags(owner="mzydmer", sha=SHA, ref="refs/heads/main")
    out = tmp_path / "github-output.txt"
    ghcr.write_github_output(plan, out)
    text = out.read_text(encoding="utf-8")
    assert "registry=ghcr.io/mzydmer\n" in text
    assert f"primary_tag=sha-{SHA[:12]}\n" in text
    assert "publish_allowed=true\n" in text
    assert f"all_tags=sha-{SHA[:12]},main\n" in text


def test_publish_rejects_mismatch_and_disallowed_branch(tmp_path):
    plan = ghcr.plan_tags(owner="mzydmer", sha=SHA, ref="refs/heads/main")
    build_receipt = tmp_path / "build-receipt.json"
    build_receipt.write_text(
        json.dumps(
            {
                "upstream_commit": "u" * 40,
                "platform": "linux/amd64",
                "images": {comp: "wrong/ref:1" for comp in ghcr.PUBLISHED_COMPONENTS},
            }
        ),
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="mismatch"):
        ghcr.publish(
            plan=plan,
            build_receipt_path=build_receipt,
            receipt_out=tmp_path / "out.json",
            runner=lambda _argv: "",
        )

    feature_plan = ghcr.plan_tags(owner="mzydmer", sha=SHA, ref="refs/heads/feature")
    build_receipt.write_text(
        json.dumps(
            {
                "upstream_commit": "u" * 40,
                "platform": "linux/amd64",
                "images": feature_plan["images"],
            }
        ),
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="only allowed"):
        ghcr.publish(
            plan=feature_plan,
            build_receipt_path=build_receipt,
            receipt_out=tmp_path / "out.json",
            runner=lambda _argv: "",
        )


def test_publish_and_dry_run_and_summary(tmp_path):
    plan = ghcr.plan_tags(owner="mzydmer", sha=SHA, ref="refs/heads/main")
    build_receipt = tmp_path / "build-receipt.json"
    build_receipt.write_text(
        json.dumps(
            {
                "upstream_commit": "u" * 40,
                "platform": "linux/amd64",
                "images": {**plan["images"], "tools": "ghcr.io/mzydmer/deermate-tools:ignored"},
            }
        ),
        encoding="utf-8",
    )
    calls = []

    def fake_runner(argv):
        calls.append(argv)
        if argv[:3] == ["docker", "image", "history"]:
            return "0\n14000\n2000"
        if argv[:3] == ["docker", "image", "inspect"]:
            source_ref = argv[-1]
            repo = source_ref.rsplit(":", 1)[0]
            return json.dumps([{"RepoDigests": [f"{repo}@sha256:" + "0" * 64], "Size": 12345}])
        return ""

    receipt_out = tmp_path / "publish-receipt.json"
    summary_out = tmp_path / "summary.md"
    receipt = ghcr.publish(
        plan=plan,
        build_receipt_path=build_receipt,
        receipt_out=receipt_out,
        summary_out=summary_out,
        runner=fake_runner,
    )
    assert receipt["images"]["frontend"]["size_bytes"] == 16000
    assert receipt["published"] is True
    assert receipt["source_sha"] == SHA
    assert receipt["images"]["gateway"]["digest"] == (
        "ghcr.io/mzydmer/deermate-gateway@sha256:" + "0" * 64
    )
    push_calls = [c for c in calls if c[:2] == ["docker", "push"]]
    tag_calls = [c for c in calls if c[:2] == ["docker", "tag"]]
    assert len(push_calls) == 8
    assert len(tag_calls) == 4
    summary_text = summary_out.read_text(encoding="utf-8")
    assert "Quick Single-Host Pull" in summary_text
    assert f"sha-{SHA[:12]}" in summary_text
    assert json.loads(receipt_out.read_text(encoding="utf-8")) == receipt

    dry_calls = []
    dry_receipt = ghcr.publish(
        plan=plan,
        build_receipt_path=build_receipt,
        receipt_out=tmp_path / "dry.json",
        dry_run=True,
        runner=lambda argv: dry_calls.append(argv) or "",
    )
    assert dry_receipt["published"] is False
    assert all(c[:2] != ["docker", "push"] for c in dry_calls)
    assert dry_calls == []
    assert dry_receipt["images"]["control"]["digest"] == "dry-run"


def test_resolve_pull_images_and_pull(tmp_path):
    bundle = tmp_path / "bundle"
    bundle.mkdir()
    refs = {
        "DEERMATE_CONTROL_IMAGE": f"ghcr.io/mzydmer/deermate-control:sha-{SHA[:12]}",
        "DEERMATE_GATEWAY_IMAGE": f"ghcr.io/mzydmer/deermate-gateway:sha-{SHA[:12]}",
        "DEERMATE_FRONTEND_IMAGE": f"ghcr.io/mzydmer/deermate-frontend:sha-{SHA[:12]}",
        "DEERMATE_NGINX_IMAGE": f"ghcr.io/mzydmer/deermate-nginx:sha-{SHA[:12]}",
    }
    (bundle / "bundle.json").write_text(json.dumps({"images": refs}), encoding="utf-8")
    assert ghcr.resolve_pull_images(bundle=bundle) == list(refs.values())

    assert ghcr.resolve_pull_images(owner="Mzydmer", tag="main") == [
        "ghcr.io/mzydmer/deermate-control:main",
        "ghcr.io/mzydmer/deermate-gateway:main",
        "ghcr.io/mzydmer/deermate-frontend:main",
        "ghcr.io/mzydmer/deermate-nginx:main",
    ]

    for bad_tag in ("latest", "bad tag", "../x"):
        with pytest.raises(ValueError):
            ghcr.resolve_pull_images(owner="mzydmer", tag=bad_tag)

    bad_bundle = tmp_path / "bad-bundle"
    bad_bundle.mkdir()
    bad_refs = {**refs, "DEERMATE_NGINX_IMAGE": "ghcr.io/mzydmer/deermate-nginx:latest"}
    (bad_bundle / "bundle.json").write_text(json.dumps({"images": bad_refs}), encoding="utf-8")
    with pytest.raises(ValueError, match="latest"):
        ghcr.resolve_pull_images(bundle=bad_bundle)

    pulled = []
    out = ghcr.pull_images(
        owner="mzydmer", tag="main", runner=lambda argv: pulled.append(argv) or ""
    )
    assert len(out) == 4
    assert pulled == [["docker", "pull", ref] for ref in out]


def test_ack_deploy_oci_label_args(monkeypatch):
    monkeypatch.delenv("DEERMATE_OCI_SOURCE", raising=False)
    monkeypatch.delenv("DEERMATE_OCI_REVISION", raising=False)
    assert ack.oci_label_args() == []

    monkeypatch.setenv("DEERMATE_OCI_SOURCE", "https://github.com/mzydmer/deermate")
    monkeypatch.setenv("DEERMATE_OCI_REVISION", SHA)
    assert ack.oci_label_args() == [
        "--label",
        "org.opencontainers.image.source=https://github.com/mzydmer/deermate",
        "--label",
        "org.opencontainers.image.licenses=MIT",
        "--label",
        f"org.opencontainers.image.revision={SHA}",
    ]

    monkeypatch.setenv("DEERMATE_OCI_SOURCE", "http://insecure.example/repo")
    with pytest.raises(ack.DeploymentError):
        ack.oci_label_args()

    monkeypatch.setenv("DEERMATE_OCI_SOURCE", "https://user:pass@github.com/mzydmer/deermate")
    with pytest.raises(ack.DeploymentError):
        ack.oci_label_args()

    monkeypatch.setenv("DEERMATE_OCI_SOURCE", "https://github.com/mzydmer/deermate")
    monkeypatch.setenv("DEERMATE_OCI_REVISION", "not-a-sha")
    with pytest.raises(ack.DeploymentError):
        ack.oci_label_args()


def test_ghcr_workflow_contract():
    workflow_path = Path(__file__).resolve().parents[1] / ".github/workflows/ghcr-images.yml"
    workflow = yaml.safe_load(workflow_path.read_text(encoding="utf-8"))
    # PyYAML parses bare `on:` under YAML 1.1 as True
    triggers = workflow.get("on", workflow.get(True))
    assert isinstance(triggers, dict)
    assert "pull_request" not in triggers
    assert "pull_request_target" not in triggers
    assert "push" in triggers
    assert workflow["permissions"] == {"contents": "read"}

    job = workflow["jobs"]["build-and-publish"]
    assert job["permissions"] == {"contents": "read", "packages": "write", "actions": "read"}
    steps = job["steps"]
    runs = [step.get("run", "") for step in steps]

    smoke_idx = next(i for i, cmd in enumerate(runs) if "verify_release_workspace.py" in cmd)
    login_idx = next(i for i, cmd in enumerate(runs) if "docker login ghcr.io" in cmd)
    publish_idx = next(i for i, cmd in enumerate(runs) if "ghcr_images.py publish" in cmd)
    logout_idx = next(i for i, cmd in enumerate(runs) if "docker logout ghcr.io" in cmd)
    assert smoke_idx < login_idx < publish_idx < logout_idx
    assert steps[logout_idx].get("if") == "always()"


def test_default_runner_surfaces_stdout_and_stderr_on_failure(capsys):
    with pytest.raises(subprocess.CalledProcessError) as exc_info:
        ghcr._default_runner(
            [
                sys.executable,
                "-c",
                (
                    "import sys; print('out-msg'); "
                    "print('err-msg', file=sys.stderr); raise SystemExit(2)"
                ),
            ]
        )
    assert exc_info.value.returncode == 2
    captured = capsys.readouterr()
    assert "out-msg" in captured.err
    assert "err-msg" in captured.err


def test_publish_retries_transient_docker_push_and_fails_after_limit(tmp_path):
    plan = ghcr.plan_tags(owner="mzydmer", sha=SHA, ref="refs/heads/main")
    build_receipt = tmp_path / "build-receipt.json"
    build_receipt.write_text(
        json.dumps(
            {
                "upstream_commit": "u" * 40,
                "platform": "linux/amd64",
                "images": plan["images"],
            }
        ),
        encoding="utf-8",
    )

    first_ref = plan["images"]["control"]
    seen_first_push = {"count": 0}
    delays: list[float] = []

    def flaky_runner(argv):
        if argv == ["docker", "push", first_ref]:
            seen_first_push["count"] += 1
            if seen_first_push["count"] == 1:
                raise subprocess.CalledProcessError(1, argv)
        if argv[:3] == ["docker", "image", "history"]:
            return "0\n14000\n2000"
        if argv[:3] == ["docker", "image", "inspect"]:
            repo = argv[-1].rsplit(":", 1)[0]
            return json.dumps([{"RepoDigests": [f"{repo}@sha256:" + "0" * 64], "Size": 12345}])
        return ""

    receipt = ghcr.publish(
        plan=plan,
        build_receipt_path=build_receipt,
        receipt_out=tmp_path / "publish-ok.json",
        runner=flaky_runner,
        push_retries=3,
        retry_delay=1.5,
        sleep=delays.append,
    )
    assert receipt["images"]["frontend"]["size_bytes"] == 16000
    assert receipt["published"] is True
    assert seen_first_push["count"] == 2
    assert delays == [1.5]

    fail_delays: list[float] = []
    attempts = {"count": 0}

    def always_fail_runner(argv):
        if argv[:2] == ["docker", "push"]:
            attempts["count"] += 1
            raise subprocess.CalledProcessError(1, argv)
        return ""

    with pytest.raises(subprocess.CalledProcessError):
        ghcr.publish(
            plan=plan,
            build_receipt_path=build_receipt,
            receipt_out=tmp_path / "publish-fail.json",
            runner=always_fail_runner,
            push_retries=2,
            retry_delay=1.0,
            sleep=fail_delays.append,
        )
    assert attempts["count"] == 2
    assert fail_delays == [1.0]


def test_ack_deploy_build_control_disables_attestations(monkeypatch):
    captured: list[list[str]] = []

    monkeypatch.setattr(ack, "check_design_tokens", lambda: None)
    monkeypatch.setattr(ack, "command", lambda argv, **_kwargs: captured.append(list(argv)))
    ack.build_control(
        {
            "platform": "linux/amd64",
            "registry": "ghcr.io/mzydmer",
            "tag": "sha-1234567890ab",
        },
        False,
    )
    assert len(captured) == 1
    argv = captured[0]
    assert "--provenance=false" in argv
    assert "--sbom=false" in argv

