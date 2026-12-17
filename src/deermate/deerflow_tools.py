"""Optional tool provider loaded via pinned DeerFlow's supported tools[].use config."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import time
from typing import Annotated

import httpx
from deerflow.mcp.tasks.models import TaskSubmitRequest
from deerflow.mcp.tasks.runtime import get_mcp_task_submitter
from deerflow.mcp_scope import runtime_thread_incarnation
from deerflow.tools.builtins.list_uploaded_files_tool import _resolve_thread_id, _resolve_user_id
from deerflow.tools.types import Runtime
from langchain.tools import tool

from .adapters.base import ADAPTER_ID_PATTERN, KNOWN_CAPABILITIES
from .conversation import ConversationError, continue_in_chat

ALLOWED_CONTROL_INTERNAL_ORIGINS = frozenset({"http://control:8080", "http://127.0.0.1:8080"})
_ADAPTER_ID_RE = re.compile(ADAPTER_ID_PATTERN)


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _hs256_jwt(
    secret: str,
    user_id: str,
    *,
    purpose: str = "deermate-agent-dispatch",
    now: int | None = None,
) -> str:
    ts = int(time.time()) if now is None else now
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    payload = _b64url(
        json.dumps(
            {"sub": user_id, "purpose": purpose, "iat": ts, "exp": ts + 60},
            separators=(",", ":"),
        ).encode()
    )
    signing_input = f"{header}.{payload}"
    signature = _b64url(
        hmac.new(secret.encode("utf-8"), signing_input.encode("ascii"), hashlib.sha256).digest()
    )
    return f"{signing_input}.{signature}"


def validate_dispatch_inputs(
    goal: str, capabilities: list[str], prefer: str | None = None
) -> tuple[str, list[str], str | None]:
    if not isinstance(goal, str) or "\0" in goal:
        raise ValueError("goal must be a valid non-empty string")
    clean_goal = goal.strip()
    if not (1 <= len(clean_goal) <= 4000):
        raise ValueError("goal must be between 1 and 4000 characters")
    if not isinstance(capabilities, list) or not capabilities:
        raise ValueError("capabilities must be a non-empty list")
    if len(capabilities) > len(KNOWN_CAPABILITIES):
        raise ValueError("too many requested capabilities")
    clean_caps: list[str] = []
    seen: set[str] = set()
    for cap in capabilities:
        if not isinstance(cap, str) or cap not in KNOWN_CAPABILITIES:
            raise ValueError(f"unknown capability requested: {cap!r}")
        if cap in seen:
            raise ValueError(f"duplicate capability requested: {cap}")
        seen.add(cap)
        clean_caps.append(cap)
    clean_prefer: str | None = None
    if prefer is not None:
        if not isinstance(prefer, str) or "\0" in prefer:
            raise ValueError("preferred adapter ID must be a string")
        stripped = prefer.strip()
        if stripped:
            if not _ADAPTER_ID_RE.fullmatch(stripped):
                raise ValueError("preferred adapter ID has an invalid format")
            clean_prefer = stripped
    return clean_goal, clean_caps, clean_prefer


async def request_go_dispatch(
    user_id: str,
    thread_id: str,
    goal: str,
    capabilities: list[str],
    prefer: str | None = None,
    *,
    control_url: str | None = None,
    jwt_secret: str | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict:
    target = (
        control_url
        if control_url is not None
        else os.environ.get("DEERMATE_CONTROL_INTERNAL_URL", "http://control:8080")
    ).rstrip("/")
    if target not in ALLOWED_CONTROL_INTERNAL_ORIGINS:
        return {
            "status": "not_admitted",
            "admitted": False,
            "reason": "control_plane_unavailable",
            "message": "Internal control-plane origin is not configured.",
        }
    secret = jwt_secret if jwt_secret is not None else os.environ.get("AUTH_JWT_SECRET", "")
    if len(secret) < 32:
        return {
            "status": "not_admitted",
            "admitted": False,
            "reason": "control_plane_unavailable",
            "message": "Control-plane dispatch authorization is unavailable.",
        }
    token = _hs256_jwt(secret, user_id)
    body = {
        "thread_id": thread_id,
        "goal": goal,
        "capabilities": capabilities,
        "prefer": prefer or "",
    }
    try:
        async with httpx.AsyncClient(
            trust_env=False,
            follow_redirects=False,
            timeout=15,
            transport=transport,
        ) as client:
            response = await client.post(
                f"{target}/internal/deermate/agent-dispatch",
                headers={"Authorization": f"Bearer {token}"},
                json=body,
            )
    except Exception:
        return {
            "status": "not_admitted",
            "admitted": False,
            "reason": "control_plane_unavailable",
            "message": "Control-plane dispatch admission check could not be reached.",
        }
    if response.status_code != 200 or len(response.content) > 32_768:
        return {
            "status": "not_admitted",
            "admitted": False,
            "reason": "control_plane_unavailable",
            "message": (
                f"Control-plane dispatch admission rejected the request ({response.status_code})."
            ),
        }
    try:
        data = response.json()
    except ValueError:
        return {
            "status": "not_admitted",
            "admitted": False,
            "reason": "control_plane_unavailable",
            "message": "Control-plane dispatch admission returned an invalid response.",
        }
    if not isinstance(data, dict) or not isinstance(data.get("status"), str):
        return {
            "status": "not_admitted",
            "admitted": False,
            "reason": "control_plane_unavailable",
            "message": "Control-plane dispatch admission returned an incomplete response.",
        }
    return data


async def _continue_agent_impl(runtime: Runtime, message: str, task: str | None = None) -> dict:
    try:
        result = await continue_in_chat(
            get_mcp_task_submitter(),
            TaskSubmitRequest,
            user_id=_resolve_user_id(runtime),
            thread_id=_resolve_thread_id(runtime),
            incarnation=runtime_thread_incarnation(runtime),
            call_id=getattr(runtime, "tool_call_id", None),
            run_id=(runtime.context or {}).get("run_id"),
            message=message,
            task=task,
        )
        if result.get("task_id") and not result.get("reconciled"):
            result["message"] = (
                "Follow-up is tracked in this chat using the same native agent session "
                "and workspace."
            )
        return result
    except ConversationError as error:
        return {"status": "not_submitted", "message": str(error)}
    except Exception:
        # A timeout/error can follow admission. Do not expose transport details or retry.
        return {
            "status": "outcome_unknown",
            "message": "Follow-up was not confirmed. Inspect this chat's background tasks; "
            "do not resubmit or start a replacement native session automatically.",
        }


@tool
async def continue_agent(
    runtime: Runtime,
    message: Annotated[str, "The next question or change for the existing native agent session."],
    task: Annotated[
        str | None,
        "Public DeerFlow task ID from this chat, not a native/remote ID. "
        "Omit only for one unambiguous finished conversation.",
    ] = None,
) -> dict:
    """Ask a follow-up in the same native agent session and workspace in this chat.

    Use for explanations and further edits after a previous agent task finishes.
    Every round has a new tracked task and notification, preserving earlier results.
    Do not start a replacement task on an error: inspect status first. This tool
    never approves recovery or answers native permission/form requests.
    """
    return await _continue_agent_impl(runtime, message, task)


@tool
async def continue_codex(
    runtime: Runtime,
    message: Annotated[str, "The next question or change for the existing remote session."],
    task: Annotated[
        str | None,
        "Public DeerFlow task ID from this chat, not a native/remote ID. "
        "Omit only for one unambiguous finished conversation.",
    ] = None,
) -> dict:
    """Compatibility alias for `continue_agent` (retained for one release cycle).

    Ask a follow-up in the same native agent session and workspace in this chat.
    Do not start a replacement task on an error: inspect status first. This tool
    never approves recovery or answers native permission/form requests.
    """
    return await _continue_agent_impl(runtime, message, task)


@tool
async def dispatch_agent(
    runtime: Runtime,
    goal: Annotated[str, "Bounded engineering or research goal to execute on an admitted agent."],
    capabilities: Annotated[
        list[str],
        "Required capability tags (e.g. code.read, code.write.worktree, shell.worktree, "
        "session.resume, repo.read, web.read).",
    ],
    prefer: Annotated[
        str | None,
        "Optional preferred adapter ID (for example codex or claude-code). "
        "Final execution choice is determined by the Go control plane.",
    ] = None,
) -> dict:
    """Submit a capability-based agent dispatch request for Go control-plane admission.

    The Go control plane evaluates enabled adapters, device readiness, grants, and
    required capabilities deterministically before returning the admitted target.
    Untrusted external assessments are forbidden from calling this tool.
    """
    from .continuous_middleware import profile as continuous_profile

    try:
        op = continuous_profile(runtime)
    except PermissionError:
        return {
            "status": "not_admitted",
            "admitted": False,
            "reason": "assessor_forbidden",
            "message": "Unverified or external assessment contexts cannot dispatch agents.",
        }
    if op and op["data"].get("kind") == "assessor":
        return {
            "status": "not_admitted",
            "admitted": False,
            "reason": "assessor_forbidden",
            "message": "External event assessments cannot dispatch agent execution.",
        }
    try:
        user_id = _resolve_user_id(runtime)
        thread_id = _resolve_thread_id(runtime)
    except Exception:
        return {
            "status": "not_admitted",
            "admitted": False,
            "reason": "missing_chat_context",
            "message": "Authenticated chat context is required before dispatching an agent.",
        }
    if (
        not isinstance(user_id, str)
        or not user_id
        or not isinstance(thread_id, str)
        or not thread_id
    ):
        return {
            "status": "not_admitted",
            "admitted": False,
            "reason": "missing_chat_context",
            "message": "Authenticated chat context is required before dispatching an agent.",
        }
    try:
        clean_goal, clean_caps, clean_prefer = validate_dispatch_inputs(goal, capabilities, prefer)
    except ValueError as error:
        return {
            "status": "not_admitted",
            "admitted": False,
            "reason": "invalid_request",
            "message": str(error),
        }
    return await request_go_dispatch(user_id, thread_id, clean_goal, clean_caps, clean_prefer)
