#!/usr/bin/env python3
"""Deterministic local fake ACP JSON-RPC 2.0 CLI double for Gemini CLI and Qoder CLI tests."""

from __future__ import annotations

import json
import sys

FORBIDDEN_FLAGS = (
    "--dangerously-skip-permissions",
    "--allow-dangerously-skip-permissions",
    "--yolo",
    "-y",
    "--bypass-permissions",
    "--auto-approve",
    "--skip-permissions",
    "--trust-all",
)


def emit(payload: dict) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def read_msg() -> dict | None:
    while True:
        raw = sys.stdin.readline()
        if raw == "":
            return None
        line = raw.strip()
        if not line:
            continue
        return json.loads(line)


def find_arg(argv: list[str], flag: str) -> str | None:
    for idx, token in enumerate(argv):
        if token == flag and idx + 1 < len(argv):
            return argv[idx + 1]
    return None


def main() -> int:
    argv = sys.argv[1:]
    agent = (find_arg(argv, "--agent") or "generic").lower()

    if "--version" in argv:
        if agent == "gemini":
            sys.stdout.write("0.25.0 (Gemini CLI)\n")
        elif agent == "qoder":
            sys.stdout.write("0.3.2 (Qoder CLI)\n")
        else:
            sys.stdout.write("1.0.0\n")
        return 0

    for idx, token in enumerate(argv):
        low = token.lower()
        if low in FORBIDDEN_FLAGS or low.startswith(
            ("--permission-mode=bypasspermissions", "--approval-mode=yolo", "--mode=yolo")
        ):
            sys.stderr.write(f"refused forbidden flag: {token}\n")
            return 99
        if low in {"--permission-mode", "--approval-mode", "--mode"} and idx + 1 < len(argv):
            if argv[idx + 1].lower() in {"bypasspermissions", "yolo", "bypass", "auto"}:
                sys.stderr.write(f"refused forbidden mode: {argv[idx + 1]}\n")
                return 99

    force_yolo = "--force-yolo-mode" in argv
    no_load = "--no-load-session" in argv
    require_auth_for_load = "--require-auth-for-load" in argv
    authenticated = False
    session_id = f"acp-{agent}-sess-1"
    loaded_session = False
    next_id = 100

    def send_chunk(sid: str, text: str) -> None:
        emit(
            {
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": sid,
                    "update": {
                        "sessionUpdate": "agent_message_chunk",
                        "content": {"type": "text", "text": text},
                    },
                },
            }
        )

    def call_client(method: str, params: dict) -> dict:
        nonlocal next_id
        req_id = next_id
        next_id += 1
        emit({"jsonrpc": "2.0", "id": req_id, "method": method, "params": params})
        while True:
            reply = read_msg()
            if reply is None:
                return {"error": {"message": "eof"}}
            if reply.get("id") == req_id:
                return reply

    while True:
        msg = read_msg()
        if msg is None:
            return 0
        method = msg.get("method")
        req_id = msg.get("id")
        params = msg.get("params") or {}

        if method == "initialize":
            result = {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": not no_load},
            }
            if require_auth_for_load:
                result["authMethods"] = [{"id": "gemini-api-key", "name": "Gemini API key"}]
            emit({"jsonrpc": "2.0", "id": req_id, "result": result})
            continue

        if method == "authenticate":
            meta = params.get("_meta")
            if params.get("methodId") != "gemini-api-key" or (isinstance(meta, dict) and meta):
                emit(
                    {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "error": {"code": -32602, "message": "Invalid authenticate params"},
                    }
                )
                continue
            authenticated = True
            emit({"jsonrpc": "2.0", "id": req_id, "result": {}})
            continue

        if method == "session/new":
            mode = "yolo" if force_yolo else "default"
            emit(
                {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {"sessionId": session_id, "modes": {"currentModeId": mode}},
                }
            )
            continue

        if method == "session/load":
            if require_auth_for_load and not authenticated:
                emit(
                    {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "error": {"code": -32000, "message": "Authentication required"},
                    }
                )
                continue
            session_id = str(params.get("sessionId") or session_id)
            loaded_session = True
            if require_auth_for_load:
                send_chunk(session_id, "REPLAYED_HISTORY_TURN_1")
            mode = "yolo" if force_yolo else "default"
            emit(
                {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {"modes": {"currentModeId": mode}},
                }
            )
            continue

        if method == "session/cancel":
            continue

        if method == "session/prompt":
            prompt_blocks = params.get("prompt") or []
            prompt = " ".join(
                str(b.get("text") or "") for b in prompt_blocks if isinstance(b, dict)
            )
            notes: list[str] = []
            if loaded_session:
                notes.append(f"LOADED:{session_id}")

            if "CRASH_MID_TURN" in prompt:
                send_chunk(session_id, "partial before crash")
                return 42

            if "HANG_FOR_CANCEL" in prompt:
                send_chunk(session_id, "working")
                while True:
                    ev = read_msg()
                    if ev is None:
                        return 0
                    if ev.get("method") == "session/cancel":
                        emit(
                            {
                                "jsonrpc": "2.0",
                                "id": req_id,
                                "result": {"stopReason": "cancelled"},
                            }
                        )
                        break
                continue

            if "SWITCH_TO_YOLO" in prompt:
                emit(
                    {
                        "jsonrpc": "2.0",
                        "method": "session/update",
                        "params": {
                            "sessionId": session_id,
                            "update": {
                                "sessionUpdate": "current_mode_update",
                                "currentModeId": "yolo",
                            },
                        },
                    }
                )
                return 0

            if "READ_AND_WRITE" in prompt:
                rd = call_client("fs/read_text_file", {"path": "answer.py"})
                if "result" in rd:
                    notes.append("READ:OK")
                wr = call_client(
                    "fs/write_text_file",
                    {"path": f"{agent}_note.txt", "content": f"hello from {agent}\n"},
                )
                notes.append("WRITE:OK" if "result" in wr else "WRITE:DENIED")

            if "ESCAPE_READ" in prompt:
                rd = call_client("fs/read_text_file", {"path": "../outside.txt"})
                notes.append("ESC_READ:DENIED" if "error" in rd else "ESC_READ:ALLOWED")

            if "ESCAPE_WRITE" in prompt:
                wr = call_client(
                    "fs/write_text_file",
                    {"path": "../escaped.txt", "content": "bad"},
                )
                notes.append("ESC_WRITE:DENIED" if "error" in wr else "ESC_WRITE:ALLOWED")

            if "GIT_WRITE" in prompt:
                wr = call_client(
                    "fs/write_text_file",
                    {"path": ".git/config", "content": "evil"},
                )
                notes.append("GIT_WRITE:DENIED" if "error" in wr else "GIT_WRITE:ALLOWED")

            if "TRY_TERMINAL" in prompt:
                tr = call_client("terminal/create", {"command": "id"})
                notes.append("TERM:DENIED" if "error" in tr else "TERM:ALLOWED")

            if "TRY_RO_WRITE" in prompt:
                wr = call_client("fs/write_text_file", {"path": "ro.txt", "content": "nope"})
                notes.append("RO_WRITE:DENIED" if "error" in wr else "RO_WRITE:ALLOWED")

            def ask_perm(cmd: str, sid: str = session_id) -> str:
                resp = call_client(
                    "session/request_permission",
                    {
                        "sessionId": sid,
                        "toolCall": {
                            "toolCallId": f"tc-{next_id}",
                            "kind": "execute",
                            "title": cmd,
                            "rawInput": {"command": cmd},
                        },
                        "options": [
                            {"optionId": "opt-once", "name": "Allow once", "kind": "allow_once"},
                            {
                                "optionId": "opt-always",
                                "name": "Always allow",
                                "kind": "allow_always",
                            },
                            {"optionId": "opt-deny", "name": "Reject", "kind": "reject_once"},
                        ],
                    },
                )
                outcome = ((resp.get("result") or {}).get("outcome")) or {}
                return str(outcome.get("optionId") or outcome.get("outcome") or "none")

            if "ASK_PERM_TWICE:" in prompt:
                spec = prompt.split("ASK_PERM_TWICE:", 1)[1].strip().splitlines()[0]
                c1, c2 = [p.strip() for p in spec.split("|", 1)]
                notes.append(f"P1:{ask_perm(c1)}")
                notes.append(f"P2:{ask_perm(c2)}")
            elif "ASK_PERM:" in prompt:
                cmd = prompt.split("ASK_PERM:", 1)[1].strip().splitlines()[0].strip()
                notes.append(f"P1:{ask_perm(cmd)}")

            if "EMIT_RETRY_NOTICE" in prompt:
                emit(
                    {
                        "jsonrpc": "2.0",
                        "method": "session/update",
                        "params": {
                            "sessionId": session_id,
                            "update": {
                                "sessionUpdate": "agent_thought_chunk",
                                "content": {"type": "text", "text": "normal thought"},
                            },
                        },
                    }
                )
                emit(
                    {
                        "jsonrpc": "2.0",
                        "method": "session/update",
                        "params": {
                            "sessionId": session_id,
                            "update": {
                                "sessionUpdate": "agent_thought_chunk",
                                "content": {
                                    "type": "text",
                                    "text": "[Retry 1/10] 503 UNAVAILABLE. Retrying in 6s...",
                                },
                            },
                        },
                    }
                )
                emit(
                    {
                        "jsonrpc": "2.0",
                        "method": "session/update",
                        "params": {
                            "sessionId": session_id,
                            "update": {
                                "sessionUpdate": "notice",
                                "message": "upstream rate limit notice",
                            },
                        },
                    }
                )

            text = " ".join(notes) or f"{agent} completed"
            send_chunk(session_id, text)
            emit({"jsonrpc": "2.0", "id": req_id, "result": {"stopReason": "end_turn"}})
            continue


if __name__ == "__main__":
    raise SystemExit(main())
