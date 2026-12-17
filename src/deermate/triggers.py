"""Scheduled trigger runtime executor and owner-scoped trigger store operations.

Go owns the canonical trigger ledger (`deermate_triggers`), quotas, anti-replay
barriers, and quiet-hours governance. This module provides:
1. The internal `deermate.triggers` plugin action (`execute`) invoked by Go's
   `RunTriggerQueue` to run a direct model turn using the owner's configured model.
2. Safe, owner-scoped trigger CRUD helpers invoked by `TriggerMiddleware` when an
   interactive user asks the assistant to create, list, pause, update, or delete
   a reminder or scheduled check in chat.
"""

from __future__ import annotations

import asyncio
import json
import sqlite3
import time
import uuid
from collections.abc import Mapping
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .briefing import gate

NAMESPACE = "deermate.triggers"
MAX_ACTIVE_TRIGGERS = 30
MIN_CRON_INTERVAL_SECONDS = 900  # 15 minutes


def _parse_cron_field(field: str, min_val: int, max_val: int, *, wrap_sunday: bool = False):
    if not field:
        raise ValueError("Empty cron field")
    wildcard = field == "*"
    values: set[int] = set()
    for part in field.split(","):
        if not part:
            raise ValueError("Empty cron list item")
        step = 1
        range_part = part
        if "/" in part:
            pieces = part.split("/")
            if len(pieces) != 2 or not pieces[0] or not pieces[1]:
                raise ValueError("Malformed cron step")
            step = int(pieces[1])
            if step <= 0:
                raise ValueError("Cron step must be positive")
            range_part = pieces[0]
        if range_part == "*":
            start, end = min_val, (6 if wrap_sunday else max_val)
        elif "-" in range_part:
            bounds = range_part.split("-")
            if len(bounds) != 2 or not bounds[0] or not bounds[1]:
                raise ValueError("Malformed cron range")
            start, end = int(bounds[0]), int(bounds[1])
            if start < min_val or end > max_val or start > end:
                raise ValueError("Cron range out of bounds")
        else:
            val = int(range_part)
            if val < min_val or val > max_val:
                raise ValueError("Cron value out of bounds")
            start = val
            end = (6 if wrap_sunday else max_val) if "/" in part else val
        for v in range(start, end + 1, step):
            values.add(0 if (wrap_sunday and v == 7) else v)
    if not values:
        raise ValueError("Cron field matched no values")
    return values, wildcard


def parse_cron(expr: str) -> dict:
    trimmed = (expr or "").strip()
    if not trimmed or "?" in trimmed:
        raise ValueError("Unsupported or empty cron expression")
    fields = trimmed.split()
    if len(fields) != 5:
        raise ValueError("Expected exactly 5 cron fields")
    mins, _ = _parse_cron_field(fields[0], 0, 59)
    hrs, _ = _parse_cron_field(fields[1], 0, 23)
    dom, dom_wild = _parse_cron_field(fields[2], 1, 31)
    mon, _ = _parse_cron_field(fields[3], 1, 12)
    dow, dow_wild = _parse_cron_field(fields[4], 0, 7, wrap_sunday=True)
    return {
        "raw": " ".join(fields),
        "minutes": mins,
        "hours": hrs,
        "dom": dom,
        "months": mon,
        "dow": dow,
        "dom_wild": dom_wild,
        "dow_wild": dow_wild,
    }


def _match_day(parsed: dict, dt: datetime) -> bool:
    # Python weekday: Mon=0..Sun=6 -> cron Sun=0..Sat=6
    cron_dow = (dt.weekday() + 1) % 7
    dom_ok = dt.day in parsed["dom"]
    dow_ok = cron_dow in parsed["dow"]
    if parsed["dom_wild"] and parsed["dow_wild"]:
        return True
    if parsed["dom_wild"]:
        return dow_ok
    if parsed["dow_wild"]:
        return dom_ok
    return dom_ok or dow_ok


def next_cron_fire(parsed: dict, after_ts: int, tz_name: str) -> int:
    try:
        tz = ZoneInfo(tz_name)
    except ZoneInfoNotFoundError as exc:
        raise ValueError(f"Invalid timezone: {tz_name}") from exc
    dt = datetime.fromtimestamp(after_ts, tz=tz).replace(second=0, microsecond=0) + timedelta(
        minutes=1
    )
    limit = dt + timedelta(days=366 * 4)
    while dt <= limit:
        if dt.month not in parsed["months"]:
            year = dt.year + (1 if dt.month == 12 else 0)
            month = 1 if dt.month == 12 else dt.month + 1
            dt = datetime(year, month, 1, 0, 0, tzinfo=tz)
            continue
        if not _match_day(parsed, dt):
            nxt = (dt + timedelta(days=1)).date()
            dt = datetime(nxt.year, nxt.month, nxt.day, 0, 0, tzinfo=tz)
            continue
        if dt.hour not in parsed["hours"]:
            dt = dt.replace(minute=0) + timedelta(hours=1)
            continue
        if dt.minute not in parsed["minutes"]:
            dt = dt + timedelta(minutes=1)
            continue
        return int(dt.timestamp())
    return 0


def validate_cron_min_interval(parsed: dict, after_ts: int, tz_name: str) -> int:
    first = next_cron_fire(parsed, after_ts, tz_name)
    if not first:
        raise ValueError("Cron schedule never fires within 4 years")
    prev = first
    for _ in range(32):
        nxt = next_cron_fire(parsed, prev, tz_name)
        if not nxt:
            break
        if nxt - prev < MIN_CRON_INTERVAL_SECONDS:
            raise ValueError("Consecutive cron runs must be at least 15 minutes apart")
        prev = nxt
    return first


def _owner_timezone(db: sqlite3.Connection, owner: str) -> str:
    row = db.execute(
        "SELECT timezone FROM deermate_personal_profiles WHERE owner=?", (owner,)
    ).fetchone()
    tz = (row["timezone"] if row and row["timezone"] else "UTC").strip()
    try:
        ZoneInfo(tz)
        return tz
    except ZoneInfoNotFoundError:
        return "UTC"


def _is_temporary_thread(db: sqlite3.Connection, owner: str, thread_id: str) -> bool:
    if not thread_id:
        return False
    row = db.execute(
        "SELECT mode FROM deermate_topic_memory WHERE owner=? AND thread_id=?",
        (owner, thread_id),
    ).fetchone()
    return bool(row and row["mode"] == "temporary")


def is_forbidden_trigger_context(
    *, owner: str, thread_id: str = "", continuous_op: Mapping | None = None
) -> bool:
    """Return True when trigger management must be hidden/blocked (assessor, external
    event/assessment origins, or temporary threads)."""
    if continuous_op is not None:
        data = continuous_op.get("data") or {}
        if data.get("kind") != "router" or data.get("origin") != "user":
            return True
    if not owner:
        return True
    if thread_id:
        with gate(owner) as (db, _):
            if _is_temporary_thread(db, owner, thread_id):
                return True
    return False


def _format_card(row: Mapping) -> dict:
    return {
        "trigger_id": row["id"],
        "title": row["title"],
        "kind": row["kind"],
        "schedule_type": row["schedule_type"],
        "cron_expr": row["cron_expr"],
        "fire_at": row["fire_at"],
        "next_fire_at": row["next_fire_at"],
        "timezone": row["timezone"],
        "autonomy_level": row["autonomy_level"],
        "state": row["state"],
        "revision": row["revision"],
    }


def manage_trigger_in_store(
    owner: str,
    action: str,
    args: Mapping,
    *,
    current_thread_id: str = "",
    now_ts: int | None = None,
) -> dict:
    """Owner-scoped trigger CRUD used by interactive chat/Router tool calls."""
    now = int(time.time()) if now_ts is None else int(now_ts)
    with gate(owner) as (db, _):
        if _is_temporary_thread(db, owner, current_thread_id):
            raise PermissionError("Temporary conversations cannot create or modify triggers")

        if action == "list":
            state_filter = str(args.get("state") or "").strip()
            if state_filter and state_filter != "all":
                rows = db.execute(
                    "SELECT * FROM deermate_triggers WHERE owner=? AND state=? "
                    "ORDER BY next_fire_at ASC, updated_at DESC LIMIT 30",
                    (owner, state_filter),
                ).fetchall()
            else:
                rows = db.execute(
                    "SELECT * FROM deermate_triggers WHERE owner=? AND state!='deleted' "
                    "ORDER BY next_fire_at ASC, updated_at DESC LIMIT 30",
                    (owner,),
                ).fetchall()
            return {"ok": True, "action": "list", "items": [_format_card(dict(r)) for r in rows]}

        if action == "create":
            title = str(args.get("title") or "").strip()
            prompt = str(args.get("prompt") or "").strip()
            kind = str(args.get("kind") or "new_chat_check").strip()
            schedule_type = str(args.get("schedule_type") or "").strip()
            if not title or len(title) > 120:
                raise ValueError("title must be 1..120 characters")
            if len(prompt) > 2000:
                raise ValueError("prompt must be <= 2000 characters")
            if kind not in {"reminder_only", "new_chat_check", "resume_thread"}:
                raise ValueError("Unsupported trigger kind")
            if kind != "reminder_only" and not prompt:
                prompt = title
            if schedule_type not in {"one_off", "cron"}:
                raise ValueError("schedule_type must be one_off or cron")

            tz = str(args.get("timezone") or "").strip() or _owner_timezone(db, owner)
            try:
                ZoneInfo(tz)
            except ZoneInfoNotFoundError as exc:
                raise ValueError("Invalid IANA timezone") from exc

            fire_at = 0
            cron_expr = ""
            if schedule_type == "one_off":
                raw_fire = args.get("fire_time_iso") or args.get("fire_at")
                if isinstance(raw_fire, (int, float)):
                    fire_at = int(raw_fire)
                elif isinstance(raw_fire, str) and raw_fire.strip():
                    dt = datetime.fromisoformat(raw_fire.strip().replace("Z", "+00:00"))
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=ZoneInfo(tz))
                    fire_at = int(dt.timestamp())
                else:
                    raise ValueError("fire_time_iso or fire_at is required for one_off")
                if fire_at < now + 30 or fire_at > now + 365 * 86400:
                    raise ValueError(
                        "fire_at must be at least 30s in the future and within 365 days"
                    )
                next_fire = fire_at
            else:
                parsed = parse_cron(str(args.get("cron_expression") or args.get("cron_expr") or ""))
                cron_expr = parsed["raw"]
                next_fire = validate_cron_min_interval(parsed, now, tz)

            target_thread = str(args.get("target_thread_id") or "").strip()
            if kind == "resume_thread":
                target_thread = target_thread or current_thread_id
                if not target_thread or _is_temporary_thread(db, owner, target_thread):
                    raise PermissionError("Cannot attach trigger to missing or temporary thread")

            db.execute("UPDATE deermate_triggers SET revision=revision WHERE 0")
            active_count = db.execute(
                "SELECT count(*) FROM deermate_triggers WHERE owner=? AND state='active'", (owner,)
            ).fetchone()[0]
            if active_count >= MAX_ACTIVE_TRIGGERS:
                raise ValueError(f"Active trigger limit ({MAX_ACTIVE_TRIGGERS}) reached")

            autonomy_level = str(args.get("autonomy_level") or "L1").strip() or "L1"
            if autonomy_level not in {"L0", "L1", "L2"}:
                raise ValueError("autonomy_level must be L0, L1, or L2")

            trig_id = "trg_" + uuid.uuid4().hex[:24]
            db.execute(
                """INSERT INTO deermate_triggers
                (id,owner,title,prompt,kind,schedule_type,fire_at,cron_expr,timezone,
                 min_interval_sec,start_at,end_at,misfire_policy,skip_if_running,autonomy_level,
                 origin,target_thread_id,target_incarnation,target_work_id,state,policy_revision,
                 next_fire_at,last_fired_at,consecutive_errors,last_error_code,last_error_message,
                 revision,request_hash,created_at,updated_at)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    trig_id,
                    owner,
                    title,
                    prompt,
                    kind,
                    schedule_type,
                    fire_at,
                    cron_expr,
                    tz,
                    MIN_CRON_INTERVAL_SECONDS,
                    0,
                    0,
                    "skip",
                    1,
                    autonomy_level,
                    "router_tool",
                    target_thread,
                    "",
                    "",
                    "active",
                    0,
                    next_fire,
                    0,
                    0,
                    "",
                    "",
                    1,
                    "",
                    now,
                    now,
                ),
            )
            row = dict(
                db.execute("SELECT * FROM deermate_triggers WHERE id=?", (trig_id,)).fetchone()
            )
            return {"ok": True, "action": "create", "deermate_trigger_card": _format_card(row)}

        trig_id = str(args.get("trigger_id") or "").strip()
        if not trig_id:
            raise ValueError("trigger_id is required")

        db.execute("UPDATE deermate_triggers SET revision=revision WHERE 0")
        existing = db.execute(
            "SELECT * FROM deermate_triggers WHERE owner=? AND id=? AND state!='deleted'",
            (owner, trig_id),
        ).fetchone()
        if not existing:
            raise PermissionError("Trigger not found")
        cur = dict(existing)

        if action == "delete":
            db.execute(
                "UPDATE deermate_triggers SET state='deleted', next_fire_at=0, "
                "revision=revision+1, updated_at=? WHERE owner=? AND id=?",
                (now, owner, trig_id),
            )
            return {"ok": True, "action": "delete", "trigger_id": trig_id, "deleted": True}

        if action in {"pause", "resume", "update"}:
            new_state = cur["state"]
            if action == "pause":
                new_state = "paused"
            elif action == "resume":
                new_state = "active"
            elif args.get("state") in {"active", "paused"}:
                new_state = str(args["state"])

            new_title = str(args.get("title") or "").strip() or cur["title"]
            new_prompt = (
                str(args["prompt"]).strip() if args.get("prompt") is not None else cur["prompt"]
            )
            new_tz = str(args.get("timezone") or "").strip() or cur["timezone"]
            new_fire = cur["fire_at"]
            new_cron = cur["cron_expr"]
            if cur["schedule_type"] == "one_off" and (
                args.get("fire_time_iso") or args.get("fire_at")
            ):
                raw_fire = args.get("fire_time_iso") or args.get("fire_at")
                if isinstance(raw_fire, (int, float)):
                    new_fire = int(raw_fire)
                else:
                    dt = datetime.fromisoformat(str(raw_fire).strip().replace("Z", "+00:00"))
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=ZoneInfo(new_tz))
                    new_fire = int(dt.timestamp())
                if new_fire < now + 30:
                    raise ValueError("fire_at must be in the future")
            if cur["schedule_type"] == "cron" and (
                args.get("cron_expression") or args.get("cron_expr")
            ):
                parsed = parse_cron(str(args.get("cron_expression") or args.get("cron_expr")))
                new_cron = parsed["raw"]
                validate_cron_min_interval(parsed, now, new_tz)

            new_autonomy = str(args.get("autonomy_level") or "").strip() or cur["autonomy_level"]
            if new_autonomy not in {"L0", "L1", "L2"}:
                raise ValueError("autonomy_level must be L0, L1, or L2")

            next_fire = 0
            if new_state == "active":
                if cur["schedule_type"] == "one_off":
                    if new_fire <= now:
                        raise ValueError("one_off fire_at is in the past")
                    next_fire = new_fire
                else:
                    parsed = parse_cron(new_cron)
                    next_fire = validate_cron_min_interval(parsed, now, new_tz)

            db.execute(
                "UPDATE deermate_triggers SET title=?, prompt=?, timezone=?, fire_at=?, "
                "cron_expr=?, autonomy_level=?, state=?, next_fire_at=?, consecutive_errors=0, "
                "last_error_code='', last_error_message='', revision=revision+1, updated_at=? "
                "WHERE owner=? AND id=?",
                (
                    new_title,
                    new_prompt,
                    new_tz,
                    new_fire,
                    new_cron,
                    new_autonomy,
                    new_state,
                    next_fire,
                    now,
                    owner,
                    trig_id,
                ),
            )
            row = dict(
                db.execute("SELECT * FROM deermate_triggers WHERE id=?", (trig_id,)).fetchone()
            )
            return {"ok": True, "action": action, "deermate_trigger_card": _format_card(row)}

        raise ValueError(f"Unsupported trigger action: {action}")


def _extract_assistant_text(state) -> str:
    messages = []
    if isinstance(state, Mapping):
        values = state.get("values") or state
        if isinstance(values, Mapping):
            messages = values.get("messages") or []
    elif hasattr(state, "values") and isinstance(state.values, Mapping):
        messages = state.values.get("messages") or []
    for msg in reversed(list(messages)):
        role = msg.get("type") if isinstance(msg, Mapping) else getattr(msg, "type", "")
        if role in {"ai", "assistant"}:
            content = (
                msg.get("content") if isinstance(msg, Mapping) else getattr(msg, "content", "")
            )
            if isinstance(content, str) and content.strip():
                return content.strip()[:500]
            if isinstance(content, list):
                parts = [
                    p.get("text", "")
                    for p in content
                    if isinstance(p, Mapping) and isinstance(p.get("text"), str)
                ]
                joined = "".join(parts).strip()
                if joined:
                    return joined[:500]
    return ""


async def _invoke_direct_model(model_name: str, title: str, prompt: str, tz_name: str) -> str:
    from deerflow.models.factory import create_chat_model
    from langchain_core.messages import HumanMessage, SystemMessage

    model = await asyncio.to_thread(
        create_chat_model,
        model_name,
        thinking_enabled=False,
        attach_tracing=False,
        max_tokens=768,
        max_retries=0,
    )
    sys_msg = SystemMessage(
        content=(
            "You are DeerMate, the user's personal assistant executing a user-scheduled task. "
            f"User timezone: {tz_name}. Provide a concise, actionable result in the user's "
            "language. Do not claim external side effects that were not actually executed."
        )
    )
    user_msg = HumanMessage(content=f"[定时任务: {title}]\n{prompt}")
    response = await model.ainvoke([sys_msg, user_msg])
    content = getattr(response, "content", "")
    if isinstance(content, str):
        return content.strip()[:500]
    return str(content).strip()[:500]


def _read_cached_exec(owner: str, op_id: str) -> dict | None:
    with gate(owner) as (db, _):
        db.execute(
            "CREATE TABLE IF NOT EXISTS deermate_trigger_exec_cache ("
            "owner TEXT NOT NULL, operation_id TEXT NOT NULL, result_json TEXT NOT NULL, "
            "created_at INTEGER NOT NULL, PRIMARY KEY(owner, operation_id))"
        )
        row = db.execute(
            "SELECT result_json FROM deermate_trigger_exec_cache WHERE owner=? AND operation_id=?",
            (owner, op_id),
        ).fetchone()
        return json.loads(row["result_json"]) if row else None


def _write_cached_exec(owner: str, op_id: str, result: dict) -> None:
    with gate(owner) as (db, _):
        db.execute(
            "CREATE TABLE IF NOT EXISTS deermate_trigger_exec_cache ("
            "owner TEXT NOT NULL, operation_id TEXT NOT NULL, result_json TEXT NOT NULL, "
            "created_at INTEGER NOT NULL, PRIMARY KEY(owner, operation_id))"
        )
        db.execute(
            "INSERT OR IGNORE INTO deermate_trigger_exec_cache VALUES(?,?,?,?)",
            (owner, op_id, json.dumps(result, ensure_ascii=False), int(time.time())),
        )


async def execute(payload: Mapping, context) -> dict:
    """Backend plugin action `deermate.triggers/actions/execute` invoked by Go RunTriggerQueue."""
    from .memory import _owner

    owner = _owner(context)
    op_id = str(payload.get("operation_id") or "").strip()
    trigger_id = str(payload.get("trigger_id") or "").strip()
    kind = str(payload.get("kind") or "new_chat_check").strip()
    title = str(payload.get("title") or "").strip()
    prompt = str(payload.get("prompt") or title).strip()
    model_name = str(payload.get("model") or "").strip()
    tz_name = str(payload.get("timezone") or "UTC").strip()
    target_thread_id = str(payload.get("target_thread_id") or "").strip()

    if not op_id or not trigger_id or not model_name:
        raise ValueError("operation_id, trigger_id, and model are required")

    cached = await asyncio.to_thread(_read_cached_exec, owner, op_id)
    if cached is not None:
        return cached

    thread_id = target_thread_id
    run_id = ""
    summary = ""

    if context.agent_runs is not None:
        if kind == "new_chat_check" or not thread_id:
            thread_id = "trigger-" + op_id[-20:]
            try:
                await context.agent_runs.create_thread(thread_id=thread_id)
            except Exception:
                pass
        run = await context.agent_runs.start(
            thread_id=thread_id,
            input={
                "messages": [
                    {
                        "type": "human",
                        "id": "trigger-" + op_id,
                        "content": f"【定时任务：{title}】\n{prompt}",
                        "additional_kwargs": {
                            "deermate_trigger_operation": op_id,
                            "deermate_trigger_id": trigger_id,
                        },
                    }
                ]
            },
            idempotency_key=f"trigger:{op_id}",
        )
        run_id = getattr(run, "run_id", "") or ""
        thread_id = getattr(run, "thread_id", thread_id) or thread_id

        # Bounded poll for assistant output; return handle cleanly if still streaming.
        if hasattr(context.agent_runs, "get_state"):
            for _ in range(10):
                state = await context.agent_runs.get_state(thread_id=thread_id)
                summary = _extract_assistant_text(state)
                if summary:
                    break
                await asyncio.sleep(0.5)
        if not summary:
            summary = f"已按计划触发「{title}」，模型正在或已完成对话处理，点击可查看完整回复。"
    else:
        # Direct bounded model call when running without full agent_runs service.
        summary = await _invoke_direct_model(model_name, title, prompt, tz_name)

    result = {
        "ok": True,
        "thread_id": thread_id,
        "run_id": run_id,
        "summary": summary or title,
        "model": model_name,
    }
    await asyncio.to_thread(_write_cached_exec, owner, op_id, result)
    return result


def install(registry, config):
    from deerflow_extension_api import BackendAction, PluginContribution

    if not registry.plugin(
        PluginContribution(
            namespace=NAMESPACE,
            title="Scheduled triggers",
            enabled=True,
            backend=(BackendAction("execute", execute),),
        )
    ):
        raise RuntimeError("Pinned triggers plugin support is required")
