"""Interactive trigger management tool and middleware isolation.

Exposes `manage_trigger` to interactive user chat sessions so the user can say
"remind me tomorrow at 9am ..." naturally. Strictly strips and blocks the tool
inside `assessor` / external event runs and inside temporary conversations.
"""

from __future__ import annotations

import asyncio
import json
from typing import Literal

from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from pydantic import BaseModel, ConfigDict, Field

from .continuous_middleware import profile as continuous_profile
from .triggers import is_forbidden_trigger_context, manage_trigger_in_store


class ManageTriggerCommand(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["create", "list", "pause", "resume", "update", "delete"]
    trigger_id: str = Field(default="", max_length=64)
    title: str = Field(default="", max_length=120)
    prompt: str = Field(default="", max_length=2000)
    kind: Literal["reminder_only", "new_chat_check", "resume_thread"] = "new_chat_check"
    schedule_type: Literal["one_off", "cron"] = "one_off"
    fire_time_iso: str = Field(default="", max_length=64)
    cron_expression: str = Field(default="", max_length=128)
    timezone: str = Field(default="", max_length=64)
    state: str = Field(default="", max_length=32)


@tool("manage_trigger", args_schema=ManageTriggerCommand)
def manage_trigger(**kwargs) -> str:
    """Create, list, pause, resume, update, or delete a user scheduled reminder or
    recurring task. Use `schedule_type='one_off'` with RFC3339 `fire_time_iso` for
    one-time reminders, or `schedule_type='cron'` with a 5-field `cron_expression`
    (minimum 15-minute interval, no '?'). Use `kind='new_chat_check'` (default) to
    run the configured assistant model when fired, or `kind='reminder_only'` for a
    lightweight zero-model reminder notification.
    """
    raise PermissionError("TriggerMiddleware is required to execute manage_trigger")


def _resolve_runtime_identity(runtime) -> tuple[str, str]:
    from deerflow.runtime.user_context import resolve_runtime_user_id

    owner = resolve_runtime_user_id(runtime)
    ctx = getattr(runtime, "context", None) or {}
    thread_id = str(ctx.get("thread_id") or "")
    return owner, thread_id


def _is_forbidden_context(runtime) -> bool:
    op = continuous_profile(runtime)
    try:
        owner, thread_id = _resolve_runtime_identity(runtime)
    except Exception:
        return True
    return is_forbidden_trigger_context(owner=owner, thread_id=thread_id, continuous_op=op)


def filter_trigger_tools(request):
    if _is_forbidden_context(request.runtime):
        return request.override(
            tools=[t for t in request.tools if getattr(t, "name", None) != "manage_trigger"]
        )
    return request


class TriggerMiddleware(AgentMiddleware):
    def wrap_model_call(self, request, handler):
        return handler(filter_trigger_tools(request))

    async def awrap_model_call(self, request, handler):
        filtered = await asyncio.to_thread(filter_trigger_tools, request)
        return await handler(filtered)

    def _run_tool(self, runtime, args: dict) -> str:
        if _is_forbidden_context(runtime):
            raise PermissionError("Trigger management is not allowed in this context")
        owner, thread_id = _resolve_runtime_identity(runtime)
        validated = ManageTriggerCommand.model_validate(args).model_dump()
        action = validated.pop("action")
        result = manage_trigger_in_store(
            owner,
            action,
            validated,
            current_thread_id=thread_id,
        )
        return json.dumps(result, ensure_ascii=False)

    def wrap_tool_call(self, request, handler):
        if request.tool_call["name"] != "manage_trigger":
            return handler(request)
        content = self._run_tool(request.runtime, request.tool_call["args"])
        return ToolMessage(
            content=content, name="manage_trigger", tool_call_id=request.tool_call["id"]
        )

    async def awrap_tool_call(self, request, handler):
        if request.tool_call["name"] != "manage_trigger":
            return await handler(request)
        content = await asyncio.to_thread(
            self._run_tool, request.runtime, request.tool_call["args"]
        )
        return ToolMessage(
            content=content, name="manage_trigger", tool_call_id=request.tool_call["id"]
        )
