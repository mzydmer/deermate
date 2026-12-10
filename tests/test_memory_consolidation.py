"""Unit tests for bounded memory consolidation and episodic pre-task context recall."""

import sqlite3
import types
from pathlib import Path

import pytest

from deermate.memory import PersonalMemory
from deermate.memory_consolidation import (
    ConsolidationOutput,
    valid_consolidation_run,
    validate_consolidation_actions,
)


def _create_memory_schema(db: sqlite3.Connection) -> None:
    db.executescript(
        """
        CREATE TABLE users(id TEXT PRIMARY KEY, disabled INTEGER, needs_setup INTEGER);
        CREATE TABLE deermate_personal_profiles(
            owner TEXT PRIMARY KEY REFERENCES users(id),
            display_name TEXT NOT NULL DEFAULT '',
            timezone TEXT NOT NULL DEFAULT 'UTC',
            memory_enabled INTEGER NOT NULL DEFAULT 1,
            auto_capture_enabled INTEGER NOT NULL DEFAULT 1,
            proactive_enabled INTEGER NOT NULL DEFAULT 1,
            episode_recall_enabled INTEGER NOT NULL DEFAULT 1,
            consolidation_schedule TEXT NOT NULL DEFAULT 'off',
            revision INTEGER NOT NULL DEFAULT 1,
            policy_revision INTEGER NOT NULL DEFAULT 1,
            deletion_revision INTEGER NOT NULL DEFAULT 0,
            policy_origin TEXT NOT NULL DEFAULT 'user_choice',
            policy_version INTEGER NOT NULL DEFAULT 2
        );
        CREATE TABLE deermate_memory_refs(
            id TEXT PRIMARY KEY,
            owner TEXT NOT NULL,
            category TEXT NOT NULL,
            scope TEXT NOT NULL DEFAULT 'personal',
            source_id TEXT NOT NULL,
            status TEXT NOT NULL,
            revision INTEGER NOT NULL DEFAULT 1,
            content_hash TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            slot TEXT NOT NULL DEFAULT '',
            expires_at INTEGER NOT NULL DEFAULT 0,
            lifecycle_state TEXT NOT NULL DEFAULT 'active',
            valid_at INTEGER NOT NULL DEFAULT 0,
            invalid_at INTEGER NOT NULL DEFAULT 0,
            superseded_by TEXT NOT NULL DEFAULT '',
            stale_reason TEXT NOT NULL DEFAULT '',
            last_recalled_at INTEGER NOT NULL DEFAULT 0,
            recall_count INTEGER NOT NULL DEFAULT 0,
            consolidation_run_id TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE deermate_memory_barriers(
            owner TEXT NOT NULL,
            fact_id TEXT NOT NULL,
            deletion_revision INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            PRIMARY KEY(owner, fact_id)
        );
        CREATE TABLE deermate_memory_sources(
            operation_id TEXT PRIMARY KEY,
            owner TEXT NOT NULL,
            thread_id TEXT NOT NULL,
            run_id TEXT NOT NULL,
            message_id TEXT NOT NULL,
            message_hash TEXT NOT NULL,
            incarnation TEXT NOT NULL,
            policy_revision INTEGER NOT NULL,
            deletion_revision INTEGER NOT NULL,
            observed_at INTEGER NOT NULL,
            admitted_at INTEGER NOT NULL,
            invalidated_at INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE deermate_memory_projects(
            owner TEXT NOT NULL,
            id TEXT NOT NULL,
            label TEXT NOT NULL,
            PRIMARY KEY(owner, id)
        );
        CREATE TABLE deermate_memory_project_topics(
            owner TEXT NOT NULL,
            thread_id TEXT NOT NULL,
            project_id TEXT NOT NULL,
            PRIMARY KEY(owner, thread_id)
        );
        CREATE TABLE deermate_topic_memory(
            owner TEXT NOT NULL,
            thread_id TEXT NOT NULL,
            mode TEXT NOT NULL,
            PRIMARY KEY(owner, thread_id)
        );
        CREATE TABLE deermate_memory_usage(
            owner TEXT NOT NULL,
            fact_id TEXT NOT NULL,
            thread_id TEXT NOT NULL,
            last_used INTEGER NOT NULL,
            PRIMARY KEY(owner, fact_id, thread_id)
        );
        CREATE TABLE deermate_work_episodes(
            id TEXT PRIMARY KEY,
            owner TEXT NOT NULL,
            work_id TEXT NOT NULL,
            thread_id TEXT NOT NULL,
            project_label TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL,
            goal_summary TEXT NOT NULL,
            outcome_status TEXT NOT NULL,
            validation_status TEXT NOT NULL,
            touched_artifacts TEXT NOT NULL DEFAULT '[]',
            open_issues TEXT NOT NULL DEFAULT '',
            source_revision INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL,
            archived_at INTEGER NOT NULL DEFAULT 0,
            UNIQUE(owner, work_id)
        );
        """
    )


def test_consolidation_schema_and_evidence_filters():
    facts = {
        "mem_1": {"id": "mem_1", "content": "回答请先给结论再说原因，不要直接跑长命令"},
        "mem_2": {"id": "mem_2", "content": "deermate 项目修改数据库前注意验证单测"},
    }
    parsed = ConsolidationOutput.model_validate(
        {
            "actions": [
                {
                    "action_kind": "extract_lesson",
                    "source_fact_ids": ["mem_1"],
                    "content": "不要直接跑长命令，先给结论",
                    "category": "lesson",
                    "scope": "personal",
                    "project": "",
                    "evidence": "先给结论再说原因，不要直接跑长命令",
                    "reason": "提炼行为避坑教训",
                },
                {
                    "action_kind": "merge",
                    "source_fact_ids": ["mem_2"],
                    "content": "编造的内容",
                    "category": "preference",
                    "scope": "personal",
                    "project": "",
                    "evidence": "不存在的引用片段",
                    "reason": "无原文依据",
                },
                {
                    "action_kind": "archive_expired",
                    "source_fact_ids": ["mem_unknown"],
                    "content": "",
                    "category": "",
                    "scope": "personal",
                    "project": "",
                    "evidence": "",
                    "reason": "过期",
                },
                {
                    "action_kind": "extract_lesson",
                    "source_fact_ids": ["mem_1"],
                    "content": "remember sk-live-secret-token-123",
                    "category": "lesson",
                    "scope": "personal",
                    "project": "",
                    "evidence": "回答请先给结论",
                    "reason": "secret check",
                },
            ]
        }
    )
    accepted = validate_consolidation_actions(parsed, facts)
    assert len(accepted) == 1
    assert accepted[0]["action_kind"] == "extract_lesson"
    assert accepted[0]["category"] == "lesson"


def test_valid_consolidation_run_rejects_policy_drift():
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    profile = {"memory_enabled": 1, "policy_revision": 2}
    run = {"owner": "u1", "status": "running", "policy_revision": 2}
    valid_consolidation_run(db, "u1", profile, run)

    with pytest.raises(PermissionError):
        valid_consolidation_run(db, "u1", {"memory_enabled": 1, "policy_revision": 3}, run)
    with pytest.raises(PermissionError):
        valid_consolidation_run(db, "u1", {"memory_enabled": 0, "policy_revision": 2}, run)


def test_relevant_episodes_respects_limit_and_project_priority(tmp_path: Path):
    db_path = tmp_path / "deerflow.db"
    with sqlite3.connect(db_path) as db:
        _create_memory_schema(db)
        db.execute("INSERT INTO users VALUES('alice',0,0),('bob',0,0)")
        db.execute("INSERT INTO deermate_personal_profiles(owner) VALUES('alice'),('bob')")
        for idx in range(5):
            db.execute(
                "INSERT INTO deermate_work_episodes VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0)",
                (
                    f"ep_a_{idx}",
                    "alice",
                    f"work_{idx}",
                    f"thread_{idx}",
                    "deermate" if idx == 1 else "other",
                    f"任务 {idx} 控制面路由检查",
                    "验证路由记忆关联召回与备份恢复",
                    "completed",
                    "passed",
                    '["backend/memory_governance.go"]',
                    "",
                    1,
                    1000 + idx,
                ),
            )
        db.execute(
            "INSERT INTO deermate_work_episodes VALUES"
            "('ep_arch','alice','work_arch','t_arch','deermate',"
            "'已归档路由记录','不应被召回','completed','passed','[]','',1,9999,500)"
        )
        db.execute(
            "INSERT INTO deermate_work_episodes VALUES"
            "('ep_bob','bob','work_bob','t_bob','deermate',"
            "'Bob 路由记录','越权测试','completed','passed','[]','',1,9999,0)"
        )

    fake_self = types.SimpleNamespace(_has_table=PersonalMemory._has_table)
    with sqlite3.connect(db_path) as db:
        db.row_factory = sqlite3.Row
        episodes = PersonalMemory._relevant_episodes(
            fake_self, db, "alice", "继续检查 deermate 路由", ["deermate"]
        )
        assert 1 <= len(episodes) <= 3
        ids = [ep["id"] for ep in episodes]
        assert "ep_a_1" in ids
        assert "ep_arch" not in ids
        assert "ep_bob" not in ids
        assert episodes[0]["id"] == "ep_a_1"
