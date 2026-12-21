"""Native Claude Code streaming adapter (`stream-json` NDJSON stdio protocol)."""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import secrets
import signal
from pathlib import Path
from typing import Any

from .. import telemetry
from ..config import FORBIDDEN_CLAUDE_FLAGS, Settings, find_forbidden_claude_flag
from ..models import Task
from ..rpc import RpcError
from .base import AdapterEvidence, AdapterManifest, AdapterRuntime

CLAUDE_CODE_MANIFEST = AdapterManifest(
    id="claude-code",
    display_name="Claude Code",
    contract_version=1,
    kind="coding",
    capabilities=[
        "code.read",
        "code.write.worktree",
        "shell.worktree",
        "session.resume",
    ],
    write_scope="worktree",
    session_model="native_root",
    interrupt="confirmed",
    outbound_actions=[],
    evidence=AdapterEvidence(diff=True, transcript="bounded", validation_hook=True),
    runtime=AdapterRuntime(binary="claude", min_version="2.0.0"),
)

STOP_TIMEOUT_SECONDS = 3
SUMMARY_LIMIT = 64_000
STDERR_LINE_LIMIT = 64
STDERR_CHAR_LIMIT = 16_000

READ_ONLY_TOOLS = frozenset(
    {
        "Read",
        "Glob",
        "Grep",
        "LS",
        "View",
        "WebFetch",
        "WebSearch",
        "TodoRead",
    }
)
WORKTREE_EDIT_TOOLS = frozenset({"Edit", "Write", "MultiEdit", "NotebookEdit"})

_SECRET_ENV_PREFIXES = (
    "DEERMATE_",
    "GITHUB_",
    "GH_",
    "GITLAB_",
    "AWS_SECRET",
    "AWS_SESSION",
    "GOOGLE_API",
    "GOOGLE_APPLICATION",
    "AZURE_",
    "OPENAI_",
    "SLACK_",
    "LINEAR_",
    "JIRA_",
    "NOTION_",
    "ANTHROPIC_ADMIN",
)
_SECRET_ENV_EXACT = frozenset(
    {
        "CLAUDECODE",
        "JWT_SECRET",
        "SESSION_SECRET",
        "BOT_TOKEN",
    }
)


def sanitize_claude_env(base_env: dict[str, str] | None = None) -> dict[str, str]:
    """Strip DeerMate control-plane and unrelated host secrets before spawning child processes."""
    source = os.environ if base_env is None else base_env
    cleaned: dict[str, str] = {}
    for key, value in source.items():
        upper = key.upper()
        if upper in _SECRET_ENV_EXACT:
            continue
        if any(upper.startswith(prefix) for prefix in _SECRET_ENV_PREFIXES):
            continue
        cleaned[key] = value
    return cleaned


def _bounded(value: Any, *, depth: int = 0) -> Any:
    if depth >= 4:
        return "[truncated]"
    if isinstance(value, str):
        return value[:4000]
    if isinstance(value, (int, float, bool)) or value is None:
        return value
    if isinstance(value, list):
        return [_bounded(item, depth=depth + 1) for item in value[:32]]
    if isinstance(value, dict):
        return {
            str(k)[:128]: _bounded(v, depth=depth + 1)
            for _, (k, v) in zip(range(32), value.items(), strict=False)
        }
    return str(value)[:4000]


def _extract_assistant_text(message: dict[str, Any]) -> str:
    payload = message.get("message")
    if isinstance(payload, dict):
        content = payload.get("content")
        if isinstance(content, str):
            return content
        if isinstance(content, list):
            parts: list[str] = []
            for block in content:
                if isinstance(block, dict) and block.get("type") == "text":
                    text = block.get("text")
                    if isinstance(text, str):
                        parts.append(text)
            if parts:
                return "\n".join(parts)
    text = message.get("text")
    return text if isinstance(text, str) else ""


def _path_within_workspace(workspace: str | None, candidate: str) -> bool:
    if not workspace or not candidate or "\0" in candidate:
        return False
    try:
        root = Path(workspace).resolve(strict=True)
        raw = Path(candidate)
        target = (raw if raw.is_absolute() else root / raw).resolve(strict=False)
        return target.is_relative_to(root)
    except OSError:
        return False


class ClaudeCodeAdapter:
    """Official Claude Code NDJSON streaming adapter (`stream-json`)."""

    manifest = CLAUDE_CODE_MANIFEST

    def __init__(self, settings: Settings, task: Task, record):
        self.settings = settings
        self.task = task
        self.record = record
        self.session_id: str | None = task.session_id
        self.turn_id: str | None = None
        self.summary: str = ""
        self.policy_denied: bool = False
        self.allowed_commands: set[str] = set()
        self.pending_permission: dict[str, Any] | None = None
        self.pending_question: dict[str, Any] | None = None
        self.process: asyncio.subprocess.Process | None = None
        self.reader: asyncio.Task | None = None
        self.stderr_reader: asyncio.Task | None = None
        self.events: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self.stderr_tail: list[str] = []
        self._interrupted: bool = False
        self._session_recorded: bool = False
        self._saw_result: bool = False
        self._write_lock = asyncio.Lock()

    @property
    def allow_write(self) -> bool:
        return self.settings.projects[self.task.project_id].allow_write

    def _build_argv(self) -> list[str]:
        bad_cfg = find_forbidden_claude_flag(self.settings.claude_command)
        if bad_cfg is not None:
            raise RpcError(f"forbidden Claude Code bypass flag: {bad_cfg}")
        argv = [
            *self.settings.claude_command,
            "-p",
            "--verbose",
            "--output-format",
            "stream-json",
            "--input-format",
            "stream-json",
            "--permission-prompt-tool",
            "stdio",
        ]
        if self.settings.model:
            argv.extend(["--model", self.settings.model])
        if self.session_id:
            argv.extend(["--resume", self.session_id])
        if not self.allow_write:
            argv.extend(["--permission-mode", "plan"])
        bad_final = find_forbidden_claude_flag(argv)
        if bad_final is not None:
            raise RpcError(f"forbidden Claude Code bypass flag: {bad_final}")
        return argv

    async def _send_json(self, payload: dict[str, Any]) -> None:
        if not self.process or not self.process.stdin or self.process.stdin.is_closing():
            raise RpcError("Claude Code stdin is not open")
        data = (json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8")
        async with self._write_lock:
            self.process.stdin.write(data)
            await self.process.stdin.drain()

    async def _send_permission_response(
        self,
        request_id: str,
        *,
        allow: bool,
        updated_input: dict[str, Any] | None = None,
        message: str = "",
    ) -> None:
        body: dict[str, Any]
        if allow:
            body = {"behavior": "allow", "updatedInput": updated_input or {}}
        else:
            body = {"behavior": "deny", "message": message or "Denied by DeerMate policy"}
        await self._send_json(
            {
                "type": "control_response",
                "response": {
                    "subtype": "success",
                    "request_id": request_id,
                    "response": body,
                },
            }
        )

    async def _read_stdout(self) -> None:
        assert self.process and self.process.stdout
        try:
            while line := await self.process.stdout.readline():
                text = line.decode("utf-8", errors="replace").strip()
                if not text:
                    continue
                try:
                    parsed = json.loads(text)
                except json.JSONDecodeError:
                    await self.events.put({"type": "deermate/non_json", "raw": text[:1000]})
                    continue
                if isinstance(parsed, dict):
                    await self.events.put(parsed)
        finally:
            returncode: int | None = None
            if self.process:
                with contextlib.suppress(Exception):
                    returncode = await self.process.wait()
            await self.events.put({"_deermate_eof": True, "returncode": returncode})

    async def _read_stderr(self) -> None:
        assert self.process and self.process.stderr
        total = 0
        while line := await self.process.stderr.readline():
            text = line.decode("utf-8", errors="replace").rstrip()[:1000]
            if not text:
                continue
            self.stderr_tail.append(text)
            total += len(text)
            while len(self.stderr_tail) > STDERR_LINE_LIMIT or total > STDERR_CHAR_LIMIT:
                removed = self.stderr_tail.pop(0)
                total -= len(removed)

    async def _signal_group(self, proc: asyncio.subprocess.Process, sig: signal.Signals) -> None:
        if proc.returncode is not None:
            return
        pid = proc.pid
        try:
            if os.getpgid(pid) == pid:
                os.killpg(pid, sig)
                return
        except ProcessLookupError:
            return
        except PermissionError:
            pass
        with contextlib.suppress(ProcessLookupError):
            proc.send_signal(sig)

    @telemetry.observed("claude_code.session.open")
    async def start(self) -> None:
        argv = self._build_argv()
        self.process = await asyncio.create_subprocess_exec(
            *argv,
            cwd=self.task.workspace,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            limit=2 * 1024 * 1024,
            start_new_session=True,
            env=sanitize_claude_env(),
        )
        self.reader = asyncio.create_task(self._read_stdout())
        self.stderr_reader = asyncio.create_task(self._read_stderr())
        if self.session_id:
            await self.record("session.ready", {"session_id": self.session_id})
            self._session_recorded = True
            telemetry.current_attributes({"deermate.native_session_id": self.session_id})
        self.turn_id = f"claude-turn-{secrets.token_hex(8)}"
        await self.record("turn.ready", {"turn_id": self.turn_id})
        telemetry.current_attributes({"deermate.native_turn_id": self.turn_id})
        await self._send_json(
            {
                "type": "user",
                "message": {"role": "user", "content": self.task.prompt},
            }
        )

    async def _record_session_if_present(self, message: dict[str, Any]) -> None:
        sid = message.get("session_id")
        if not isinstance(sid, str) or not sid.strip():
            return
        cleaned = sid.strip()
        if not self._session_recorded or self.session_id != cleaned:
            self.session_id = cleaned
            self._session_recorded = True
            await self.record("session.ready", {"session_id": cleaned})
            telemetry.current_attributes({"deermate.native_session_id": cleaned})

    async def _handle_control_request(self, message: dict[str, Any]) -> None:
        request_id = str(message.get("request_id") or message.get("id") or "")
        req = message.get("request") if isinstance(message.get("request"), dict) else message
        subtype = str(req.get("subtype") or "")
        tool_name = str(req.get("tool_name") or message.get("tool_name") or "")
        raw_input = req.get("input") if isinstance(req.get("input"), dict) else {}
        tool_input = dict(raw_input)

        if tool_name == "AskUserQuestion" or subtype == "ask_user_question":
            if self.pending_permission is not None or self.pending_question is not None:
                raise RpcError("multiple simultaneous input requests are unsupported")
            self.pending_question = {"request_id": request_id, "tool_input": tool_input}
            await self.record(
                "input.required",
                {
                    "kind": "question",
                    "questions": _bounded(tool_input.get("questions", [])),
                },
            )
            return

        if not self.allow_write and tool_name not in READ_ONLY_TOOLS:
            self.policy_denied = True
            await self._send_permission_response(
                request_id,
                allow=False,
                message="Project is read-only under DeerMate policy",
            )
            await self.record(
                "policy.denied",
                {"tool": tool_name or "unknown", "reason": "read_only_project"},
            )
            return

        if tool_name in READ_ONLY_TOOLS:
            await self._send_permission_response(request_id, allow=True, updated_input=tool_input)
            return

        if tool_name in WORKTREE_EDIT_TOOLS:
            blocked_path = req.get("blocked_path")
            if isinstance(blocked_path, str) and blocked_path:
                self.policy_denied = True
                await self._send_permission_response(
                    request_id, allow=False, message="Blocked path outside allowed scope"
                )
                await self.record(
                    "policy.denied",
                    {"tool": tool_name, "reason": "blocked_path"},
                )
                return
            candidate = (
                tool_input.get("file_path")
                or tool_input.get("path")
                or tool_input.get("notebook_path")
            )
            if isinstance(candidate, str) and not _path_within_workspace(
                self.task.workspace, candidate
            ):
                self.policy_denied = True
                await self._send_permission_response(
                    request_id,
                    allow=False,
                    message="Edit target resolves outside task worktree",
                )
                await self.record(
                    "policy.denied",
                    {"tool": tool_name, "reason": "outside_worktree"},
                )
                return
            await self._send_permission_response(request_id, allow=True, updated_input=tool_input)
            return

        # Shell execution (Bash / Shell) or other mutating tools require explicit approval
        cmd = str(tool_input.get("command") or "").strip()
        if cmd and cmd in self.allowed_commands:
            await self._send_permission_response(request_id, allow=True, updated_input=tool_input)
            await self.record(
                "claude.permission.reused",
                {"tool": tool_name or "Bash", "command": cmd[:512]},
            )
            return

        if self.pending_permission is not None or self.pending_question is not None:
            raise RpcError("multiple simultaneous input requests are unsupported")
        self.pending_permission = {
            "request_id": request_id,
            "tool_name": tool_name,
            "tool_input": tool_input,
            "command": cmd,
        }
        display_target = cmd or tool_name or "command"
        await self.record(
            "input.required",
            {
                "kind": "command_permission",
                "adapter": "claude-code",
                "tool_name": tool_name or "Bash",
                "command": display_target[:1000],
                "questions": [
                    {
                        "id": "decision",
                        "header": "Command permission",
                        "question": f"Allow {tool_name or 'Bash'}: {display_target[:500]}?",
                        "options": [
                            {"label": "allow_once"},
                            {"label": "allow_session"},
                            {"label": "deny"},
                        ],
                    }
                ],
            },
        )

    @telemetry.observed("claude_code.turn")
    async def run(self) -> str:
        telemetry.current_attributes(
            {"deermate.native_session_id": self.session_id, "deermate.native_turn_id": self.turn_id}
        )
        while True:
            message = await self.events.get()
            if message.get("_deermate_eof"):
                if self._saw_result:
                    return "interrupted" if self._interrupted else "completed"
                if self._interrupted:
                    return "interrupted"
                rc = message.get("returncode")
                stderr = " | ".join(self.stderr_tail[-5:])
                detail = f"Claude Code exited unexpectedly (code={rc})"
                if stderr:
                    detail = f"{detail}: {stderr[:1000]}"
                raise RpcError(detail)

            await self._record_session_if_present(message)
            msg_type = str(message.get("type") or "")

            if msg_type == "system":
                await self.record("claude.item", {"type": "system", "item": _bounded(message)})
                continue

            if msg_type == "assistant":
                text = _extract_assistant_text(message)
                if text:
                    self.summary = text[:SUMMARY_LIMIT]
                await self.record("claude.item", {"type": "assistant", "item": _bounded(message)})
                continue

            if msg_type == "control_request":
                await self._handle_control_request(message)
                continue

            if msg_type == "result":
                self._saw_result = True
                result_text = message.get("result")
                if isinstance(result_text, str) and result_text:
                    self.summary = result_text[:SUMMARY_LIMIT]
                usage = message.get("usage")
                if isinstance(usage, dict):
                    telemetry.current_attributes(
                        {
                            "gen_ai.usage.input_tokens": usage.get("input_tokens"),
                            "gen_ai.usage.output_tokens": usage.get("output_tokens"),
                        }
                    )
                subtype = str(message.get("subtype") or "")
                is_error = bool(message.get("is_error"))
                await self.record(
                    "claude.turn",
                    {
                        "subtype": subtype,
                        "is_error": is_error,
                        "error": str(message.get("error") or "")[:1000] if is_error else None,
                    },
                )
                if self._interrupted or subtype in {"interrupted", "cancelled"}:
                    telemetry.current_attributes({"deermate.status": "interrupted"})
                    return "interrupted"
                if is_error:
                    telemetry.current_attributes({"deermate.status": "failed"})
                    raise RpcError(
                        str(message.get("result") or message.get("error") or "Claude turn failed")[
                            :2000
                        ]
                    )
                telemetry.current_attributes({"deermate.status": "completed"})
                return "completed"

            # Ignore partial stream_event/rate_limit chatter while preserving bounded user echo
            if msg_type == "user":
                await self.record("claude.item", {"type": "user", "item": _bounded(message)})

    async def answer(self, answers: dict[str, list[str]]) -> None:
        if self.pending_permission is not None:
            pending = self.pending_permission
            self.pending_permission = None
            raw_choices = answers.get("decision")
            if raw_choices is None and answers:
                raw_choices = next(iter(answers.values()))
            choice = (
                str(raw_choices[0]).strip().lower()
                if isinstance(raw_choices, list) and raw_choices
                else ""
            )
            if choice == "allow_once":
                await self._send_permission_response(
                    pending["request_id"],
                    allow=True,
                    updated_input=pending["tool_input"],
                )
            elif choice == "allow_session":
                cmd = pending["command"]
                if cmd:
                    self.allowed_commands.add(cmd)
                await self._send_permission_response(
                    pending["request_id"],
                    allow=True,
                    updated_input=pending["tool_input"],
                )
            else:
                self.policy_denied = True
                await self._send_permission_response(
                    pending["request_id"],
                    allow=False,
                    message="Denied by user",
                )
                await self.record(
                    "policy.denied",
                    {
                        "tool": pending["tool_name"] or "Bash",
                        "command": pending["command"][:512],
                        "reason": "user_denied",
                    },
                )
            return

        if self.pending_question is not None:
            pending_q = self.pending_question
            self.pending_question = None
            formatted = {k: (v[0] if len(v) == 1 else v) for k, v in answers.items()}
            await self._send_permission_response(
                pending_q["request_id"],
                allow=True,
                updated_input={**pending_q["tool_input"], "answers": formatted},
            )
            return

        raise ValueError("no live input request")

    async def interrupt(self) -> None:
        self._interrupted = True
        if not self.process or self.process.returncode is not None:
            return
        with contextlib.suppress(RpcError, OSError, BrokenPipeError):
            await self._send_json(
                {
                    "type": "control_request",
                    "request_id": f"int-{secrets.token_hex(4)}",
                    "request": {"subtype": "interrupt"},
                }
            )
        await self._signal_group(self.process, signal.SIGINT)

    @telemetry.observed("worker.validation")
    async def validate(self, command: list[str]) -> dict:
        if not command:
            raise ValueError("validation command must not be empty")
        proc = await asyncio.create_subprocess_exec(
            *command,
            cwd=self.task.workspace,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            start_new_session=True,
            env=sanitize_claude_env(),
        )
        try:
            stdout_b, stderr_b = await asyncio.wait_for(
                proc.communicate(),
                timeout=self.settings.test_timeout_seconds,
            )
        except (TimeoutError, asyncio.CancelledError):
            await self._signal_group(proc, signal.SIGTERM)
            try:
                await asyncio.wait_for(proc.wait(), 2)
            except TimeoutError:
                await self._signal_group(proc, signal.SIGKILL)
                with contextlib.suppress(TimeoutError, Exception):
                    await asyncio.wait_for(proc.wait(), 2)
            raise

        rc = proc.returncode if proc.returncode is not None else -1
        telemetry.current_attributes(
            {"deermate.validation_status": "passed" if rc == 0 else "failed"}
        )
        if rc != 0:
            telemetry.mark_error()
        return {
            "command": command,
            "exit_code": rc,
            "stdout": stdout_b.decode("utf-8", errors="replace")[:SUMMARY_LIMIT],
            "stderr": stderr_b.decode("utf-8", errors="replace")[:SUMMARY_LIMIT],
        }

    async def close(self) -> None:
        try:
            if self.process and self.process.stdin and not self.process.stdin.is_closing():
                with contextlib.suppress(Exception):
                    self.process.stdin.close()
            if self.process and self.process.returncode is None:
                await self._signal_group(self.process, signal.SIGTERM)
                try:
                    await asyncio.wait_for(self.process.wait(), STOP_TIMEOUT_SECONDS)
                except TimeoutError:
                    await self._signal_group(self.process, signal.SIGKILL)
                    await asyncio.wait_for(self.process.wait(), STOP_TIMEOUT_SECONDS)
        finally:
            for task in (self.reader, self.stderr_reader):
                if task:
                    task.cancel()
                    with contextlib.suppress(asyncio.CancelledError, Exception):
                        await task


__all__ = [
    "CLAUDE_CODE_MANIFEST",
    "ClaudeCodeAdapter",
    "FORBIDDEN_CLAUDE_FLAGS",
    "find_forbidden_claude_flag",
    "sanitize_claude_env",
]
