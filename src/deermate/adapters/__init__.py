"""Agent Adapter Contract v1 registry and built-in adapters."""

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
from .codex import CODEX_MANIFEST, CodexAdapter
from .registry import (
    AdapterRegistration,
    AdapterRegistry,
    default_registry,
    parse_version,
    probe_binary,
)

__all__ = [
    "ADAPTER_ID_PATTERN",
    "CONTRACT_VERSION",
    "CODEX_MANIFEST",
    "KNOWN_CAPABILITIES",
    "KNOWN_HEALTH_STATES",
    "KNOWN_INTERRUPT_MODES",
    "KNOWN_KINDS",
    "KNOWN_SESSION_MODELS",
    "KNOWN_WRITE_SCOPES",
    "WRITE_CAPABILITIES",
    "AdapterEvidence",
    "AdapterFactory",
    "AdapterHealth",
    "AdapterManifest",
    "AdapterRegistration",
    "AdapterRegistry",
    "AdapterRuntime",
    "AgentAdapter",
    "CodexAdapter",
    "RecordFn",
    "default_registry",
    "parse_version",
    "probe_binary",
]
