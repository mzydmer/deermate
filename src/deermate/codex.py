"""Compatibility re-export for CodexAdapter during the v1 migration window."""

from .adapters.codex import CODEX_MANIFEST, CodexAdapter

__all__ = ["CODEX_MANIFEST", "CodexAdapter"]
