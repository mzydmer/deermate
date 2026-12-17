"""Trusted, read-only diagnostics installed through DeerFlow's extension API.

Go still authenticates and admits public requests. These actions inspect the
existing runtime/configuration; they do not enroll servers or invoke MCP tools.
"""

import asyncio
import re
from collections.abc import Mapping
from pathlib import Path

_discovering: set[str] = set()


def worker_tools_config() -> list[dict]:
    return [
        {
            "name": "continue_agent",
            "group": "deermate",
            "use": "deermate.deerflow_tools:continue_agent",
        },
        {
            "name": "dispatch_agent",
            "group": "deermate",
            "use": "deermate.deerflow_tools:dispatch_agent",
        },
        {
            "name": "continue_codex",
            "group": "deermate",
            "use": "deermate.deerflow_tools:continue_codex",
        },
    ]


def runtime_config(worker_enabled: bool = False) -> dict:
    """Shared minimal deployment additions (no host shell or filesystem tools)."""
    tools = [
        {
            "name": "secretary_route",
            "group": "secretary",
            "use": "deermate.continuous_middleware:secretary_route",
        },
        {
            "name": "manage_trigger",
            "group": "secretary",
            "use": "deermate.triggers_middleware:manage_trigger",
        },
        {
            "name": "web_search",
            "group": "web",
            "use": "deerflow.community.ddg_search.tools:web_search_tool",
        },
        {"name": "web_fetch", "group": "web", "use": "deermate.web_tools:web_fetch"},
    ]
    tool_groups = [{"name": "web"}, {"name": "secretary"}]
    if worker_enabled:
        tools = tools + worker_tools_config()
        tool_groups = tool_groups + [{"name": "deermate"}]
    return {
        "extensions": {
            "middlewares": [
                "deermate.observability_middleware:TelemetryMiddleware",
                "deermate.continuous_middleware:ContinuousMiddleware",
                "deermate.briefing_middleware:BriefingActionMiddleware",
                "deermate.session_middleware:CodingSessionMiddleware",
                "deermate.memory_middleware:PersonalMemoryMiddleware",
                "deermate.triggers_middleware:TriggerMiddleware",
            ]
        },
        "tools": tools,
        "tool_groups": tool_groups,
        "plugins": [
            {"name": "deermate-continuous", "use": "deermate.continuous:install", "required": True},
            {"name": "deermate-briefing", "use": "deermate.briefing:install", "required": True},
            {
                "name": "deermate-triggers",
                "use": "deermate.triggers:install",
                "required": True,
            },
            {
                "name": "deermate-memory",
                "use": "deermate.memory:install",
                "required": True,
            },
            {
                "name": "deermate-tooling",
                "use": "deermate.tooling:install",
                "required": True,
            },
            {
                "name": "deermate-policy",
                "use": "deermate.policy_review:install",
                "required": True,
            },
        ],
    }


def _admin(context):
    principal = context.principal
    if not principal.user_id or not principal.is_admin or principal.is_internal:
        raise PermissionError("An administrator account is required")
    return principal


async def _snapshot(scope, owner):
    if scope == "platform":
        from deerflow.config.extensions_config import ExtensionsConfig

        return await asyncio.to_thread(ExtensionsConfig.from_file)
    if scope == "personal":
        from deerflow.mcp.user_config import load_user_mcp_config

        return await asyncio.to_thread(load_user_mcp_config, owner)
    raise ValueError("Unknown connection scope")


async def inventory(payload: Mapping, context) -> dict:
    principal = _admin(context)
    from deerflow.config import get_app_config
    from deerflow.reflection import resolve_variable
    from langchain_core.tools import BaseTool

    config = get_app_config()
    native = []
    for entry in config.tools[:128]:
        try:
            tool = resolve_variable(entry.use, BaseTool)
            ready = tool.name == entry.name
        except Exception:
            ready = False
        native.append({"name": entry.name, "status": "loaded" if ready else "unavailable"})
    connections = []
    for scope in ("platform", "personal"):
        snapshot = await _snapshot(scope, principal.user_id)
        for name, server in list(snapshot.mcp_servers.items())[:128]:
            connections.append({"name": name, "scope": scope, "enabled": server.enabled})
    return {"native": native, "connections": connections}


async def discover(payload: Mapping, context) -> dict:
    principal = _admin(context)
    if principal.user_id in _discovering:
        return {"status": "busy", "tools": []}
    _discovering.add(principal.user_id)
    try:
        return await _discover(payload, principal.user_id)
    finally:
        _discovering.discard(principal.user_id)


async def session_binding(payload: Mapping, context) -> dict:
    principal = _admin(context)
    thread = payload.get("thread_id")
    if not isinstance(thread, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", thread):
        raise ValueError("Choose a conversation")
    if context.agent_runs is None:
        raise PermissionError("Authenticated thread access is unavailable")
    # The host checks fresh thread ownership/permissions, including trash/forks.
    state = await context.agent_runs.get_state(thread_id=thread)
    key = (state.get("values", {}).get("deermate_coding_session") or {}).get("binding_id")
    from .chat_sessions import ChatScope
    from .session_middleware import journal

    saved = journal()
    binding = saved.owned_binding(key, principal.user_id, thread) if isinstance(key, str) else None
    if not binding:
        # Direct admitted work uses the same journal without a redundant model
        # run just to write a checkpoint marker. Resolve only the current owned
        # incarnation after the host's fresh get_state permission check.
        import json
        import sqlite3

        from .briefing import database

        try:
            with sqlite3.connect(database().resolve().as_uri() + "?mode=rw", uri=True) as db:
                db.row_factory = sqlite3.Row
                row = db.execute(
                    "SELECT incarnation,project_id,metadata_json FROM threads_meta "
                    "WHERE thread_id=? AND user_id=?",
                    (thread, principal.user_id),
                ).fetchone()
                if (
                    row
                    and row["incarnation"]
                    and not row["project_id"]
                    and not json.loads(row["metadata_json"] or "{}").get("deerflow_archived")
                ):
                    binding = saved.binding(
                        ChatScope(principal.user_id, thread, row["incarnation"])
                    )
        except (sqlite3.OperationalError, ModuleNotFoundError):
            pass
    if not binding:
        return {"bound": False, "title": state.get("values", {}).get("title")}
    scope = ChatScope(binding["user_id"], binding["thread_id"], binding["incarnation"])
    from deerflow.mcp.tasks.runtime import get_mcp_task_submitter

    records = await get_mcp_task_submitter().list_tasks(
        **scope.query(), limit=50, active_only=False
    )
    head = next((r for r in records if r["id"] == binding["head"]), None)
    if head:
        await asyncio.to_thread(saved.observe, scope, head)
        binding = saved.binding(scope)
    return {
        "bound": True,
        "executor": binding["executor"],
        "round": binding["round"],
        "native_session": binding["native"],
        "task_id": binding["head"],
        "status": "admission_unknown"
        if binding["pending"]
        else (head["status"] if head else "unknown"),
        "title": state.get("values", {}).get("title"),
    }


async def _discover(payload, owner):
    scope, name = payload.get("scope"), payload.get("name")
    if scope not in {"platform", "personal"} or not isinstance(name, str) or not name:
        raise ValueError("Choose a saved connection")
    config = await _snapshot(scope, owner)
    server = config.mcp_servers.get(name)
    if server is None:
        return {"status": "not_configured", "tools": []}
    if not server.enabled:
        return {"status": "disabled", "tools": []}
    from deerflow.mcp.tools import get_mcp_tools_by_server

    try:
        # Exact saved definition, existing auth/lifecycle/session machinery.
        # No URL/command/header comes from the browser, and no call_tool occurs.
        groups = await asyncio.wait_for(
            get_mcp_tools_by_server(
                config,
                server_names=[name],
                personal_user_id=owner if scope == "personal" else None,
            ),
            timeout=20,
        )
    except TimeoutError:
        return {"status": "timeout", "tools": []}
    except Exception:
        # Transport exceptions can contain credential-bearing URLs/headers.
        return {"status": "unavailable", "tools": []}
    result = groups.get(name)
    if result is None:
        return {"status": "unavailable", "tools": []}
    names = [tool.name[:160] for tool in result.tools]
    return {"status": "discovered", "tools": names[:128], "total": len(names)}


def install(registry, config):
    from deerflow_extension_api import BackendAction, BrowserAssets, PluginContribution

    accepted = registry.plugin(
        PluginContribution(
            namespace="deermate.tooling",
            title="工具与连接 / Tools & connections",
            description="Inspect loaded tools and test saved MCP connections without running them.",
            enabled=True,
            frontend=BrowserAssets(
                module="deermate-tooling", root=Path(__file__).parent / "tooling_ui"
            ),
            backend=(
                BackendAction("inventory", inventory),
                BackendAction("discover", discover),
                BackendAction("session_binding", session_binding),
            ),
        )
    )
    if not accepted:
        raise RuntimeError("Pinned DeerFlow plugin UI support is required")
