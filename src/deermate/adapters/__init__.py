"""Normalized DeerMate execution adapter contracts and registry."""

from .base import (
    ADAPTER_ID_PATTERN,
    CONTRACT_VERSION,
    KNOWN_CAPABILITIES,
    KNOWN_HEALTH_STATES,
    KNOWN_INTERRUPT_MODES,
    KNOWN_KINDS,
    KNOWN_SESSION_MODELS,
    KNOWN_WRITE_SCOPES,
    WRITE_CAPABILITIES,
    AdapterEvidence,
    AdapterFactory,
    AdapterHealth,
    AdapterManifest,
    AdapterRuntime,
    AgentAdapter,
    RecordFn,
)
from .claude_code import CLAUDE_CODE_MANIFEST, ClaudeCodeAdapter
from .codex import CODEX_MANIFEST, CodexAdapter
from .registry import (
    AdapterRegistration,
    AdapterRegistry,
    default_registry,
    parse_version,
    probe_binary,
)
from .research import RESEARCH_MANIFEST, ResearchAdapter

__all__ = [
    "ADAPTER_ID_PATTERN",
    "CLAUDE_CODE_MANIFEST",
    "CONTRACT_VERSION",
    "CODEX_MANIFEST",
    "KNOWN_CAPABILITIES",
    "KNOWN_HEALTH_STATES",
    "KNOWN_INTERRUPT_MODES",
    "KNOWN_KINDS",
    "KNOWN_SESSION_MODELS",
    "KNOWN_WRITE_SCOPES",
    "RESEARCH_MANIFEST",
    "WRITE_CAPABILITIES",
    "AdapterEvidence",
    "AdapterFactory",
    "AdapterHealth",
    "AdapterManifest",
    "AdapterRegistration",
    "AdapterRegistry",
    "AdapterRuntime",
    "AgentAdapter",
    "ClaudeCodeAdapter",
    "CodexAdapter",
    "RecordFn",
    "ResearchAdapter",
    "default_registry",
    "parse_version",
    "probe_binary",
]
