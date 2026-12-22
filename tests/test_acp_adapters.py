"""Offline tests for generic ACP adapter, Gemini CLI / Qoder CLI profiles, and security guards."""

from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

import pytest
import yaml

from deermate.adapters import (
    GEMINI_PROFILE,
    QODER_PROFILE,
    ACPAdapter,
    check_acp_login,
    default_registry,
)
from deermate.adapters.acp import _parse_simple_yaml, is_forbidden_acp_mode, sanitize_acp_env
from deermate.config import Project, Settings
from deermate.models import ContinueTask, State, SubmitTask
from deermate.rpc import RpcError
from deermate.worker import Worker

FAKE_ACP = Path(__file__).with_name("fake_acp.py").resolve()
PROFILES_DIR = Path(__file__).resolve().parents[1] / "src/deermate/adapters/profiles"


async def _wait_for(worker: Worker, task_id: str, states: set[State]):
    async with asyncio.timeout(10):
        while True:
            task = worker.store.get(task_id)
            if task.status in states:
                return task
            await asyncio.sleep(0.02)


def _acp_settings(
    base: Settings,
    *,
    allow_write: bool = True,
    gemini_extra: list[str] | None = None,
    qoder_extra: list[str] | None = None,
) -> Settings:
    projects = {
        pid: Project(
            root=proj.root,
            allow_write=allow_write,
            test_command=[sys.executable, "-c", "print('acp-validated')"],
        )
        for pid, proj in base.projects.items()
    }
    return Settings(
        state_dir=base.state_dir,
        codex_command=base.codex_command,
        claude_command=base.claude_command,
        gemini_command=[
            sys.executable,
            "-u",
            str(FAKE_ACP),
            "--agent",
            "gemini",
            *(gemini_extra or []),
        ],
        qoder_command=[
            sys.executable,
            "-u",
            str(FAKE_ACP),
            "--agent",
            "qoder",
            *(qoder_extra or []),
        ],
        task_timeout_seconds=15,
        test_timeout_seconds=10,
        projects=projects,
    )


def test_acp_profiles_yaml_fallback_login_check_and_env_sanitization(tmp_path):
    for name in ("gemini.yaml", "qoder.yaml"):
        raw = (PROFILES_DIR / name).read_text(encoding="utf-8")
        assert _parse_simple_yaml(raw) == yaml.safe_load(raw)

    assert GEMINI_PROFILE.manifest.id == "gemini-cli"
    assert QODER_PROFILE.manifest.id == "qoder-cli"

    ok_none, reason_none = check_acp_login(GEMINI_PROFILE, env={}, home=tmp_path)
    assert not ok_none and reason_none == "needs_login"

    ok_env, reason_env = check_acp_login(
        GEMINI_PROFILE, env={"GEMINI_API_KEY": "present"}, home=tmp_path
    )
    assert ok_env and reason_env == "env:GEMINI_API_KEY"

    cred_dir = tmp_path / ".qoder"
    cred_dir.mkdir()
    cred_file = cred_dir / "credentials.json"
    cred_file.write_bytes(b"\xff\xfeunreadable-binary-not-opened")
    ok_path, reason_path = check_acp_login(QODER_PROFILE, env={}, home=tmp_path)
    assert ok_path and reason_path == "path:~/.qoder/credentials.json"

    env_sample = {
        "PATH": "/usr/bin",
        "DEERMATE_TOKEN": "secret-dm",
        "GITHUB_TOKEN": "secret-gh",
        "OPENAI_API_KEY": "secret-oai",
        "ANTHROPIC_API_KEY": "secret-ant",
        "GEMINI_API_KEY": "keep-gemini",
        "QODER_API_KEY": "strip-qoder",
    }
    cleaned_gemini = sanitize_acp_env(GEMINI_PROFILE, env_sample)
    assert cleaned_gemini["PATH"] == "/usr/bin"
    assert cleaned_gemini["GEMINI_API_KEY"] == "keep-gemini"
    for leaked in (
        "DEERMATE_TOKEN",
        "GITHUB_TOKEN",
        "OPENAI_API_KEY",
        "ANTHROPIC_API_KEY",
        "QODER_API_KEY",
    ):
        assert leaked not in cleaned_gemini

    cleaned_qoder = sanitize_acp_env(QODER_PROFILE, env_sample)
    assert cleaned_qoder["QODER_API_KEY"] == "strip-qoder"
    assert "GEMINI_API_KEY" not in cleaned_qoder
    assert "GITHUB_TOKEN" not in cleaned_qoder
    assert "DEERMATE_TOKEN" not in cleaned_qoder


@pytest.mark.parametrize(
    "bad_args",
    [
        ["--yolo"],
        ["-y"],
        ["--approval-mode=yolo"],
        ["--approval-mode", "yolo"],
        ["--approval-mode", "auto"],
        ["--dangerously-skip-permissions"],
        ["--permission-mode=bypassPermissions"],
        ["--auto-approve"],
        ["--mode", "bypass"],
    ],
)
def test_acp_settings_and_registry_reject_bypass_flags(settings, bad_args):
    with pytest.raises(ValueError, match="bypass flag"):
        Settings(
            state_dir=settings.state_dir,
            gemini_command=[sys.executable, str(FAKE_ACP), *bad_args],
            projects=settings.projects,
        )
    with pytest.raises(ValueError, match="bypass flag"):
        Settings(
            state_dir=settings.state_dir,
            qoder_command=[sys.executable, str(FAKE_ACP), *bad_args],
            projects=settings.projects,
        )

    reg = default_registry()
    bad_gemini = settings.model_copy(
        update={"gemini_command": [sys.executable, str(FAKE_ACP), *bad_args]}
    )
    h_gem = reg.probe_one("gemini-cli", bad_gemini)
    assert h_gem.status == "error" and "bypass" in h_gem.reason

    bad_qoder = settings.model_copy(
        update={"qoder_command": [sys.executable, str(FAKE_ACP), *bad_args]}
    )
    h_qod = reg.probe_one("qoder-cli", bad_qoder)
    assert h_qod.status == "error" and "bypass" in h_qod.reason

    assert is_forbidden_acp_mode("yolo")
    assert is_forbidden_acp_mode("bypassPermissions")
    assert is_forbidden_acp_mode("auto-approve-all")
    assert not is_forbidden_acp_mode("default")


@pytest.mark.parametrize(
    "adapter_id,agent_name", [("gemini-cli", "gemini"), ("qoder-cli", "qoder")]
)
async def test_acp_end_to_end_worktree_diff_validation_and_session_load(
    settings,
    adapter_id,
    agent_name,
):
    os.chmod(FAKE_ACP, 0o755)
    cfg = _acp_settings(settings)
    worker = Worker(cfg)
    await worker.start()
    try:
        t1, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="READ_AND_WRITE",
                idempotency_key=f"{adapter_id}-1",
                adapter_id=adapter_id,
            ),
            cfg.policy("demo"),
        )
        done1 = await _wait_for(
            worker, t1.task_id, {State.COMPLETED, State.FAILED, State.NEEDS_REVIEW}
        )
        assert done1.status == State.COMPLETED, done1.error
        assert done1.adapter_id == adapter_id
        assert done1.session_id == f"acp-{agent_name}-sess-1"
        assert done1.turn_id and done1.turn_id.startswith("acp-turn-")
        assert done1.result["validation_status"] == "passed"
        assert f"{agent_name}_note.txt" in (done1.result["diff"] or "")
        assert "READ:OK" in done1.result["summary"]
        assert "WRITE:OK" in done1.result["summary"]

        t2, _ = worker.store.continue_task(
            done1.task_id,
            ContinueTask(message="follow up", idempotency_key=f"{adapter_id}-2"),
            cfg.policy("demo"),
        )
        done2 = await _wait_for(
            worker, t2.task_id, {State.COMPLETED, State.FAILED, State.NEEDS_REVIEW}
        )
        assert done2.status == State.COMPLETED, done2.error
        assert f"LOADED:acp-{agent_name}-sess-1" in done2.result["summary"]
    finally:
        await worker.close()


async def test_acp_runtime_refuses_yolo_mode_and_missing_load_session(settings):
    # Direct start refusal on bypass flag.
    bypassed = settings.model_copy(
        update={"gemini_command": [sys.executable, str(FAKE_ACP), "--yolo"]}
    )
    stored, _ = Worker(settings).store.submit(
        SubmitTask(
            project_id="demo", prompt="hi", idempotency_key="acp-bypass", adapter_id="gemini-cli"
        ),
        settings.policy("demo"),
    )
    direct = ACPAdapter(bypassed, stored, lambda _k, _p: asyncio.sleep(0), profile=GEMINI_PROFILE)
    with pytest.raises(RpcError, match="bypass"):
        await direct.start()

    # Runtime session/new returning yolo mode fails closed.
    cfg_yolo = _acp_settings(settings, gemini_extra=["--force-yolo-mode"])
    worker = Worker(cfg_yolo)
    await worker.start()
    try:
        t_yolo, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="hello",
                idempotency_key="acp-yolo-new",
                adapter_id="gemini-cli",
            ),
            cfg_yolo.policy("demo"),
        )
        done_yolo = await _wait_for(worker, t_yolo.task_id, {State.FAILED, State.COMPLETED})
        assert done_yolo.status == State.FAILED
        assert "forbidden bypass mode" in (done_yolo.error or "")
    finally:
        await worker.close()

    # Mid-turn switch to yolo mode fails closed.
    cfg_ok = _acp_settings(settings, qoder_extra=["--no-load-session"])
    worker2 = Worker(cfg_ok)
    await worker2.start()
    try:
        t_sw, _ = worker2.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="SWITCH_TO_YOLO",
                idempotency_key="acp-yolo-switch",
                adapter_id="gemini-cli",
            ),
            cfg_ok.policy("demo"),
        )
        done_sw = await _wait_for(worker2, t_sw.task_id, {State.FAILED, State.COMPLETED})
        assert done_sw.status == State.FAILED
        assert "forbidden bypass mode" in (done_sw.error or "")

        # Continuation refused cleanly when peer advertises loadSession: false.
        t_nl1, _ = worker2.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="hello",
                idempotency_key="acp-noload-1",
                adapter_id="qoder-cli",
            ),
            cfg_ok.policy("demo"),
        )
        done_nl1 = await _wait_for(worker2, t_nl1.task_id, {State.COMPLETED, State.FAILED})
        assert done_nl1.status == State.COMPLETED, done_nl1.error
        t_nl2, _ = worker2.store.continue_task(
            done_nl1.task_id,
            ContinueTask(message="resume", idempotency_key="acp-noload-2"),
            cfg_ok.policy("demo"),
        )
        done_nl2 = await _wait_for(worker2, t_nl2.task_id, {State.FAILED, State.COMPLETED})
        assert done_nl2.status == State.FAILED
        assert "session/load" in (done_nl2.error or "")
    finally:
        await worker2.close()


async def test_acp_file_proxy_escape_symlink_terminal_and_readonly_denial(settings, tmp_path):
    outside = tmp_path / "outside.txt"
    outside.write_text("SECRET_OUTSIDE")
    cfg = _acp_settings(settings)
    worker = Worker(cfg)
    await worker.start()
    try:
        t1, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="ESCAPE_READ ESCAPE_WRITE GIT_WRITE TRY_TERMINAL",
                idempotency_key="acp-escape",
                adapter_id="gemini-cli",
            ),
            cfg.policy("demo"),
        )
        done1 = await _wait_for(
            worker, t1.task_id, {State.NEEDS_REVIEW, State.COMPLETED, State.FAILED}
        )
        assert done1.status == State.NEEDS_REVIEW, done1.error
        assert "ESC_READ:DENIED" in done1.result["summary"]
        assert "ESC_WRITE:DENIED" in done1.result["summary"]
        assert "GIT_WRITE:DENIED" in done1.result["summary"]
        assert "TERM:DENIED" in done1.result["summary"]
        assert not (Path(done1.workspace).parent / "escaped.txt").exists()
        ev_types = [ev["type"] for ev in worker.store.events(t1.task_id)]
        assert ev_types.count("policy.denied.detail") >= 4
    finally:
        await worker.close()

    # Read-only project denies fs/write_text_file cleanly.
    cfg_ro = _acp_settings(settings, allow_write=False)
    worker_ro = Worker(cfg_ro)
    await worker_ro.start()
    try:
        t_ro, _ = worker_ro.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="TRY_RO_WRITE",
                idempotency_key="acp-ro",
                adapter_id="qoder-cli",
            ),
            cfg_ro.policy("demo"),
        )
        done_ro = await _wait_for(
            worker_ro, t_ro.task_id, {State.NEEDS_REVIEW, State.COMPLETED, State.FAILED}
        )
        assert done_ro.status == State.NEEDS_REVIEW
        assert "RO_WRITE:DENIED" in done_ro.result["summary"]
    finally:
        await worker_ro.close()


async def test_acp_permissions_decision9_cancel_and_crash_semantics(settings):
    cfg = _acp_settings(settings)
    worker = Worker(cfg)
    await worker.start()
    try:
        # 1. allow_session caches exact command per task and always replies opt-once.
        t1, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="ASK_PERM_TWICE:pytest -q|pytest -q",
                idempotency_key="acp-perm-1",
                adapter_id="gemini-cli",
            ),
            cfg.policy("demo"),
        )
        await _wait_for(worker, t1.task_id, {State.INPUT_REQUIRED})
        await worker.answer(t1.task_id, {"decision": ["allow_session"]})
        done1 = await _wait_for(worker, t1.task_id, {State.COMPLETED, State.FAILED})
        assert done1.status == State.COMPLETED, done1.error
        assert "P1:opt-once" in done1.result["summary"]
        assert "P2:opt-once" in done1.result["summary"]
        assert "opt-always" not in done1.result["summary"]
        ev_types = [ev["type"] for ev in worker.store.events(t1.task_id)]
        assert ev_types.count("input.required") == 1
        assert "acp.permission.reused.detail" in ev_types

        # 2. Does NOT leak to a second task; deny sets NEEDS_REVIEW.
        t2, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="ASK_PERM:pytest -q",
                idempotency_key="acp-perm-2",
                adapter_id="gemini-cli",
            ),
            cfg.policy("demo"),
        )
        await _wait_for(worker, t2.task_id, {State.INPUT_REQUIRED})
        await worker.answer(t2.task_id, {"decision": ["deny"]})
        done2 = await _wait_for(
            worker, t2.task_id, {State.NEEDS_REVIEW, State.COMPLETED, State.FAILED}
        )
        assert done2.status == State.NEEDS_REVIEW
        assert "P1:opt-deny" in done2.result["summary"]

        # 3. Cancel waits for confirmed stopReason="cancelled".
        t_c, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="HANG_FOR_CANCEL",
                idempotency_key="acp-cancel",
                adapter_id="qoder-cli",
            ),
            cfg.policy("demo"),
        )
        await _wait_for(worker, t_c.task_id, {State.RUNNING})
        await worker.cancel(t_c.task_id)
        done_c = await _wait_for(
            worker, t_c.task_id, {State.CANCELLED, State.NEEDS_REVIEW, State.FAILED}
        )
        assert done_c.status == State.CANCELLED

        # 4. Mid-turn EOF/crash fails honestly instead of faking completion or cancellation.
        t_crash, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="CRASH_MID_TURN",
                idempotency_key="acp-crash",
                adapter_id="qoder-cli",
            ),
            cfg.policy("demo"),
        )
        done_crash = await _wait_for(
            worker, t_crash.task_id, {State.FAILED, State.COMPLETED, State.CANCELLED}
        )
        assert done_crash.status == State.FAILED
        assert "exited before stopReason" in (done_crash.error or "")
    finally:
        await worker.close()


async def test_acp_authenticate_session_load_history_drain_and_retry_notices(
    settings, monkeypatch
):
    from deermate.adapters.registry import PROBE_TIMEOUT_SECONDS

    assert PROBE_TIMEOUT_SECONDS >= 15
    assert GEMINI_PROFILE.login_check.env_auth_methods.get("GEMINI_API_KEY") == "gemini-api-key"

    monkeypatch.setenv("GEMINI_API_KEY", "dummy-local-test-key")
    cfg = _acp_settings(settings, gemini_extra=["--require-auth-for-load"])
    worker = Worker(cfg)
    await worker.start()
    try:
        t1, _ = worker.store.submit(
            SubmitTask(
                project_id="demo",
                prompt="EMIT_RETRY_NOTICE",
                idempotency_key="acp-auth-1",
                adapter_id="gemini-cli",
            ),
            cfg.policy("demo"),
        )
        done1 = await _wait_for(worker, t1.task_id, {State.COMPLETED, State.FAILED})
        assert done1.status == State.COMPLETED, done1.error
        updates = [
            ev["payload"]
            for ev in worker.store.events(t1.task_id)
            if ev["type"] == "acp.update.detail"
        ]
        assert any(
            u.get("kind") == "retry_notice" and "[Retry 1/10]" in str(u.get("text"))
            for u in updates
        )
        assert any(
            u.get("kind") == "notice" and "rate limit" in str(u.get("text")) for u in updates
        )
        assert all("normal thought" not in str(u) for u in updates)

        t2, _ = worker.store.continue_task(
            done1.task_id,
            ContinueTask(message="follow up", idempotency_key="acp-auth-2"),
            cfg.policy("demo"),
        )
        done2 = await _wait_for(worker, t2.task_id, {State.COMPLETED, State.FAILED})
        assert done2.status == State.COMPLETED, done2.error
        assert done2.session_id == done1.session_id
        assert f"LOADED:{done1.session_id}" in (done2.result["summary"] or "")
        assert "REPLAYED_HISTORY_TURN_1" not in (done2.result["summary"] or "")
    finally:
        await worker.close()
