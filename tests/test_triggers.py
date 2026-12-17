"""Offline unit tests for Python P1 scheduled triggers plugin and middleware isolation."""

from __future__ import annotations

import asyncio
import sqlite3
from types import SimpleNamespace

import pytest

from deermate import briefing, triggers


def _seed_db(tmp_path):
    db_path = tmp_path / "deerflow.db"
    conn = sqlite3.connect(db_path)
    conn.executescript(
        """
        CREATE TABLE users (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL,
            system_role TEXT NOT NULL DEFAULT 'admin',
            disabled INTEGER NOT NULL DEFAULT 0,
            needs_setup INTEGER NOT NULL DEFAULT 0,
            token_version INTEGER NOT NULL DEFAULT 1
        );
        CREATE TABLE deermate_personal_profiles (
            owner TEXT PRIMARY KEY,
            timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai'
        );
        CREATE TABLE deermate_topic_memory (
            owner TEXT NOT NULL,
            thread_id TEXT NOT NULL,
            mode TEXT NOT NULL,
            PRIMARY KEY(owner, thread_id)
        );
        CREATE TABLE deermate_triggers (
            id TEXT PRIMARY KEY,
            owner TEXT NOT NULL,
            title TEXT NOT NULL,
            prompt TEXT NOT NULL DEFAULT '',
            kind TEXT NOT NULL,
            schedule_type TEXT NOT NULL,
            fire_at INTEGER NOT NULL DEFAULT 0,
            cron_expr TEXT NOT NULL DEFAULT '',
            timezone TEXT NOT NULL,
            min_interval_sec INTEGER NOT NULL DEFAULT 900,
            start_at INTEGER NOT NULL DEFAULT 0,
            end_at INTEGER NOT NULL DEFAULT 0,
            misfire_policy TEXT NOT NULL DEFAULT 'skip',
            skip_if_running INTEGER NOT NULL DEFAULT 1,
            autonomy_level TEXT NOT NULL DEFAULT 'L1',
            origin TEXT NOT NULL DEFAULT 'user_ui',
            target_thread_id TEXT NOT NULL DEFAULT '',
            target_incarnation TEXT NOT NULL DEFAULT '',
            target_work_id TEXT NOT NULL DEFAULT '',
            state TEXT NOT NULL DEFAULT 'active',
            policy_revision INTEGER NOT NULL DEFAULT 0,
            next_fire_at INTEGER NOT NULL DEFAULT 0,
            last_fired_at INTEGER NOT NULL DEFAULT 0,
            consecutive_errors INTEGER NOT NULL DEFAULT 0,
            last_error_code TEXT NOT NULL DEFAULT '',
            last_error_message TEXT NOT NULL DEFAULT '',
            revision INTEGER NOT NULL DEFAULT 1,
            request_hash TEXT NOT NULL DEFAULT '',
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        INSERT INTO users(id, email) VALUES('alice', 'alice@example.com');
        INSERT INTO users(id, email) VALUES('bob', 'bob@example.com');
        INSERT INTO deermate_personal_profiles(owner, timezone) VALUES('alice', 'Asia/Shanghai');
        INSERT INTO deermate_topic_memory(owner, thread_id, mode)
        VALUES('alice', 'temp-1', 'temporary');
        """
    )
    conn.commit()
    conn.close()
    return db_path


def test_python_cron_parser_and_min_interval():
    parsed = triggers.parse_cron("0 9 * * 1-5")
    first = triggers.validate_cron_min_interval(parsed, 1797000000, "Asia/Shanghai")
    assert first > 1797000000

    with pytest.raises(ValueError, match="15 minutes"):
        fast = triggers.parse_cron("*/5 * * * *")
        triggers.validate_cron_min_interval(fast, 1797000000, "Asia/Shanghai")

    with pytest.raises(ValueError):
        triggers.parse_cron("0 9 ? * 1-5")


def test_manage_trigger_crud_and_temporary_thread_rejection(tmp_path, monkeypatch):
    db_path = _seed_db(tmp_path)
    monkeypatch.setattr(briefing, "database", lambda: db_path)

    # Temporary thread is strictly rejected
    with pytest.raises(PermissionError, match="Temporary"):
        triggers.manage_trigger_in_store(
            "alice",
            "create",
            {
                "title": "临时对话不允许设提醒",
                "schedule_type": "cron",
                "cron_expression": "0 9 * * *",
            },
            current_thread_id="temp-1",
            now_ts=1797000000,
        )

    # Create direct-model scheduled task from normal chat
    created = triggers.manage_trigger_in_store(
        "alice",
        "create",
        {
            "title": "工作日晨间汇总",
            "prompt": "梳理今天要推进的工作和历史遗留问题",
            "kind": "new_chat_check",
            "schedule_type": "cron",
            "cron_expression": "0 9 * * 1-5",
        },
        current_thread_id="chat-normal",
        now_ts=1797000000,
    )
    assert created["ok"] is True
    card = created["deermate_trigger_card"]
    assert card["trigger_id"].startswith("trg_")
    assert card["timezone"] == "Asia/Shanghai"
    assert card["kind"] == "new_chat_check"

    # Cross-owner isolation: bob cannot pause or delete alice's trigger
    with pytest.raises(PermissionError, match="not found"):
        triggers.manage_trigger_in_store("bob", "pause", {"trigger_id": card["trigger_id"]})

    # Pause & delete by owner
    paused = triggers.manage_trigger_in_store(
        "alice", "pause", {"trigger_id": card["trigger_id"]}, now_ts=1797000100
    )
    assert paused["deermate_trigger_card"]["state"] == "paused"

    deleted = triggers.manage_trigger_in_store(
        "alice", "delete", {"trigger_id": card["trigger_id"]}, now_ts=1797000200
    )
    assert deleted["deleted"] is True


def test_execute_action_direct_model_and_idempotent_cache(tmp_path, monkeypatch):
    db_path = _seed_db(tmp_path)
    monkeypatch.setattr(briefing, "database", lambda: db_path)

    calls = {"start": 0, "create_thread": 0}

    class FakeAgentRuns:
        async def create_thread(self, *, thread_id):
            calls["create_thread"] += 1
            return SimpleNamespace(thread_id=thread_id)

        async def start(self, *, thread_id, input, idempotency_key):
            calls["start"] += 1
            return SimpleNamespace(thread_id=thread_id, run_id="run-direct-1")

        async def get_state(self, *, thread_id):
            return {
                "values": {
                    "messages": [{"type": "ai", "content": "模型已完成定时复盘：共 3 项建议。"}]
                }
            }

    ctx = SimpleNamespace(
        principal=SimpleNamespace(user_id="alice", is_internal=False),
        agent_runs=FakeAgentRuns(),
    )
    payload = {
        "operation_id": "trgop_1234567890abcdef",
        "trigger_id": "trg_01",
        "kind": "new_chat_check",
        "title": "晨间复盘",
        "prompt": "帮我总结今天的安排",
        "model": "deepseek-chat",
        "timezone": "Asia/Shanghai",
    }

    res1 = asyncio.run(triggers.execute(payload, ctx))
    assert res1["ok"] is True
    assert res1["run_id"] == "run-direct-1"
    assert "模型已完成定时复盘" in res1["summary"]
    assert calls["start"] == 1

    # Re-calling with same operation_id hits cache and NEVER double-invokes model
    res2 = asyncio.run(triggers.execute(payload, ctx))
    assert res2 == res1
    assert calls["start"] == 1


def test_trigger_context_isolation_blocks_assessor_external_and_temporary(tmp_path, monkeypatch):
    db_path = _seed_db(tmp_path)
    monkeypatch.setattr(briefing, "database", lambda: db_path)

    # 1. Assessor context -> forbidden
    assert (
        triggers.is_forbidden_trigger_context(
            owner="alice",
            thread_id="normal-chat",
            continuous_op={"data": {"kind": "assessor", "origin": "event"}},
        )
        is True
    )

    # 2. Non-user origin Router -> forbidden
    assert (
        triggers.is_forbidden_trigger_context(
            owner="alice",
            thread_id="normal-chat",
            continuous_op={"data": {"kind": "router", "origin": "assessment"}},
        )
        is True
    )

    # 3. Temporary thread -> forbidden
    assert (
        triggers.is_forbidden_trigger_context(
            owner="alice",
            thread_id="temp-1",
            continuous_op=None,
        )
        is True
    )

    # 4. Normal user chat -> allowed
    assert (
        triggers.is_forbidden_trigger_context(
            owner="alice",
            thread_id="normal-chat",
            continuous_op=None,
        )
        is False
    )

    # 5. Interactive user Router -> allowed
    assert (
        triggers.is_forbidden_trigger_context(
            owner="alice",
            thread_id="router-thread",
            continuous_op={"data": {"kind": "router", "origin": "user"}},
        )
        is False
    )


def test_manage_trigger_in_store_supports_l2_and_blocks_l3(tmp_path, monkeypatch):
    import pytest

    db_path = _seed_db(tmp_path)
    monkeypatch.setattr(briefing, "database", lambda: db_path)

    res = triggers.manage_trigger_in_store(
        "alice",
        "create",
        {
            "title": "L2 预备草稿",
            "kind": "reminder_only",
            "schedule_type": "cron",
            "cron_expression": "0 9 * * *",
            "autonomy_level": "L2",
        },
        now_ts=1_700_000_000,
    )
    assert res["ok"] is True
    assert res["deermate_trigger_card"]["autonomy_level"] == "L2"

    tid = res["deermate_trigger_card"]["trigger_id"]
    upd = triggers.manage_trigger_in_store(
        "alice",
        "update",
        {"trigger_id": tid, "autonomy_level": "L0"},
        now_ts=1_700_000_010,
    )
    assert upd["deermate_trigger_card"]["autonomy_level"] == "L0"

    with pytest.raises(ValueError, match="L0, L1, or L2"):
        triggers.manage_trigger_in_store(
            "alice",
            "create",
            {
                "title": "L3 被拒",
                "kind": "reminder_only",
                "schedule_type": "cron",
                "cron_expression": "0 9 * * *",
                "autonomy_level": "L3",
            },
            now_ts=1_700_000_020,
        )
