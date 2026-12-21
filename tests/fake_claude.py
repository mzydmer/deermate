#!/usr/bin/env python3
"""Deterministic local fake Claude Code binary speaking official stream-json NDJSON."""

from __future__ import annotations

import json
import signal
import sys
from pathlib import Path

FORBIDDEN = (
    "--dangerously-skip-permissions",
    "--allow-dangerously-skip-permissions",
    "--yolo",
)


def emit(payload: dict) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def read_json_line() -> dict | None:
    while True:
        raw = sys.stdin.readline()
        if raw == "":
            return None
        line = raw.strip()
        if not line:
            continue
        return json.loads(line)


def find_flag_value(argv: list[str], flag: str) -> str | None:
    for idx, token in enumerate(argv):
        if token == flag and idx + 1 < len(argv):
            return argv[idx + 1]
    return None


def main() -> int:
    argv = sys.argv[1:]
    if "--version" in argv:
        sys.stdout.write("2.3.1 (Claude Code)\n")
        return 0

    for idx, token in enumerate(argv):
        low = token.lower()
        if low in FORBIDDEN or low == "--permission-mode=bypasspermissions":
            sys.stderr.write(f"refused forbidden flag: {token}\n")
            return 99
        if low == "--permission-mode" and idx + 1 < len(argv):
            if argv[idx + 1].lower() == "bypasspermissions":
                sys.stderr.write("refused bypassPermissions\n")
                return 99

    if find_flag_value(argv, "--output-format") != "stream-json":
        sys.stderr.write("expected --output-format stream-json\n")
        return 2
    if find_flag_value(argv, "--input-format") != "stream-json":
        sys.stderr.write("expected --input-format stream-json\n")
        return 2

    resumed_id = find_flag_value(argv, "--resume")
    permission_mode = find_flag_value(argv, "--permission-mode") or "default"
    session_id = resumed_id or "claude-sess-fixture-1"

    interrupted = False

    def handle_sigint(_signum, _frame):
        nonlocal interrupted
        interrupted = True

    signal.signal(signal.SIGINT, handle_sigint)

    initial = read_json_line()
    if initial is None:
        return 1
    msg = initial.get("message") if isinstance(initial.get("message"), dict) else {}
    content = msg.get("content", "")
    prompt = content if isinstance(content, str) else json.dumps(content)

    emit(
        {
            "type": "system",
            "subtype": "init",
            "session_id": session_id,
            "permission_mode": permission_mode,
        }
    )

    if "HANG_FOR_CANCEL" in prompt:
        emit(
            {
                "type": "assistant",
                "session_id": session_id,
                "message": {"role": "assistant", "content": [{"type": "text", "text": "Working"}]},
            }
        )
        while not interrupted:
            try:
                line = read_json_line()
            except KeyboardInterrupt:
                interrupted = True
                break
            if line is None:
                break
            if (
                line.get("type") == "control_request"
                and (line.get("request") or {}).get("subtype") == "interrupt"
            ):
                interrupted = True
                break
        emit(
            {
                "type": "result",
                "subtype": "interrupted",
                "session_id": session_id,
                "is_error": False,
                "result": "Turn interrupted",
            }
        )
        return 0

    def request_tool(req_id: str, tool_name: str, tool_input: dict) -> dict:
        emit(
            {
                "type": "control_request",
                "request_id": req_id,
                "request": {
                    "subtype": "can_use_tool",
                    "tool_name": tool_name,
                    "input": tool_input,
                },
            }
        )
        reply = read_json_line()
        if not reply:
            return {"behavior": "deny", "message": "eof"}
        return ((reply.get("response") or {}).get("response")) or {}

    notes: list[str] = []
    if resumed_id:
        notes.append(f"RESUMED:{resumed_id}")
    notes.append(f"MODE:{permission_mode}")

    if "TRY_EDIT_FILE" in prompt:
        decision = request_tool(
            "req-edit-1",
            "Edit",
            {"file_path": "note.txt", "old_string": "", "new_string": "x"},
        )
        if decision.get("behavior") == "allow":
            Path("note.txt").write_text("edited\n")
            notes.append("EDIT:ALLOWED")
        else:
            notes.append("EDIT:DENIED")

    if "TRY_ESCAPE_EDIT" in prompt:
        decision = request_tool(
            "req-escape-1",
            "Write",
            {"file_path": "../outside.txt", "content": "escape"},
        )
        notes.append(
            "ESCAPE:ALLOWED" if decision.get("behavior") == "allow" else "ESCAPE:DENIED"
        )

    if "ASK_BASH_TWICE:" in prompt:
        spec = prompt.split("ASK_BASH_TWICE:", 1)[1].strip().splitlines()[0]
        cmd1, cmd2 = [part.strip() for part in spec.split("|", 1)]
        d1 = request_tool("req-bash-1", "Bash", {"command": cmd1})
        d2 = request_tool("req-bash-2", "Bash", {"command": cmd2})
        notes.append("BASH_1:" + ("ALLOWED" if d1.get("behavior") == "allow" else "DENIED"))
        notes.append("BASH_2:" + ("ALLOWED" if d2.get("behavior") == "allow" else "DENIED"))
    elif "ASK_BASH:" in prompt:
        cmd = prompt.split("ASK_BASH:", 1)[1].strip().splitlines()[0].strip()
        d1 = request_tool("req-bash-1", "Bash", {"command": cmd})
        notes.append("BASH_1:" + ("ALLOWED" if d1.get("behavior") == "allow" else "DENIED"))

    if "ASK_USER" in prompt:
        d_q = request_tool(
            "req-ask-1",
            "AskUserQuestion",
            {"questions": [{"id": "q1", "question": "Target env?"}]},
        )
        ans = (d_q.get("updatedInput") or {}).get("answers") or {}
        notes.append("ANSWER:" + json.dumps(ans, sort_keys=True))

    if "WRITE_OK" in prompt and permission_mode != "plan":
        Path("claude_patch.txt").write_text("claude-ok\n")
        notes.append("WROTE:claude_patch.txt")

    if "LARGE_OUTPUT" in prompt:
        notes.append("X" * 70_000)

    final_text = " ".join(notes) or "Claude completed cleanly"
    emit(
        {
            "type": "assistant",
            "session_id": session_id,
            "message": {
                "role": "assistant",
                "content": [{"type": "text", "text": final_text}],
            },
        }
    )
    emit(
        {
            "type": "result",
            "subtype": "success",
            "session_id": session_id,
            "is_error": False,
            "result": final_text,
            "usage": {"input_tokens": 120, "output_tokens": 45},
        }
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
