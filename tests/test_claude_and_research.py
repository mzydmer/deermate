"""Offline tests for Claude Code native adapter, read-only Research adapter, and connector sync."""

from __future__ import annotations

import ast
import asyncio
import json
import os
import sys
from pathlib import Path

import httpx
import pytest

from deermate.adapters import (
    CLAUDE_CODE_MANIFEST,
    RESEARCH_MANIFEST,
    AdapterRegistry,
    ClaudeCodeAdapter,
    ResearchAdapter,
    default_registry,
)
from deermate.adapters.research import read_repo_file, validate_public_url, web_fetch_public_url
from deermate.config import Project, Settings
from deermate.device_connector import map_adapter_health_items, report_adapters
from deermate.models import ContinueTask, State, SubmitTask
from deermate.rpc import RpcError
from deermate.worker import Worker

FAKE_CLAUDE = Path(__file__).with_name("fake_claude.py").resolve()
RESEARCH_SRC = Path(__file__).resolve().parents[1] / "src/deermate/adapters/research.py"


async def _wait_for(worker: Worker, task_id: str, states: set[State]):
    async with asyncio.timeout(10):
        while True:
            task = worker.store.get(task_id)
            if task.status in states:
                return task
            await asyncio.sleep(0.02)


def _claude_settings(
    base: Settings, *, allow_write: bool = True, extra_flags: list[str] | None = None
) -> Settings:
    flags = list(extra_flags or [])
    cmd = [sys.executable, "-u", str(FAKE_CLAUDE), *flags]
    projects = {
        pid: Project(
            root=proj.root,
            allow_write=allow_write,
            test_command=[sys.executable, "-c", "print('validated-ok')"],
        )
        for pid, proj in base.projects.items()
    }
    return Settings(
        state_dir=base.state_dir,
        codex_command=base.codex_command,
        claude_command=cmd,
        task_timeout_seconds=15,
        test_timeout_seconds=10,
        projects=projects,
    )


@pytest.mark.parametrize(
    "bad_flag",
    [
        "--dangerously-skip-permissions",
        "--allow-dangerously-skip-permissions",
        "--yolo",
        "--permission-mode=bypassPermissions",
    ],
)
def test_settings_and_registry_reject_forbidden_claude_bypass_flags(settings, bad_flag):
    with pytest.raises(ValueError, match="bypass flag"):
        Settings(
            state_dir=settings.state_dir,
            claude_command=[sys.executable, str(FAKE_CLAUDE), bad_flag],
            projects=settings.projects,
        )

    with pytest.raises(ValueError, match="bypass flag"):
        Settings(
            state_dir=settings.state_dir,
            claude_command=[
                sys.executable,
                str(FAKE_CLAUDE),
                "--permission-mode",
                "bypassPermissions",
            ],
            projects=settings.projects,
        )

    # Probe also enforces error health even if a mutated settings object reaches probe_one.
    bypassed = settings.model_copy(
        update={"claude_command": [sys.executable, str(FAKE_CLAUDE), bad_flag]}
    )
    reg = default_registry()
    health = reg.probe_one("claude-code", bypassed)
    assert health.status == "error"
    assert "bypass" in health.reason


async def test_claude_adapter_refuses_bypass_flag_before_spawn(settings):
    bypassed = settings.model_copy(
        update={"claude_command": [sys.executable, str(FAKE_CLAUDE), "--yolo"]}
    )
    task = SubmitTask(
        project_id="demo", prompt="hi", idempotency_key="bypass", adapter_id="claude-code"
    )
    stored, _ = Worker(settings).store.submit(task, settings.policy("demo"))
    adapter = ClaudeCodeAdapter(bypassed, stored, lambda _k, _p: asyncio.sleep(0))
    with pytest.raises(RpcError, match="bypass"):
        await adapter.start()


async def test_claude_end_to_end_worktree_diff_validation_and_resume(settings):
    os.chmod(FAKE_CLAUDE, 0o755)
    cfg = _claude_settings(settings)
    worker = Worker(cfg)
    await worker.start()
    try:
        first, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="WRITE_OK please implement patch",
                idempotency_key="claude-1",
                adapter_id="claude-code",
            ),
            cfg.policy("demo"),
        )
        done = await _wait_for(
            worker, first.task_id, {State.COMPLETED, State.FAILED, State.NEEDS_REVIEW}
        )
        assert done.status == State.COMPLETED, done.error
        assert done.adapter_id == "claude-code"
        assert done.session_id == "claude-sess-fixture-1"
        assert done.turn_id and done.turn_id.startswith("claude-turn-")
        assert done.result["validation_status"] == "passed"
        assert "claude_patch.txt" in (done.result["diff"] or "")
        assert "WROTE:claude_patch.txt" in done.result["summary"]

        # Resume in a new continuation task using the same native Claude session_id.
        cont, _ = worker.store.continue_task(
            done.task_id,
            ContinueTask(message="continue fix", idempotency_key="claude-2"),
            cfg.policy("demo"),
        )
        done2 = await _wait_for(
            worker, cont.task_id, {State.COMPLETED, State.FAILED, State.NEEDS_REVIEW}
        )
        assert done2.status == State.COMPLETED, done2.error
        assert "RESUMED:claude-sess-fixture-1" in done2.result["summary"]
    finally:
        await worker.close()


async def test_claude_read_only_project_uses_plan_mode_and_denies_writes(settings):
    cfg = _claude_settings(settings, allow_write=False)
    worker = Worker(cfg)
    await worker.start()
    try:
        task, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="TRY_EDIT_FILE",
                idempotency_key="claude-ro",
                adapter_id="claude-code",
            ),
            cfg.policy("demo"),
        )
        done = await _wait_for(
            worker, task.task_id, {State.NEEDS_REVIEW, State.COMPLETED, State.FAILED}
        )
        assert done.status == State.NEEDS_REVIEW, done.error
        assert "MODE:plan" in done.result["summary"]
        assert "EDIT:DENIED" in done.result["summary"]
        kinds = [ev["type"] for ev in worker.store.events(task.task_id)]
        assert "policy.denied.detail" in kinds
    finally:
        await worker.close()


async def test_claude_bash_permissions_allow_once_session_scoped_and_deny(settings):
    cfg = _claude_settings(settings)
    worker = Worker(cfg)
    await worker.start()
    try:
        # 1. allow_session caches exact command within THIS task only.
        t1, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="ASK_BASH_TWICE:pytest -q|pytest -q",
                idempotency_key="perm-session-1",
                adapter_id="claude-code",
            ),
            cfg.policy("demo"),
        )
        waiting = await _wait_for(worker, t1.task_id, {State.INPUT_REQUIRED})
        assert waiting.status == State.INPUT_REQUIRED
        await worker.answer(t1.task_id, {"decision": ["allow_session"]})
        done1 = await _wait_for(worker, t1.task_id, {State.COMPLETED, State.FAILED})
        assert done1.status == State.COMPLETED, done1.error
        assert "BASH_1:ALLOWED" in done1.result["summary"]
        assert "BASH_2:ALLOWED" in done1.result["summary"]
        kinds = [ev["type"] for ev in worker.store.events(t1.task_id)]
        assert kinds.count("input.required") == 1
        assert "claude.permission.reused.detail" in kinds

        # 2. Same exact command in a DIFFERENT task still prompts (task-scoped only).
        t2, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="ASK_BASH:pytest -q",
                idempotency_key="perm-session-2",
                adapter_id="claude-code",
            ),
            cfg.policy("demo"),
        )
        waiting2 = await _wait_for(worker, t2.task_id, {State.INPUT_REQUIRED})
        assert waiting2.status == State.INPUT_REQUIRED
        await worker.answer(t2.task_id, {"decision": ["deny"]})
        done2 = await _wait_for(
            worker, t2.task_id, {State.NEEDS_REVIEW, State.COMPLETED, State.FAILED}
        )
        assert done2.status == State.NEEDS_REVIEW
        assert "BASH_1:DENIED" in done2.result["summary"]

        # 3. Different exact command still prompts even after allow_once.
        t3, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="ASK_BASH_TWICE:echo one|echo two",
                idempotency_key="perm-once-3",
                adapter_id="claude-code",
            ),
            cfg.policy("demo"),
        )
        await _wait_for(worker, t3.task_id, {State.INPUT_REQUIRED})
        await worker.answer(t3.task_id, {"decision": ["allow_once"]})
        await _wait_for(worker, t3.task_id, {State.INPUT_REQUIRED})
        await worker.answer(t3.task_id, {"decision": ["allow_once"]})
        done3 = await _wait_for(worker, t3.task_id, {State.COMPLETED, State.FAILED})
        assert done3.status == State.COMPLETED, done3.error
    finally:
        await worker.close()


async def test_claude_ask_user_escape_guard_and_cancel_and_bounded_output(settings):
    cfg = _claude_settings(settings)
    worker = Worker(cfg)
    await worker.start()
    try:
        # AskUserQuestion + out-of-worktree write refusal + >64KB output truncation
        t_q, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="TRY_ESCAPE_EDIT ASK_USER LARGE_OUTPUT",
                idempotency_key="claude-q",
                adapter_id="claude-code",
            ),
            cfg.policy("demo"),
        )
        await _wait_for(worker, t_q.task_id, {State.INPUT_REQUIRED})
        await worker.answer(t_q.task_id, {"q1": ["staging"]})
        done_q = await _wait_for(
            worker, t_q.task_id, {State.NEEDS_REVIEW, State.COMPLETED, State.FAILED}
        )
        assert done_q.status == State.NEEDS_REVIEW
        assert "ESCAPE:DENIED" in done_q.result["summary"]
        assert "staging" in done_q.result["summary"]
        assert len(done_q.result["summary"]) <= 64_000

        # Cancel / interrupt transitions cleanly to CANCELLED
        t_c, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="HANG_FOR_CANCEL",
                idempotency_key="claude-cancel",
                adapter_id="claude-code",
            ),
            cfg.policy("demo"),
        )
        await _wait_for(worker, t_c.task_id, {State.RUNNING})
        await worker.cancel(t_c.task_id)
        cancelled = await _wait_for(worker, t_c.task_id, {State.CANCELLED, State.NEEDS_REVIEW})
        assert cancelled.status == State.CANCELLED
    finally:
        await worker.close()


def test_research_module_has_zero_subprocess_or_shell_primitives():
    tree = ast.parse(RESEARCH_SRC.read_text(), filename=str(RESEARCH_SRC))
    imported: set[str] = set()
    called_attrs: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imported.add(alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.add(node.module.split(".")[0])
        elif isinstance(node, ast.Attribute):
            called_attrs.add(node.attr)

    assert "subprocess" not in imported
    assert "pty" not in imported
    assert "shutil" not in imported
    assert not (
        {"create_subprocess_exec", "create_subprocess_shell", "popen", "system"} & called_attrs
    )
    assert CLAUDE_CODE_MANIFEST.id == "claude-code"
    assert RESEARCH_MANIFEST.write_scope == "none"


def test_research_maps_platform_eloop_to_permission_error(settings, monkeypatch):
    import errno as errno_mod

    repo = settings.projects["demo"].root
    orig_open = os.open

    def fake_open(path, flags, *args, **kwargs):
        if path == "simulated_link.txt":
            raise OSError(errno_mod.ELOOP, "Too many levels of symbolic links", path)
        return orig_open(path, flags, *args, **kwargs)

    monkeypatch.setattr("deermate.adapters.research.os.open", fake_open)
    with pytest.raises(PermissionError, match="symlinked"):
        read_repo_file(repo, "simulated_link.txt")


async def test_research_worker_never_creates_worktree_or_runs_shell(
    settings, monkeypatch, tmp_path
):
    outside = tmp_path / "outside.txt"
    outside.write_text("TOP_SECRET_OUTSIDE")
    repo = settings.projects["demo"].root
    (repo / ".env").write_text("API_KEY=do_not_leak")
    (repo / "link_out.txt").symlink_to(outside)

    # Confirm direct repo reader refuses traversal, symlinks, .git, and .env
    assert "def add" in read_repo_file(repo, "answer.py")
    for bad_path in ("../outside.txt", "link_out.txt", ".git/config", ".env", "secrets.json"):
        with pytest.raises(PermissionError):
            read_repo_file(repo, bad_path)

    # Mock public DNS + HTTP transport so no external network is needed.
    monkeypatch.setattr(
        "deermate.adapters.research.socket.getaddrinfo",
        lambda host, port, *_args: [(2, 1, 6, "", ("93.184.216.34", port))],
    )
    orig_client = httpx.AsyncClient

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            headers={"content-type": "text/html; charset=utf-8"},
            text="<h1>Public Spec</h1><p>Verified info.</p>",
        )

    monkeypatch.setattr(
        "deermate.adapters.research.httpx.AsyncClient",
        lambda **kw: orig_client(transport=httpx.MockTransport(handler), **kw),
    )

    worker = Worker(settings)
    await worker.start()
    try:
        task, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="Please inspect read:answer.py and https://example.com/docs",
                idempotency_key="res-ok",
                adapter_id="research",
            ),
            settings.policy("demo"),
        )
        done = await _wait_for(
            worker, task.task_id, {State.COMPLETED, State.NEEDS_REVIEW, State.FAILED}
        )
        assert done.status == State.COMPLETED, done.error
        assert done.workspace is None
        assert not (settings.state_dir / "workspaces" / task.task_id).exists()
        assert done.result["validation_status"] == "not_applicable"
        assert done.result["validation"] is None
        assert done.result["diff"] is None
        assert "def add(a, b):" in done.result["summary"]
        assert (
            '<untrusted_reference source="web" url="https://example.com/docs">'
            in done.result["summary"]
        )
        assert "Public Spec Verified info." in done.result["summary"]

        # Direct ResearchAdapter.validate call must fail closed.
        direct = ResearchAdapter(settings, done, lambda _k, _p: asyncio.sleep(0))
        with pytest.raises(PermissionError):
            await direct.validate(["echo", "nope"])

        # Prompt requesting localhost SSRF or .env secret forces NEEDS_REVIEW policy denial.
        bad_task, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="Check read:.env and http://169.254.169.254/latest/meta-data",
                idempotency_key="res-bad",
                adapter_id="research",
            ),
            settings.policy("demo"),
        )
        bad_done = await _wait_for(
            worker, bad_task.task_id, {State.NEEDS_REVIEW, State.COMPLETED, State.FAILED}
        )
        assert bad_done.status == State.NEEDS_REVIEW
        assert "API_KEY" not in bad_done.result["summary"]
        kinds = [ev["type"] for ev in worker.store.events(bad_task.task_id)]
        assert "policy.denied.detail" in kinds
    finally:
        await worker.close()


async def test_research_web_ssrf_and_redirect_validation():
    for bad_url in (
        "http://127.0.0.1:8080/health",
        "http://169.254.169.254/latest",
        "http://10.0.0.5/admin",
        "http://localhost/metrics",
        "http://metadata.google.internal/computeMetadata/v1",
        "file:///etc/passwd",
        "https://user:pass@example.com/",
    ):
        with pytest.raises(PermissionError):
            await validate_public_url(bad_url)

    def redirect_to_loopback(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"location": "http://127.0.0.1:9999/secret"})

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(redirect_to_loopback),
        follow_redirects=False,
    ) as client:
        with pytest.raises(PermissionError, match="blocked non-public"):
            await web_fetch_public_url(
                "https://example.com/start",
                client=client,
                dns_resolver=lambda host, port, *_: [(2, 1, 6, "", ("93.184.216.34", port))],
            )


async def test_device_connector_reports_adapters_to_control_plane(settings):
    captured_posts: list[dict] = []
    manifest_dump = RESEARCH_MANIFEST.model_dump(mode="json")

    async with (
        httpx.AsyncClient(
            base_url="http://127.0.0.1:18777",
            transport=httpx.MockTransport(
                lambda req: httpx.Response(
                    200,
                    json={
                        "adapters": [
                            {
                                "adapter_id": "research",
                                "status": "ready",
                                "detected_version": None,
                                "reason": "",
                                "manifest": manifest_dump,
                            }
                        ]
                    },
                )
            ),
        ) as local_client,
        httpx.AsyncClient(
            base_url="https://control.example.invalid",
            transport=httpx.MockTransport(
                lambda req: (
                    captured_posts.append(json.loads(req.content.decode())),
                    httpx.Response(200, json={"device_id": "dev-1", "accepted": 1}),
                )[1]
            ),
        ) as remote_client,
    ):
        mapped = map_adapter_health_items(
            [{"manifest": manifest_dump, "status": "ready", "detected_version": None, "reason": ""}]
        )
        assert mapped[0]["health"] == "ready"
        assert mapped[0]["detected_version"] == ""

        resp = await report_adapters(
            remote_client,
            local_client,
            settings,
            local_headers={"Authorization": "Bearer test"},
        )
        assert resp is not None and resp["accepted"] == 1
        assert len(captured_posts) == 1
        assert captured_posts[0]["adapters"][0]["manifest"]["id"] == "research"
        assert captured_posts[0]["adapters"][0]["health"] == "ready"

    assert isinstance(default_registry(), AdapterRegistry)
