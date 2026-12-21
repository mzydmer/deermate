"""Offline unit tests for P2 Slice 1: Adapter Contract v1, Codex migration, and tools."""

from __future__ import annotations

import hashlib
import hmac
import importlib
import json
import sys
from types import ModuleType, SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

from deermate.adapters import (
    CODEX_MANIFEST,
    AdapterEvidence,
    AdapterManifest,
    AdapterRegistry,
    AdapterRuntime,
    CodexAdapter,
    default_registry,
    parse_version,
    probe_binary,
)
from deermate.api import create_app
from deermate.models import Conflict, State, SubmitTask, Task
from deermate.store import Store, digest
from deermate.worker import Worker


def _valid_manifest(**overrides) -> dict:
    base = {
        "id": "claude-code",
        "display_name": "Claude Code",
        "contract_version": 1,
        "kind": "coding",
        "capabilities": ["code.read", "code.write.worktree", "shell.worktree", "session.resume"],
        "write_scope": "worktree",
        "session_model": "native_root",
        "interrupt": "confirmed",
        "outbound_actions": [],
        "evidence": {"diff": True, "transcript": "bounded", "validation_hook": True},
        "runtime": {"binary": "claude", "min_version": "2.1.0"},
    }
    base.update(overrides)
    return base


def test_adapter_manifest_accepts_coding_and_readonly_research():
    coding = AdapterManifest.model_validate(_valid_manifest())
    assert coding.id == "claude-code"
    assert CODEX_MANIFEST.id == "codex"

    research = AdapterManifest.model_validate(
        _valid_manifest(
            id="research",
            display_name="只读调研",
            kind="research",
            capabilities=["repo.read", "web.read"],
            write_scope="none",
            session_model="stateless",
            interrupt="best_effort",
            evidence={"diff": False, "transcript": "bounded", "validation_hook": False},
            runtime={"binary": None, "min_version": None},
        )
    )
    assert research.write_scope == "none"
    assert research.runtime.binary is None


@pytest.mark.parametrize(
    "changes",
    [
        {"id": "BadUpperCase"},
        {"id": ""},
        {"display_name": "   "},
        {"contract_version": 2},
        {"contract_version": 0},
        {"contract_version": True},
        {"contract_version": "1"},
        {"kind": "unknown-kind"},
        {"capabilities": []},
        {"capabilities": ["code.read", "code.read"]},
        {"capabilities": ["docker.root"]},
        {"write_scope": "none", "capabilities": ["code.write.worktree"]},
        {"write_scope": "none", "capabilities": ["shell.worktree"]},
        {"outbound_actions": ["vcs.push_branch"]},
        {"runtime": {"binary": "claude --yolo", "min_version": None}},
        {"runtime": {"binary": "claude", "min_version": "latest"}},
    ],
)
def test_adapter_manifest_rejects_invalid_declarations(changes):
    payload = _valid_manifest(**changes)
    with pytest.raises(ValueError):
        AdapterManifest.model_validate(payload)


def test_adapter_manifest_rejects_missing_required_fields():
    payload = _valid_manifest()
    del payload["write_scope"]
    with pytest.raises(ValueError):
        AdapterManifest.model_validate(payload)


def test_registry_and_binary_probing():
    reg = default_registry()
    expected = ["claude-code", "codex", "gemini-cli", "qoder-cli", "research"]
    assert reg.ids() == expected
    assert [m.id for m in reg.manifests()] == expected

    with pytest.raises(ValueError, match="already registered"):
        reg.register(CODEX_MANIFEST, CodexAdapter)

    assert parse_version("claude 2.3.1 (build 9)") == (2, 3, 1)
    assert probe_binary(None) == ("ready", None, "")
    assert probe_binary("missing-cli", which=lambda _: None)[0] == "missing_binary"
    assert probe_binary(
        "claude",
        "2.1.0",
        which=lambda name: "/usr/local/bin/" + name,
        runner=lambda _: (0, "claude 2.3.4"),
    ) == ("ready", "2.3.4", "")
    low = probe_binary(
        "claude",
        "2.1.0",
        which=lambda name: "/usr/local/bin/" + name,
        runner=lambda _: (0, "claude 2.0.9"),
    )
    assert low[0] == "version_low" and low[1] == "2.0.9"
    err = probe_binary(
        "claude",
        "2.1.0",
        which=lambda name: "/usr/local/bin/" + name,
        runner=lambda _: (1, "boom"),
    )
    assert err[0] == "error"


def test_codex_reexport_identity_and_legacy_task_store_compatibility(tmp_path):
    from deermate import codex as legacy_codex
    from deermate.adapters import codex as new_codex

    assert legacy_codex.CodexAdapter is new_codex.CodexAdapter
    assert legacy_codex.CODEX_MANIFEST == CODEX_MANIFEST

    # Legacy Task JSON without adapter_id deserializes as "codex".
    legacy_json = json.dumps(
        {
            "task_id": "t1",
            "project_id": "demo",
            "status": "completed",
            "prompt": "fix",
            "created_at": "2026-12-01T00:00:00Z",
            "updated_at": "2026-12-01T00:00:00Z",
        }
    )
    loaded = Task.model_validate_json(legacy_json)
    assert loaded.adapter_id == "codex"

    # Submit fingerprint without adapter_id matches legacy hash exactly.
    store = Store(tmp_path / "tasks.sqlite3")
    req = SubmitTask(project_id="demo", prompt="fix", idempotency_key="k1")
    task, created = store.submit(req, {"p": 1})
    assert created and task.adapter_id == "codex"
    saved_fp = store.db.execute("SELECT fingerprint FROM requests WHERE key='k1'").fetchone()[0]
    expected_legacy_fp = digest(
        {
            "operation": "submit",
            "project_id": "demo",
            "prompt": "fix",
            "idempotency_key": "k1",
        }
    )
    assert saved_fp == expected_legacy_fp

    # Child continuation inherits custom adapter_id.
    custom_req = SubmitTask(
        project_id="demo",
        prompt="custom",
        idempotency_key="k2",
        adapter_id="claude-code",
    )
    parent, _ = store.submit(custom_req, {"p": 1})
    assert parent.adapter_id == "claude-code"
    store.update(
        parent.task_id,
        status=State.COMPLETED,
        session_id="native-1",
        workspace="/tmp/w",
        base_commit="abc",
    )
    child, created = store.continue_task(
        parent.task_id,
        __import__("deermate.models", fromlist=["ContinueTask"]).ContinueTask(
            message="next", idempotency_key="k3"
        ),
        {"p": 1},
    )
    assert created and child.adapter_id == "claude-code"
    store.close()


async def test_worker_dispatches_via_registry_and_rejects_unknown_adapter(settings):
    events = []

    class DummyAdapter:
        def __init__(self, settings, task, record):
            self.task = task
            self.record = record
            self.session_id = "dummy-sess"
            self.turn_id = "dummy-turn"
            self.summary = "done"
            self.policy_denied = False

        async def start(self):
            await self.record("session.ready", {"session_id": self.session_id})
            await self.record("turn.ready", {"turn_id": self.turn_id})

        async def run(self):
            events.append(self.task.adapter_id)
            return "completed"

        async def answer(self, answers):
            pass

        async def interrupt(self):
            pass

        async def validate(self, command):
            return {"command": command, "exit_code": 0, "stdout": "ok", "stderr": ""}

        async def close(self):
            pass

    reg = AdapterRegistry()
    reg.register(
        AdapterManifest(
            id="dummy",
            display_name="Dummy",
            contract_version=1,
            kind="coding",
            capabilities=["code.read"],
            write_scope="worktree",
            session_model="native_root",
            interrupt="confirmed",
            outbound_actions=[],
            evidence=AdapterEvidence(diff=True, transcript="bounded", validation_hook=True),
            runtime=AdapterRuntime(binary=None, min_version=None),
        ),
        DummyAdapter,
    )
    worker = Worker(settings, registry=reg)
    await worker.start()
    try:
        task, _ = worker.store.submit(
            SubmitTask(project_id="demo", prompt="hi", idempotency_key="d1", adapter_id="dummy"),
            settings.policy("demo"),
        )
        # Wait briefly for completion
        import asyncio

        async with asyncio.timeout(5):
            while worker.store.get(task.task_id).status != State.COMPLETED:  # noqa: ASYNC110
                await asyncio.sleep(0.02)
        assert events == ["dummy"]

        missing, _ = worker.store.submit(
            SubmitTask(
                project_id="demo", prompt="hi", idempotency_key="d2", adapter_id="nonexistent"
            ),
            settings.policy("demo"),
        )
        async with asyncio.timeout(5):
            while worker.store.get(missing.task_id).status != State.FAILED:  # noqa: ASYNC110
                await asyncio.sleep(0.02)
        assert "unknown adapter" in (worker.store.get(missing.task_id).error or "")
        with pytest.raises(Conflict):
            if reg.get("nonexistent") is None:
                raise Conflict("unknown adapter")
    finally:
        await worker.close()


def test_api_adapters_endpoint_and_unknown_adapter_rejection(settings):
    token = "b" * 48
    app = create_app(settings, token=token)
    with TestClient(app, base_url="http://127.0.0.1") as client:
        assert client.get("/adapters").status_code == 401
        client.headers["Authorization"] = "Bearer " + token

        caps = client.get("/capabilities")
        assert caps.status_code == 200
        assert caps.json()["adapter"] == "codex-app-server"

        adapters = client.get("/adapters")
        assert adapters.status_code == 200
        body = adapters.json()
        assert [a["adapter_id"] for a in body["adapters"]] == [
            "claude-code",
            "codex",
            "gemini-cli",
            "qoder-cli",
            "research",
        ]
        by_id = {a["adapter_id"]: a for a in body["adapters"]}
        assert by_id["codex"]["status"] in {"ready", "missing_binary"}
        assert by_id["claude-code"]["status"] in {"ready", "missing_binary", "version_low"}
        assert by_id["gemini-cli"]["status"] in {"ready", "missing_binary", "version_low"}
        assert by_id["qoder-cli"]["status"] in {"ready", "missing_binary", "version_low"}
        assert by_id["research"]["status"] == "ready"

        bad = client.post(
            "/tasks",
            json={
                "project_id": "demo",
                "prompt": "hi",
                "idempotency_key": "bad-adapter",
                "adapter_id": "unknown-agent",
            },
        )
        assert bad.status_code == 422

        good = client.post(
            "/tasks",
            json={
                "project_id": "demo",
                "prompt": "hi",
                "idempotency_key": "ok-codex",
                "adapter_id": "codex",
            },
        )
        assert good.status_code == 201
        assert good.json()["adapter_id"] == "codex"


@pytest.fixture
def isolated_deerflow_tools(monkeypatch, tmp_path):
    """Stub optional deerflow/langchain runtime modules so tools/middleware run offline."""
    state = SimpleNamespace(
        op=None,
        user_id="alice",
        thread_id="chat-1",
        incarnation="inc-1",
        submitter=None,
    )

    def _pkg(name):
        mod = ModuleType(name)
        mod.__path__ = []
        return mod

    for name in [
        "deerflow",
        "deerflow.mcp",
        "deerflow.mcp.tasks",
        "deerflow.tools",
        "deerflow.tools.builtins",
        "deerflow.config",
        "deerflow.runtime",
        "langchain",
        "langchain.agents",
        "langchain_core",
        "langgraph",
    ]:
        if name not in sys.modules:
            monkeypatch.setitem(sys.modules, name, _pkg(name))

    if "deerflow.mcp.tasks.models" not in sys.modules:
        m = ModuleType("deerflow.mcp.tasks.models")
        m.TaskSubmitRequest = lambda **kw: SimpleNamespace(**kw)
        monkeypatch.setitem(sys.modules, "deerflow.mcp.tasks.models", m)

    if "deerflow.mcp.tasks.runtime" not in sys.modules:
        m = ModuleType("deerflow.mcp.tasks.runtime")
        m.get_mcp_task_submitter = lambda: state.submitter
        monkeypatch.setitem(sys.modules, "deerflow.mcp.tasks.runtime", m)

    if "deerflow.mcp_scope" not in sys.modules:
        m = ModuleType("deerflow.mcp_scope")
        m.runtime_thread_incarnation = lambda rt: state.incarnation
        monkeypatch.setitem(sys.modules, "deerflow.mcp_scope", m)

    if "deerflow.tools.builtins.list_uploaded_files_tool" not in sys.modules:
        m = ModuleType("deerflow.tools.builtins.list_uploaded_files_tool")
        m._resolve_user_id = lambda rt: state.user_id
        m._resolve_thread_id = lambda rt: state.thread_id
        monkeypatch.setitem(
            sys.modules, "deerflow.tools.builtins.list_uploaded_files_tool", m
        )

    if "deerflow.tools.types" not in sys.modules:
        m = ModuleType("deerflow.tools.types")
        m.Runtime = object
        monkeypatch.setitem(sys.modules, "deerflow.tools.types", m)

    if "deerflow.tools.mcp_metadata" not in sys.modules:
        m = ModuleType("deerflow.tools.mcp_metadata")
        m.get_mcp_source = lambda tool: getattr(tool, "_mcp_source", None)
        monkeypatch.setitem(sys.modules, "deerflow.tools.mcp_metadata", m)

    if "deerflow.config.paths" not in sys.modules:
        m = ModuleType("deerflow.config.paths")
        m.get_paths = lambda: SimpleNamespace(base_dir=tmp_path)
        monkeypatch.setitem(sys.modules, "deerflow.config.paths", m)

    if "deerflow.runtime.user_context" not in sys.modules:
        m = ModuleType("deerflow.runtime.user_context")
        m.resolve_runtime_user_id = lambda rt: state.user_id
        monkeypatch.setitem(sys.modules, "deerflow.runtime.user_context", m)

    if "langchain.tools" not in sys.modules:
        m = ModuleType("langchain.tools")

        def _tool(fn):
            fn.coroutine = fn
            return fn

        m.tool = _tool
        monkeypatch.setitem(sys.modules, "langchain.tools", m)

    if "langchain.agents" in sys.modules and not hasattr(
        sys.modules["langchain.agents"], "AgentState"
    ):
        monkeypatch.setattr(sys.modules["langchain.agents"], "AgentState", dict, raising=False)

    if "langchain.agents.middleware" not in sys.modules:
        m = ModuleType("langchain.agents.middleware")

        class _Middleware:
            def __class_getitem__(cls, _item):
                return cls

        m.AgentMiddleware = _Middleware
        monkeypatch.setitem(sys.modules, "langchain.agents.middleware", m)

    if "langchain.messages" not in sys.modules:
        m = ModuleType("langchain.messages")
        m.ToolMessage = lambda **kw: SimpleNamespace(**kw)
        monkeypatch.setitem(sys.modules, "langchain.messages", m)

    if "langchain_core.messages" not in sys.modules:
        m = ModuleType("langchain_core.messages")
        m.HumanMessage = lambda **kw: SimpleNamespace(**kw)
        m.SystemMessage = lambda **kw: SimpleNamespace(**kw)
        m.ToolMessage = lambda **kw: SimpleNamespace(**kw)
        monkeypatch.setitem(sys.modules, "langchain_core.messages", m)

    if "langchain_core.tools" not in sys.modules:
        m = ModuleType("langchain_core.tools")

        def _core_tool(*args, **kwargs):
            def _dec(fn):
                fn.coroutine = fn
                return fn

            return _dec

        m.tool = _core_tool
        monkeypatch.setitem(sys.modules, "langchain_core.tools", m)

    if "langgraph.types" not in sys.modules:
        m = ModuleType("langgraph.types")
        m.Command = lambda **kw: SimpleNamespace(**kw)
        monkeypatch.setitem(sys.modules, "langgraph.types", m)

    for mod_name in [
        "deermate.deerflow_tools",
        "deermate.session_middleware",
        "deermate.continuous_middleware",
    ]:
        monkeypatch.delitem(sys.modules, mod_name, raising=False)

    tools_mod = importlib.import_module("deermate.deerflow_tools")
    cont_mw = importlib.import_module("deermate.continuous_middleware")
    sess_mw = importlib.import_module("deermate.session_middleware")
    monkeypatch.setattr(cont_mw, "profile", lambda rt: state.op)
    return state, tools_mod, sess_mw


async def test_continue_agent_dispatch_agent_and_middleware(
    isolated_deerflow_tools, monkeypatch, tmp_path
):
    state, tools_mod, sess_mw = isolated_deerflow_tools
    runtime = SimpleNamespace(context={"run_id": "r1"}, tool_call_id="call-1")

    # 1. dispatch_agent rejects invalid inputs fail-closed
    bad_goal = await tools_mod.dispatch_agent.coroutine(runtime, "   ", ["code.read"])
    assert bad_goal["status"] == "not_admitted" and bad_goal["reason"] == "invalid_request"

    bad_cap = await tools_mod.dispatch_agent.coroutine(runtime, "fix", ["root.shell"])
    assert bad_cap["status"] == "not_admitted" and bad_cap["reason"] == "invalid_request"

    # 2. dispatch_agent rejects assessor context
    state.op = {"data": {"kind": "assessor", "origin": "event"}}
    blocked = await tools_mod.dispatch_agent.coroutine(runtime, "fix", ["code.read"])
    assert blocked == {
        "status": "not_admitted",
        "admitted": False,
        "reason": "assessor_forbidden",
        "message": "External event assessments cannot dispatch agent execution.",
    }
    state.op = None

    # 3. request_go_dispatch verifies JWT and fails closed when secret missing or HTTP fails
    missing_secret = await tools_mod.request_go_dispatch(
        "alice", "chat-1", "fix", ["code.read"], jwt_secret="short"
    )
    assert missing_secret["reason"] == "control_plane_unavailable"

    secret = "s" * 48
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["path"] = request.url.path
        seen["auth"] = request.headers.get("Authorization", "")
        seen["body"] = json.loads(request.content.decode())
        return httpx.Response(
            200,
            json={
                "decision_id": "disp_01",
                "status": "admitted",
                "admitted": True,
                "chosen": {"device_id": "dev1", "adapter_id": "codex", "display_name": "Codex"},
                "reason": "user_default",
                "message": "ok",
            },
        )

    res = await tools_mod.request_go_dispatch(
        "alice",
        "chat-1",
        "fix login",
        ["code.read", "code.write.worktree"],
        prefer="codex",
        control_url="http://127.0.0.1:8080",
        jwt_secret=secret,
        transport=httpx.MockTransport(handler),
    )
    assert res["admitted"] is True and res["chosen"]["adapter_id"] == "codex"
    assert seen["path"] == "/internal/deermate/agent-dispatch"
    assert seen["body"]["thread_id"] == "chat-1"
    # Verify HS256 JWT signature produced by request_go_dispatch
    token = seen["auth"].removeprefix("Bearer ")
    parts = token.split(".")
    assert len(parts) == 3
    sig = hmac.new(secret.encode(), f"{parts[0]}.{parts[1]}".encode(), hashlib.sha256).digest()
    assert parts[2] == tools_mod._b64url(sig)

    # 4. continue_agent & continue_codex share implementation
    calls = []

    async def fake_continue(submitter, factory, **kwargs):
        calls.append(kwargs)
        return {"task_id": "t1", "parent_task_id": "t0", "status": "submitted"}

    monkeypatch.setattr(tools_mod, "continue_in_chat", fake_continue)
    r1 = await tools_mod.continue_agent.coroutine(runtime, "next step", "t0")
    r2 = await tools_mod.continue_codex.coroutine(runtime, "alias step", "t0")
    assert len(calls) == 2
    assert "native agent session" in r1["message"]
    assert "native agent session" in r2["message"]

    # 5. CodingSessionMiddleware supports new executors and intercepts both names
    mw = sess_mw.CodingSessionMiddleware({"deermate": "claude-code", "q": "qoder"})
    assert "claude-code" in mw.profiles.values()
    intercepted = []

    async def fake_ask(*args, **kwargs):
        intercepted.append(kwargs)
        return {"task_id": "child", "binding_id": "b1"}

    monkeypatch.setattr(sess_mw, "ask_in_chat", fake_ask)
    from deermate.chat_sessions import ChatScope, SessionJournal

    saved = SessionJournal(tmp_path / "sessions.sqlite3")
    monkeypatch.setattr(sess_mw, "journal", lambda: saved)
    fake_app_cfg = SimpleNamespace(
        extensions=SimpleNamespace(
            mcp_servers={
                "deermate": SimpleNamespace(
                    enabled=True,
                    args=[],
                    task_toolsets=[
                        SimpleNamespace(
                            name="s",
                            submit_tool="submit_task",
                            status_tool="get_task_status",
                            cancel_tool="cancel_task",
                        ),
                        SimpleNamespace(
                            name="c",
                            submit_tool="continue_task",
                            status_tool="get_continuation_status",
                            cancel_tool="cancel_continuation_task",
                        ),
                    ],
                )
            }
        )
    )
    monkeypatch.setitem(
        sys.modules,
        "deerflow.config",
        SimpleNamespace(get_app_config=lambda: fake_app_cfg),
    )

    class _FakeSubmitter:
        async def list_tasks(self, **kw):
            return [
                {
                    "id": "parent1",
                    "user_id": "alice",
                    "thread_id": "chat-1",
                    "server_name": "deermate",
                    "driver_name": "ordinary-tools",
                    "driver_data": {
                        "submit_tool": "submit_task",
                        "status_tool": "get_task_status",
                        "cancel_tool": "cancel_task",
                    },
                    "remote_task_id": "a" * 32,
                    "status": "completed",
                    "result": {"session_id": "native-1"},
                    "created_at": "1",
                }
            ]

    state.submitter = _FakeSubmitter()

    async def deny_fallthrough(_):
        raise AssertionError("handler must not be reached")

    for name in ("continue_agent", "continue_codex"):
        await mw.awrap_tool_call(
            SimpleNamespace(
                tool=SimpleNamespace(_mcp_source=None),
                runtime=SimpleNamespace(context={"run_id": "r1"}),
                tool_call={"id": "c1", "name": name, "args": {"message": "go", "task": "parent1"}},
            ),
            deny_fallthrough,
        )
    assert [item["explicit_task"] for item in intercepted] == ["parent1", "parent1"]
    assert ChatScope("alice", "chat-1", "inc-1").key


async def test_bridge_and_relay_forward_optional_adapter_id(tmp_path):
    from deermate.bridge import TaskBridge
    from deermate.relay import RelayDirectoryBridge

    token = tmp_path / "token"
    token.write_text("c" * 40)
    token.chmod(0o600)
    bodies = []

    def handler(request: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(request.content.decode()))
        return httpx.Response(
            201,
            json={
                "task_id": "a" * 32,
                "project_id": "demo",
                "status": "queued",
                "prompt": "fix",
                "created_at": "2026-12-16T00:00:00Z",
                "updated_at": "2026-12-16T00:00:00Z",
                "adapter_id": bodies[-1].get("adapter_id", "codex"),
            },
        )

    bridge = TaskBridge(token, transport=httpx.MockTransport(handler))
    try:
        await bridge.submit("demo", "fix", "k-none")
        await bridge.submit("demo", "fix", "k-custom", adapter_id="claude-code")
    finally:
        await bridge.close()

    assert "adapter_id" not in bodies[0]
    assert bodies[1]["adapter_id"] == "claude-code"

    captured = []

    class _RecordingRelay(RelayDirectoryBridge):
        async def operation(self, name, *, handle=None, project=None, **arguments):
            captured.append((name, project, arguments))
            return {"task_id": "i" * 32 + ":" + "b" * 32, "status": "running"}

    relay = _RecordingRelay(tmp_path / "unused.json")
    await relay.submit("demo", "fix", "r-none")
    await relay.submit("demo", "fix", "r-custom", adapter_id="codex")
    assert "adapter_id" not in captured[0][2]
    assert captured[1][2]["adapter_id"] == "codex"
