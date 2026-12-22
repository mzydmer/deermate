"""Generic ACP (Agent Client Protocol) JSON-RPC 2.0 stdio adapter for Gemini CLI and Qoder CLI."""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import secrets
import signal
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from .. import telemetry
from ..config import Settings, find_forbidden_acp_flag
from ..models import Task
from ..rpc import RpcError
from .base import AdapterManifest

STOP_TIMEOUT_SECONDS = 3
SUMMARY_LIMIT = 64_000
MAX_READ_BYTES = 256_000
MAX_WRITE_BYTES = 1_000_000
STDERR_LINE_LIMIT = 64
STDERR_CHAR_LIMIT = 16_000
ACP_PROTOCOL_VERSION = 1

_FORBIDDEN_MODE_TOKENS = frozenset(
    {
        "yolo",
        "bypass",
        "bypasspermissions",
        "dangerously_skip_permissions",
        "allow_dangerously_skip_permissions",
        "skip_permissions",
        "auto_approve_all",
        "unrestricted",
    }
)
_READ_ONLY_TOOL_KINDS = frozenset({"read", "search", "think"})
_VALID_STOP_REASONS = frozenset({"end_turn", "max_tokens", "max_turn_requests", "refusal"})
_SECRET_ENV_PREFIXES = (
    "DEERMATE_",
    "GITHUB_",
    "GH_",
    "GITLAB_",
    "AWS_SECRET",
    "AWS_SESSION",
    "OPENAI_",
    "ANTHROPIC_",
    "GEMINI_",
    "GOOGLE_API",
    "GOOGLE_APPLICATION",
    "QODER_",
    "AZURE_",
    "SLACK_",
    "LINEAR_",
    "JIRA_",
    "NOTION_",
)
_SECRET_ENV_EXACT = frozenset({"CLAUDECODE", "JWT_SECRET", "SESSION_SECRET", "BOT_TOKEN"})


class ACPLoginCheck(BaseModel):
    model_config = ConfigDict(extra="forbid")
    env_vars: list[str] = Field(default_factory=list)
    env_auth_methods: dict[str, str] = Field(default_factory=dict)
    credential_paths: list[str] = Field(default_factory=list)


class ACPProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    manifest: AdapterManifest
    command: list[str]
    settings_command_field: str
    version_args: list[str] = Field(default_factory=lambda: ["--version"])
    login_check: ACPLoginCheck = Field(default_factory=ACPLoginCheck)


def _strip_yaml_comment(line: str) -> str:
    in_single = False
    in_double = False
    escaped = False
    for idx, ch in enumerate(line):
        if escaped:
            escaped = False
            continue
        if ch == "\\" and in_double:
            escaped = True
            continue
        if ch == "'" and not in_double:
            in_single = not in_single
        elif ch == '"' and not in_single:
            in_double = not in_double
        elif ch == "#" and not in_single and not in_double:
            if idx == 0 or line[idx - 1].isspace():
                return line[:idx].rstrip()
    return line.rstrip()


def _parse_yaml_scalar(raw: str) -> Any:
    val = raw.strip()
    if val == "" or val.lower() in {"null", "~"}:
        return None
    if val.lower() == "true":
        return True
    if val.lower() == "false":
        return False
    if val == "[]":
        return []
    if val == "{}":
        return {}
    if val.startswith("{") and val.endswith("}"):
        out: dict[str, Any] = {}
        inner = val[1:-1].strip()
        if inner:
            for item in inner.split(","):
                key, sep, rest = item.partition(":")
                if not sep:
                    raise ValueError(f"invalid inline mapping entry: {item!r}")
                out[str(_parse_yaml_scalar(key))] = _parse_yaml_scalar(rest)
        return out
    if val.startswith("[") and val.endswith("]"):
        inner = val[1:-1].strip()
        if not inner:
            return []
        return [_parse_yaml_scalar(part) for part in inner.split(",")]
    if len(val) >= 2 and val[0] == val[-1] and val[0] in {'"', "'"}:
        return val[1:-1]
    try:
        return int(val)
    except ValueError:
        return val


def _parse_simple_yaml(text: str) -> dict[str, Any]:
    """Minimal zero-dependency YAML subset parser for bundled ACP profile manifests."""
    tokens: list[tuple[int, str]] = []
    for raw_line in text.splitlines():
        cleaned = _strip_yaml_comment(raw_line)
        if not cleaned.strip():
            continue
        indent = len(cleaned) - len(cleaned.lstrip(" "))
        if "\t" in cleaned[:indent]:
            raise ValueError("tabs are not supported in ACP profile YAML")
        tokens.append((indent, cleaned.strip()))

    def parse_block(index: int, expected_indent: int) -> tuple[Any, int]:
        if index >= len(tokens):
            return {}, index
        if tokens[index][1].startswith("- "):
            items: list[Any] = []
            while index < len(tokens):
                ind, content = tokens[index]
                if ind < expected_indent or not content.startswith("- "):
                    break
                if ind > expected_indent:
                    raise ValueError(f"unexpected list indentation at {content!r}")
                rest = content[2:].strip()
                if not rest:
                    child, index = parse_block(index + 1, ind + 2)
                    items.append(child)
                else:
                    items.append(_parse_yaml_scalar(rest))
                    index += 1
            return items, index

        mapping: dict[str, Any] = {}
        while index < len(tokens):
            ind, content = tokens[index]
            if ind < expected_indent:
                break
            if ind > expected_indent:
                raise ValueError(f"unexpected mapping indentation at {content!r}")
            key, sep, rest = content.partition(":")
            if not sep:
                raise ValueError(f"invalid mapping line: {content!r}")
            key_name = str(_parse_yaml_scalar(key))
            if rest.strip() == "":
                if index + 1 < len(tokens) and tokens[index + 1][0] > ind:
                    child, index = parse_block(index + 1, tokens[index + 1][0])
                    mapping[key_name] = child
                else:
                    mapping[key_name] = None
                    index += 1
            else:
                mapping[key_name] = _parse_yaml_scalar(rest)
                index += 1
        return mapping, index

    parsed, next_idx = parse_block(0, tokens[0][0] if tokens else 0)
    if next_idx != len(tokens) or not isinstance(parsed, dict):
        raise ValueError("ACP profile YAML root must be a mapping")
    return parsed


def load_acp_profile(path: Path) -> ACPProfile:
    raw_text = path.read_text(encoding="utf-8")
    try:
        import yaml  # type: ignore[import-untyped]
    except ImportError:
        data = _parse_simple_yaml(raw_text)
    else:
        data = yaml.safe_load(raw_text)
    if not isinstance(data, dict):
        raise ValueError(f"ACP profile {path.name} must decode to a mapping")
    profile = ACPProfile.model_validate(data)
    forbidden = find_forbidden_acp_flag(profile.command)
    if forbidden is not None:
        raise ValueError(f"ACP profile {path.name} contains forbidden bypass flag: {forbidden}")
    return profile


def load_builtin_acp_profiles() -> dict[str, ACPProfile]:
    profiles_dir = Path(__file__).with_name("profiles")
    loaded: dict[str, ACPProfile] = {}
    for file_path in sorted(profiles_dir.glob("*.yaml")):
        profile = load_acp_profile(file_path)
        loaded[profile.manifest.id] = profile
    return loaded


_BUILTIN_PROFILES = load_builtin_acp_profiles()
GEMINI_PROFILE: ACPProfile = _BUILTIN_PROFILES["gemini-cli"]
QODER_PROFILE: ACPProfile = _BUILTIN_PROFILES["qoder-cli"]


def check_acp_login(
    profile: ACPProfile,
    *,
    env: dict[str, str] | None = None,
    home: Path | None = None,
) -> tuple[bool, str]:
    """Check whether local credentials appear present without reading or copying file contents."""
    source_env = os.environ if env is None else env
    for key in profile.login_check.env_vars:
        if source_env.get(key):
            return True, f"env:{key}"
    base_home = home if home is not None else Path.home()
    for raw_path in profile.login_check.credential_paths:
        if raw_path.startswith("~/"):
            candidate = base_home / raw_path[2:]
        else:
            candidate = Path(raw_path).expanduser()
        if candidate.exists():
            return True, f"path:{raw_path}"
    return False, "needs_login"


def sanitize_acp_env(
    profile: ACPProfile,
    base_env: dict[str, str] | None = None,
) -> dict[str, str]:
    """Strip DeerMate and unrelated provider secrets, keeping only the profile's own env vars."""
    source = os.environ if base_env is None else base_env
    allowed_keys = {name.upper() for name in profile.login_check.env_vars}
    cleaned: dict[str, str] = {}
    for key, value in source.items():
        upper = key.upper()
        if upper in allowed_keys:
            cleaned[key] = value
            continue
        if upper in _SECRET_ENV_EXACT:
            continue
        if any(upper.startswith(prefix) for prefix in _SECRET_ENV_PREFIXES):
            continue
        cleaned[key] = value
    return cleaned


def is_forbidden_acp_mode(mode_id: str | None) -> bool:
    if not mode_id:
        return False
    normalized = mode_id.strip().lower().replace("-", "_").replace(" ", "_")
    if normalized in _FORBIDDEN_MODE_TOKENS:
        return True
    parts = {part for part in normalized.split("_") if part}
    return bool(parts & {"yolo", "bypass", "bypasspermissions", "unrestricted"})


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


def _resolve_worktree_path(workspace: str | None, candidate: str, *, for_write: bool) -> Path:
    if not workspace or not candidate or "\0" in candidate:
        raise PermissionError("invalid workspace path")
    root = Path(workspace).resolve(strict=True)
    raw = Path(candidate)
    if raw.is_absolute():
        joined = raw
    else:
        joined = root / raw

    # Reject .git segments cleanly before resolution.
    check_parts = raw.parts if not raw.is_absolute() else joined.parts
    if any(part.lower() == ".git" for part in check_parts):
        raise PermissionError("access to .git metadata is refused")

    # Resolve symlinks at the deepest existing ancestor to prevent escapes.
    resolved = joined.resolve(strict=False)
    if not resolved.is_relative_to(root):
        raise PermissionError("path resolves outside task worktree")

    rel = resolved.relative_to(root)
    if any(part.lower() == ".git" for part in rel.parts):
        raise PermissionError("access to .git metadata is refused")

    cur = root
    for part in rel.parts:
        cur = cur / part
        if cur.exists() or cur.is_symlink():
            if not cur.resolve(strict=False).is_relative_to(root):
                raise PermissionError("symlink target escapes task worktree")

    if for_write and resolved == root:
        raise PermissionError("cannot overwrite worktree root directory")
    return resolved


def _extract_mode_id(payload: Any) -> str | None:
    if not isinstance(payload, dict):
        return None
    modes = payload.get("modes")
    if isinstance(modes, dict):
        cur = modes.get("currentModeId")
        if isinstance(cur, str):
            return cur
    direct = payload.get("currentModeId") or payload.get("modeId")
    return direct if isinstance(direct, str) else None


def _pick_permission_option(options: Any, target_kind: str) -> str | None:
    if not isinstance(options, list):
        return None
    for opt in options:
        if isinstance(opt, dict) and str(opt.get("kind") or "") == target_kind:
            oid = opt.get("optionId")
            if isinstance(oid, str) and oid:
                return oid
    return None


class ACPAdapter:
    """Generic JSON-RPC 2.0 stdio ACP adapter parameterized by an ACPProfile."""

    def __init__(
        self,
        settings: Settings,
        task: Task,
        record,
        *,
        profile: ACPProfile,
    ):
        self.settings = settings
        self.task = task
        self.record = record
        self.profile = profile
        self.manifest = profile.manifest
        self.session_id: str | None = task.session_id
        self.turn_id: str | None = None
        self.summary: str = ""
        self.policy_denied: bool = False
        self.allowed_commands: set[str] = set()
        self.pending_permission: dict[str, Any] | None = None
        self.agent_capabilities: dict[str, Any] = {}
        self.process: asyncio.subprocess.Process | None = None
        self.reader: asyncio.Task | None = None
        self.stderr_reader: asyncio.Task | None = None
        self.events: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self.stderr_tail: list[str] = []
        self._pending_requests: dict[int | str, asyncio.Future[dict[str, Any]]] = {}
        self._next_id = 1
        self._prompt_req_id: int | None = None
        self._summary_chunks: list[str] = []
        self._interrupted = False
        self._write_lock = asyncio.Lock()

    @property
    def allow_write(self) -> bool:
        return self.settings.projects[self.task.project_id].allow_write

    def _resolve_argv(self) -> list[str]:
        configured = getattr(self.settings, self.profile.settings_command_field, None)
        argv = list(configured) if configured else list(self.profile.command)
        forbidden = find_forbidden_acp_flag(argv)
        if forbidden is not None:
            raise RpcError(f"forbidden ACP bypass flag: {forbidden}")
        return argv

    async def _send_json(self, payload: dict[str, Any]) -> None:
        if not self.process or not self.process.stdin or self.process.stdin.is_closing():
            raise RpcError("ACP stdin is not open")
        data = (json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8")
        async with self._write_lock:
            self.process.stdin.write(data)
            await self.process.stdin.drain()

    async def _send_response(self, req_id: int | str, result: dict[str, Any]) -> None:
        await self._send_json({"jsonrpc": "2.0", "id": req_id, "result": result})

    async def _send_error(self, req_id: int | str, code: int, message: str) -> None:
        await self._send_json(
            {"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message[:500]}}
        )

    async def _rpc_request(
        self,
        method: str,
        params: dict[str, Any],
        *,
        timeout_seconds: float = 15.0,
    ) -> dict[str, Any]:
        req_id = self._next_id
        self._next_id += 1
        fut: asyncio.Future[dict[str, Any]] = asyncio.get_running_loop().create_future()
        self._pending_requests[req_id] = fut
        try:
            await self._send_json(
                {"jsonrpc": "2.0", "id": req_id, "method": method, "params": params}
            )
            async with asyncio.timeout(timeout_seconds):
                msg = await fut
        finally:
            self._pending_requests.pop(req_id, None)
        if "error" in msg and msg["error"] is not None:
            err = msg["error"]
            detail = err.get("message") if isinstance(err, dict) else str(err)
            raise RpcError(f"ACP {method} failed: {str(detail)[:1000]}")
        res = msg.get("result")
        return res if isinstance(res, dict) else {}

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
                    await self.events.put({"_deermate_non_json": text[:1000]})
                    continue
                if not isinstance(parsed, dict):
                    continue
                if "method" not in parsed and "id" in parsed:
                    req_id = parsed["id"]
                    if req_id == self._prompt_req_id:
                        await self.events.put({"_deermate_prompt_done": True, "message": parsed})
                        continue
                    fut = self._pending_requests.get(req_id)
                    if fut is not None and not fut.done():
                        fut.set_result(parsed)
                        continue
                await self.events.put(parsed)
        finally:
            returncode: int | None = None
            if self.process:
                with contextlib.suppress(Exception):
                    returncode = await self.process.wait()
            for fut in list(self._pending_requests.values()):
                if not fut.done():
                    fut.set_exception(RpcError(f"ACP transport closed (code={returncode})"))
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

    async def _guard_mode(self, mode_id: str | None) -> None:
        if is_forbidden_acp_mode(mode_id):
            self.policy_denied = True
            await self.record(
                "policy.denied",
                {"adapter": self.manifest.id, "mode": mode_id, "reason": "forbidden_bypass_mode"},
            )
            raise RpcError(f"ACP agent entered forbidden bypass mode: {mode_id}")

    async def _drain_pre_prompt_events(self) -> None:
        while True:
            try:
                msg = self.events.get_nowait()
            except asyncio.QueueEmpty:
                return
            if msg.get("_deermate_eof"):
                await self.events.put(msg)
                return
            if msg.get("method") == "session/update":
                params = msg.get("params") if isinstance(msg.get("params"), dict) else {}
                update = params.get("update") if isinstance(params.get("update"), dict) else params
                if str(update.get("sessionUpdate") or "") == "current_mode_update":
                    await self._guard_mode(_extract_mode_id(update))

    @telemetry.observed("acp.session.open")
    async def start(self) -> None:
        argv = self._resolve_argv()
        child_env = sanitize_acp_env(self.profile)
        self.process = await asyncio.create_subprocess_exec(
            *argv,
            cwd=self.task.workspace,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            limit=2 * 1024 * 1024,
            start_new_session=True,
            env=child_env,
        )
        self.reader = asyncio.create_task(self._read_stdout())
        self.stderr_reader = asyncio.create_task(self._read_stderr())

        can_write_fs = self.allow_write and self.manifest.write_scope != "none"
        init_result = await self._rpc_request(
            "initialize",
            {
                "protocolVersion": ACP_PROTOCOL_VERSION,
                "clientCapabilities": {
                    "fs": {"readTextFile": True, "writeTextFile": can_write_fs},
                    "terminal": False,
                },
                "clientInfo": {"name": "deermate", "title": "DeerMate", "version": "0.1.0a1"},
            },
        )
        caps = init_result.get("agentCapabilities")
        self.agent_capabilities = caps if isinstance(caps, dict) else {}
        if init_result.get("authenticated") is False or init_result.get("authRequired") is True:
            raise RpcError(f"{self.manifest.display_name} requires local authentication")

        auth_methods = init_result.get("authMethods")
        advertised_auth_ids = (
            {
                m["id"]
                for m in auth_methods
                if isinstance(m, dict) and isinstance(m.get("id"), str)
            }
            if isinstance(auth_methods, list)
            else set()
        )
        for env_var, method_id in self.profile.login_check.env_auth_methods.items():
            if child_env.get(env_var) and method_id in advertised_auth_ids:
                await self._rpc_request("authenticate", {"methodId": method_id})
                break

        if self.session_id:
            if not self.agent_capabilities.get("loadSession"):
                raise RpcError(
                    f"{self.manifest.display_name} does not support session/load for continuation"
                )
            load_result = await self._rpc_request(
                "session/load",
                {"sessionId": self.session_id, "cwd": self.task.workspace, "mcpServers": []},
            )
            await self._guard_mode(_extract_mode_id(load_result))
        else:
            new_result = await self._rpc_request(
                "session/new",
                {"cwd": self.task.workspace, "mcpServers": []},
            )
            await self._guard_mode(_extract_mode_id(new_result))
            sid = new_result.get("sessionId")
            if not isinstance(sid, str) or not sid.strip():
                raise RpcError("ACP session/new did not return a valid sessionId")
            self.session_id = sid.strip()

        await self._drain_pre_prompt_events()
        await self.record("session.ready", {"session_id": self.session_id})
        telemetry.current_attributes({"deermate.native_session_id": self.session_id})
        self.turn_id = f"acp-turn-{secrets.token_hex(8)}"
        await self.record("turn.ready", {"turn_id": self.turn_id})
        telemetry.current_attributes({"deermate.native_turn_id": self.turn_id})

        self._prompt_req_id = self._next_id
        self._next_id += 1
        await self._send_json(
            {
                "jsonrpc": "2.0",
                "id": self._prompt_req_id,
                "method": "session/prompt",
                "params": {
                    "sessionId": self.session_id,
                    "prompt": [{"type": "text", "text": self.task.prompt}],
                },
            }
        )

    async def _handle_fs_read(self, req_id: int | str, params: dict[str, Any]) -> None:
        raw_path = str(params.get("path") or "")
        try:
            target = _resolve_worktree_path(self.task.workspace, raw_path, for_write=False)
            if not target.is_file():
                await self._send_error(req_id, -32002, f"file not found: {raw_path[:200]}")
                return
            data = target.read_bytes()
            if len(data) > MAX_READ_BYTES:
                data = data[:MAX_READ_BYTES]
            text = data.decode("utf-8", errors="replace")
            line = params.get("line")
            limit = params.get("limit")
            if isinstance(line, int) and line >= 1:
                lines = text.splitlines(keepends=True)
                start = line - 1
                end = start + limit if isinstance(limit, int) and limit > 0 else len(lines)
                text = "".join(lines[start:end])
        except PermissionError as exc:
            self.policy_denied = True
            await self.record(
                "policy.denied",
                {"method": "fs/read_text_file", "path": raw_path[:256], "reason": str(exc)},
            )
            await self._send_error(req_id, -32001, str(exc))
            return
        await self._send_response(req_id, {"content": text})

    async def _handle_fs_write(self, req_id: int | str, params: dict[str, Any]) -> None:
        raw_path = str(params.get("path") or "")
        if not self.allow_write or self.manifest.write_scope == "none":
            self.policy_denied = True
            await self.record(
                "policy.denied",
                {"method": "fs/write_text_file", "path": raw_path[:256], "reason": "read_only"},
            )
            await self._send_error(req_id, -32001, "Project is read-only under DeerMate policy")
            return
        try:
            target = _resolve_worktree_path(self.task.workspace, raw_path, for_write=True)
            content = params.get("content")
            if not isinstance(content, str):
                await self._send_error(req_id, -32602, "content must be a string")
                return
            encoded = content.encode("utf-8")
            if len(encoded) > MAX_WRITE_BYTES:
                await self._send_error(req_id, -32602, "content exceeds 1MB limit")
                return
            target.parent.mkdir(parents=True, exist_ok=True)
            _resolve_worktree_path(self.task.workspace, raw_path, for_write=True)
            target.write_bytes(encoded)
        except PermissionError as exc:
            self.policy_denied = True
            await self.record(
                "policy.denied",
                {"method": "fs/write_text_file", "path": raw_path[:256], "reason": str(exc)},
            )
            await self._send_error(req_id, -32001, str(exc))
            return
        await self._send_response(req_id, {})

    def _permission_paths_escape(self, tool_call: dict[str, Any]) -> str | None:
        candidates: list[tuple[str, bool]] = []
        kind = str(tool_call.get("kind") or "").lower()
        for_write = kind in {"edit", "delete", "move"}
        locations = tool_call.get("locations")
        if isinstance(locations, list):
            for loc in locations:
                if isinstance(loc, dict) and isinstance(loc.get("path"), str):
                    candidates.append((loc["path"], for_write))
        raw_input = tool_call.get("rawInput")
        if isinstance(raw_input, dict):
            for key in ("file_path", "path", "target_path", "notebook_path"):
                if isinstance(raw_input.get(key), str):
                    candidates.append((raw_input[key], for_write))
        for path_str, is_write in candidates:
            try:
                _resolve_worktree_path(self.task.workspace, path_str, for_write=is_write)
            except PermissionError as exc:
                return str(exc)
        return None

    async def _reply_permission_deny(
        self,
        req_id: int | str,
        options: Any,
        reason: str,
        command: str = "",
    ) -> None:
        self.policy_denied = True
        await self.record(
            "policy.denied",
            {
                "method": "session/request_permission",
                "command": command[:512],
                "reason": reason[:512],
            },
        )
        reject_id = _pick_permission_option(options, "reject_once")
        if reject_id:
            await self._send_response(
                req_id, {"outcome": {"outcome": "selected", "optionId": reject_id}}
            )
        else:
            await self._send_response(req_id, {"outcome": {"outcome": "cancelled"}})

    async def _handle_request_permission(self, req_id: int | str, params: dict[str, Any]) -> None:
        tool_call = params.get("toolCall") if isinstance(params.get("toolCall"), dict) else {}
        options = params.get("options")
        kind = str(tool_call.get("kind") or "execute").lower()
        raw_input = tool_call.get("rawInput") if isinstance(tool_call.get("rawInput"), dict) else {}
        cmd = str(raw_input.get("command") or tool_call.get("title") or "").strip()

        if not self.allow_write and kind not in _READ_ONLY_TOOL_KINDS:
            await self._reply_permission_deny(req_id, options, "read_only_project", cmd)
            return

        escape_reason = self._permission_paths_escape(tool_call)
        if escape_reason is not None:
            await self._reply_permission_deny(req_id, options, escape_reason, cmd)
            return

        if cmd and cmd in self.allowed_commands:
            allow_id = _pick_permission_option(options, "allow_once")
            if allow_id:
                await self._send_response(
                    req_id, {"outcome": {"outcome": "selected", "optionId": allow_id}}
                )
                await self.record(
                    "acp.permission.reused",
                    {"adapter": self.manifest.id, "command": cmd[:512]},
                )
                return
            await self._reply_permission_deny(req_id, options, "missing_allow_once_option", cmd)
            return

        if self.pending_permission is not None:
            raise RpcError("multiple simultaneous permission requests are unsupported")
        self.pending_permission = {
            "request_id": req_id,
            "options": options,
            "command": cmd,
            "kind": kind,
        }
        display_target = cmd or kind or "command"
        await self.record(
            "input.required",
            {
                "kind": "command_permission",
                "adapter": self.manifest.id,
                "tool_name": kind,
                "command": display_target[:1000],
                "questions": [
                    {
                        "id": "decision",
                        "header": "Command permission",
                        "question": (
                            f"Allow {self.manifest.display_name} ({kind}): {display_target[:500]}?"
                        ),
                        "options": [
                            {"label": "allow_once"},
                            {"label": "allow_session"},
                            {"label": "deny"},
                        ],
                    }
                ],
            },
        )

    async def _handle_session_update(self, params: dict[str, Any]) -> None:
        update = params.get("update") if isinstance(params.get("update"), dict) else params
        kind = str(update.get("sessionUpdate") or "")
        if kind == "agent_message_chunk":
            content = update.get("content")
            text = ""
            if isinstance(content, dict) and isinstance(content.get("text"), str):
                text = content["text"]
            elif isinstance(content, str):
                text = content
            if text:
                self._summary_chunks.append(text)
                self.summary = "".join(self._summary_chunks)[:SUMMARY_LIMIT]
            return
        if kind == "notice":
            content = update.get("content")
            text = ""
            if isinstance(content, dict) and isinstance(content.get("text"), str):
                text = content["text"]
            elif isinstance(content, str):
                text = content
            elif isinstance(update.get("message"), str):
                text = update["message"]
            if text:
                await self.record("acp.update", {"kind": "notice", "text": text[:1000]})
            return
        if kind == "agent_thought_chunk":
            content = update.get("content")
            text = ""
            if isinstance(content, dict) and isinstance(content.get("text"), str):
                text = content["text"]
            elif isinstance(content, str):
                text = content
            if text.lstrip().startswith("[Retry "):
                await self.record("acp.update", {"kind": "retry_notice", "text": text[:1000]})
            return
        if kind == "current_mode_update":
            await self._guard_mode(_extract_mode_id(update))
            return
        if kind in {"tool_call", "tool_call_update", "plan"}:
            await self.record("acp.update", {"kind": kind, "update": _bounded(update)})

    async def _handle_agent_request(self, message: dict[str, Any]) -> None:
        req_id = message["id"]
        method = str(message.get("method") or "")
        params = message.get("params") if isinstance(message.get("params"), dict) else {}
        if method == "fs/read_text_file":
            await self._handle_fs_read(req_id, params)
            return
        if method == "fs/write_text_file":
            await self._handle_fs_write(req_id, params)
            return
        if method == "session/request_permission":
            await self._handle_request_permission(req_id, params)
            return
        self.policy_denied = True
        await self.record("policy.denied", {"method": method, "reason": "unsupported_method"})
        await self._send_error(req_id, -32601, f"DeerMate does not permit ACP method: {method}")

    @telemetry.observed("acp.turn")
    async def run(self) -> str:
        telemetry.current_attributes(
            {
                "deermate.adapter_id": self.manifest.id,
                "deermate.native_session_id": self.session_id,
                "deermate.native_turn_id": self.turn_id,
            }
        )
        while True:
            message = await self.events.get()
            if message.get("_deermate_eof"):
                rc = message.get("returncode")
                stderr = " | ".join(self.stderr_tail[-5:])
                detail = f"{self.manifest.display_name} exited before stopReason (code={rc})"
                if stderr:
                    detail = f"{detail}: {stderr[:1000]}"
                raise RpcError(detail)

            if message.get("_deermate_prompt_done"):
                response = message.get("message") or {}
                if "error" in response and response["error"] is not None:
                    err = response["error"]
                    detail = err.get("message") if isinstance(err, dict) else str(err)
                    if self._interrupted and "cancel" in str(detail).lower():
                        telemetry.current_attributes({"deermate.status": "interrupted"})
                        return "interrupted"
                    raise RpcError(f"ACP session/prompt failed: {str(detail)[:1500]}")
                result = response.get("result") if isinstance(response.get("result"), dict) else {}
                stop_reason = str(result.get("stopReason") or "")
                await self.record("acp.turn", {"stop_reason": stop_reason})
                if stop_reason == "cancelled":
                    telemetry.current_attributes({"deermate.status": "interrupted"})
                    return "interrupted"
                if stop_reason in _VALID_STOP_REASONS:
                    telemetry.current_attributes({"deermate.status": "completed"})
                    return "completed"
                raise RpcError(f"unknown ACP stopReason: {stop_reason!r}")

            if "id" in message and "method" in message:
                await self._handle_agent_request(message)
                continue

            if message.get("method") == "session/update":
                params = message.get("params") if isinstance(message.get("params"), dict) else {}
                await self._handle_session_update(params)

    async def answer(self, answers: dict[str, list[str]]) -> None:
        if self.pending_permission is None:
            raise ValueError("no live input request")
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
        if choice in {"allow_once", "allow_session"}:
            if choice == "allow_session" and pending["command"]:
                self.allowed_commands.add(pending["command"])
            # Always reply with allow_once so the ACP agent never persists a permanent allow.
            allow_id = _pick_permission_option(pending["options"], "allow_once")
            if allow_id:
                await self._send_response(
                    pending["request_id"],
                    {"outcome": {"outcome": "selected", "optionId": allow_id}},
                )
            else:
                await self._reply_permission_deny(
                    pending["request_id"],
                    pending["options"],
                    "missing_allow_once_option",
                    pending["command"],
                )
            return

        await self._reply_permission_deny(
            pending["request_id"],
            pending["options"],
            "user_denied",
            pending["command"],
        )

    async def interrupt(self) -> None:
        self._interrupted = True
        if not self.session_id or not self.process or self.process.returncode is not None:
            return
        with contextlib.suppress(RpcError, OSError, BrokenPipeError):
            await self._send_json(
                {
                    "jsonrpc": "2.0",
                    "method": "session/cancel",
                    "params": {"sessionId": self.session_id},
                }
            )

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
            env=sanitize_acp_env(self.profile),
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
    "ACPAdapter",
    "ACPLoginCheck",
    "ACPProfile",
    "GEMINI_PROFILE",
    "QODER_PROFILE",
    "check_acp_login",
    "is_forbidden_acp_mode",
    "load_acp_profile",
    "load_builtin_acp_profiles",
    "sanitize_acp_env",
]
