"""Agent Adapter Contract v1: bounded manifest schema and runtime adapter protocol."""

from __future__ import annotations

import re
from collections.abc import Awaitable, Callable
from typing import TYPE_CHECKING, Literal, Protocol, runtime_checkable

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

if TYPE_CHECKING:
    from ..config import Settings
    from ..models import Task

CONTRACT_VERSION = 1
KNOWN_KINDS = frozenset({"coding", "research", "browser", "desktop"})
KNOWN_CAPABILITIES = frozenset(
    {
        "code.read",
        "code.write.worktree",
        "shell.worktree",
        "session.resume",
        "repo.read",
        "web.read",
    }
)
WRITE_CAPABILITIES = frozenset({"code.write.worktree", "shell.worktree"})
KNOWN_WRITE_SCOPES = frozenset({"none", "worktree"})
KNOWN_SESSION_MODELS = frozenset({"native_root", "stateless"})
KNOWN_INTERRUPT_MODES = frozenset({"confirmed", "best_effort", "none"})
KNOWN_HEALTH_STATES = frozenset(
    {"ready", "missing_binary", "version_low", "needs_login", "error"}
)

ADAPTER_ID_PATTERN = r"^[a-z0-9][a-z0-9_-]{0,63}$"
VERSION_PATTERN = re.compile(r"^[0-9]+(?:\.[0-9]+){1,2}$")

RecordFn = Callable[[str, dict], Awaitable[None]]


class AdapterEvidence(BaseModel):
    model_config = ConfigDict(extra="forbid")
    diff: bool = False
    transcript: Literal["bounded", "none"] = "bounded"
    validation_hook: bool = False


class AdapterRuntime(BaseModel):
    model_config = ConfigDict(extra="forbid")
    binary: str | None = Field(default=None, max_length=128)
    min_version: str | None = Field(default=None, max_length=64)

    @field_validator("binary")
    @classmethod
    def check_binary(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not value or any(ch.isspace() or ch == "\0" for ch in value):
            raise ValueError("runtime.binary must be non-empty without whitespace or NUL bytes")
        return value

    @field_validator("min_version")
    @classmethod
    def check_min_version(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not VERSION_PATTERN.fullmatch(value):
            raise ValueError("runtime.min_version must match X.Y or X.Y.Z")
        return value


class AdapterManifest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=ADAPTER_ID_PATTERN)
    display_name: str = Field(min_length=1, max_length=80)
    contract_version: int
    kind: Literal["coding", "research", "browser", "desktop"]
    capabilities: list[str]
    write_scope: Literal["none", "worktree"]
    session_model: Literal["native_root", "stateless"]
    interrupt: Literal["confirmed", "best_effort", "none"]
    outbound_actions: list[str] = Field(default_factory=list)
    evidence: AdapterEvidence
    runtime: AdapterRuntime

    @field_validator("display_name")
    @classmethod
    def check_display_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned or len(cleaned) > 80 or "\0" in cleaned:
            raise ValueError("display_name must be non-empty and within 80 characters")
        return cleaned

    @field_validator("contract_version", mode="before")
    @classmethod
    def check_contract_version(cls, value: object) -> int:
        if type(value) is not int or value != CONTRACT_VERSION:
            raise ValueError(f"unsupported contract_version: {value!r}")
        return value

    @field_validator("capabilities")
    @classmethod
    def check_capabilities(cls, value: list[str]) -> list[str]:
        if not value:
            raise ValueError("capabilities must not be empty")
        if len(set(value)) != len(value):
            raise ValueError("capabilities must not contain duplicates")
        for cap in value:
            if cap not in KNOWN_CAPABILITIES:
                raise ValueError(f"unknown capability: {cap}")
        return value

    @field_validator("outbound_actions")
    @classmethod
    def check_outbound_actions(cls, value: list[str]) -> list[str]:
        if value:
            raise ValueError("outbound_actions must be empty in Contract v1")
        return value

    @model_validator(mode="after")
    def check_write_scope_consistency(self) -> AdapterManifest:
        if self.write_scope == "none" and any(
            cap in WRITE_CAPABILITIES for cap in self.capabilities
        ):
            raise ValueError("write_scope=none cannot declare write or shell capabilities")
        return self


class AdapterHealth(BaseModel):
    model_config = ConfigDict(extra="forbid")
    adapter_id: str
    status: Literal["ready", "missing_binary", "version_low", "needs_login", "error"]
    detected_version: str | None = None
    reason: str = ""
    manifest: AdapterManifest


@runtime_checkable
class AgentAdapter(Protocol):
    session_id: str | None
    turn_id: str | None
    summary: str
    policy_denied: bool

    async def start(self) -> None: ...

    async def run(self) -> str: ...

    async def answer(self, answers: dict[str, list[str]]) -> None: ...

    async def interrupt(self) -> None: ...

    async def validate(self, command: list[str]) -> dict: ...

    async def close(self) -> None: ...


AdapterFactory = Callable[["Settings", "Task", RecordFn], AgentAdapter]
