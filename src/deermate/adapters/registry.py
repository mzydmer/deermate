"""Adapter registration, discovery, and bounded binary health probing."""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from .base import AdapterFactory, AdapterHealth, AdapterManifest, AgentAdapter, RecordFn
from .codex import CODEX_MANIFEST, CodexAdapter

if TYPE_CHECKING:
    from ..config import Settings
    from ..models import Task

VERSION_SEARCH = re.compile(r"(\d+)\.(\d+)(?:\.(\d+))?")
PROBE_TIMEOUT_SECONDS = 15


def parse_version(text: str) -> tuple[int, ...] | None:
    if not text:
        return None
    match = VERSION_SEARCH.search(text)
    if not match:
        return None
    parts = [int(match.group(1)), int(match.group(2))]
    if match.group(3) is not None:
        parts.append(int(match.group(3)))
    return tuple(parts)


def _pad_version(ver: tuple[int, ...], length: int) -> tuple[int, ...]:
    return ver + (0,) * (length - len(ver))


def _default_runner(command: list[str]) -> tuple[int, str]:
    try:
        completed = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=PROBE_TIMEOUT_SECONDS,
            shell=False,
        )
        output = (completed.stdout or "").strip() or (completed.stderr or "").strip()
        return completed.returncode, output
    except subprocess.TimeoutExpired:
        return 124, "version probe timed out"
    except OSError as error:
        return 127, str(error)


def probe_binary(
    binary: str | None,
    min_version: str | None = None,
    *,
    which: Callable[[str], str | None] = shutil.which,
    runner: Callable[[list[str]], tuple[int, str]] | None = None,
) -> tuple[str, str | None, str]:
    if not binary:
        return ("ready", None, "")

    resolved: str | None
    if (
        os.path.sep in binary
        or (os.path.altsep and os.path.altsep in binary)
        or Path(binary).is_absolute()
    ):
        candidate = Path(binary)
        resolved = str(candidate) if candidate.is_file() and os.access(candidate, os.X_OK) else None
    else:
        resolved = which(binary)

    if not resolved:
        return ("missing_binary", None, f"binary not found: {binary}")

    exec_fn = runner or _default_runner
    code, output = exec_fn([resolved, "--version"])
    detected_tuple = parse_version(output) if code == 0 else None
    detected_str = ".".join(str(n) for n in detected_tuple) if detected_tuple else None

    if min_version:
        required_tuple = parse_version(min_version)
        if code != 0:
            reason = output[:200] if output else f"exit code {code}"
            return ("error", None, f"version probe failed: {reason}")
        if detected_tuple is None or required_tuple is None:
            return ("error", None, "could not parse detected version")
        width = max(len(detected_tuple), len(required_tuple))
        if _pad_version(detected_tuple, width) < _pad_version(required_tuple, width):
            return (
                "version_low",
                detected_str,
                f"detected version {detected_str} is below minimum {min_version}",
            )
    return ("ready", detected_str, "")


@dataclass(frozen=True)
class AdapterRegistration:
    manifest: AdapterManifest
    factory: AdapterFactory
    binary_resolver: Callable[[Settings | None], str | None] | None = None
    health_checker: Callable[[Settings | None], tuple[str, str | None, str] | None] | None = None


class AdapterRegistry:
    def __init__(self) -> None:
        self._items: dict[str, AdapterRegistration] = {}

    def register(
        self,
        manifest: AdapterManifest | dict,
        factory: AdapterFactory,
        *,
        binary_resolver: Callable[[Settings | None], str | None] | None = None,
        health_checker: (
            Callable[[Settings | None], tuple[str, str | None, str] | None] | None
        ) = None,
    ) -> AdapterRegistration:
        validated = (
            manifest
            if isinstance(manifest, AdapterManifest)
            else AdapterManifest.model_validate(manifest)
        )
        if validated.id in self._items:
            raise ValueError(f"adapter already registered: {validated.id}")
        reg = AdapterRegistration(
            manifest=validated,
            factory=factory,
            binary_resolver=binary_resolver,
            health_checker=health_checker,
        )
        self._items[validated.id] = reg
        return reg

    def get(self, adapter_id: str) -> AdapterRegistration | None:
        return self._items.get(adapter_id)

    def ids(self) -> list[str]:
        return sorted(self._items)

    def manifests(self) -> list[AdapterManifest]:
        return [self._items[k].manifest for k in self.ids()]

    def create(
        self,
        adapter_id: str,
        settings: Settings,
        task: Task,
        record: RecordFn,
    ) -> AgentAdapter:
        reg = self._items.get(adapter_id)
        if reg is None:
            raise KeyError(adapter_id)
        return reg.factory(settings, task, record)

    def probe_one(
        self,
        adapter_id: str,
        settings: Settings | None = None,
        *,
        which: Callable[[str], str | None] = shutil.which,
        runner: Callable[[list[str]], tuple[int, str]] | None = None,
    ) -> AdapterHealth:
        reg = self._items.get(adapter_id)
        if reg is None:
            raise KeyError(adapter_id)
        if reg.health_checker is not None:
            override = reg.health_checker(settings)
            if override is not None:
                status, detected, reason = override
                return AdapterHealth(
                    adapter_id=reg.manifest.id,
                    status=status,
                    detected_version=detected,
                    reason=reason,
                    manifest=reg.manifest,
                )
        binary = (
            reg.binary_resolver(settings)
            if reg.binary_resolver is not None
            else reg.manifest.runtime.binary
        )
        status, detected, reason = probe_binary(
            binary,
            reg.manifest.runtime.min_version,
            which=which,
            runner=runner,
        )
        return AdapterHealth(
            adapter_id=reg.manifest.id,
            status=status,
            detected_version=detected,
            reason=reason,
            manifest=reg.manifest,
        )

    def probe_all(
        self,
        settings: Settings | None = None,
        *,
        which: Callable[[str], str | None] = shutil.which,
        runner: Callable[[list[str]], tuple[int, str]] | None = None,
    ) -> list[AdapterHealth]:
        return [
            self.probe_one(adapter_id, settings, which=which, runner=runner)
            for adapter_id in self.ids()
        ]


def _check_claude_health(settings: Settings | None) -> tuple[str, str | None, str] | None:
    if settings is None:
        return None
    from ..config import find_forbidden_claude_flag

    forbidden = find_forbidden_claude_flag(settings.claude_command)
    if forbidden is not None:
        return (
            "error",
            None,
            f"forbidden permission-bypass flag in claude_command: {forbidden}",
        )
    return None


def _make_acp_health_checker(
    profile,
) -> Callable[[Settings | None], tuple[str, str | None, str] | None]:
    def _check(settings: Settings | None) -> tuple[str, str | None, str] | None:
        if settings is None:
            return None
        from ..config import find_forbidden_acp_flag

        cmd = getattr(settings, profile.settings_command_field, None)
        if not cmd:
            return None
        forbidden = find_forbidden_acp_flag(cmd)
        if forbidden is not None:
            return (
                "error",
                None,
                (
                    "forbidden permission-bypass flag in "
                    f"{profile.settings_command_field}: {forbidden}"
                ),
            )
        return None

    return _check


def default_registry() -> AdapterRegistry:
    from .acp import GEMINI_PROFILE, QODER_PROFILE, ACPAdapter
    from .claude_code import CLAUDE_CODE_MANIFEST, ClaudeCodeAdapter
    from .research import RESEARCH_MANIFEST, ResearchAdapter

    registry = AdapterRegistry()
    registry.register(
        CODEX_MANIFEST,
        CodexAdapter,
        binary_resolver=lambda s: (
            s.codex_command[0] if s is not None else CODEX_MANIFEST.runtime.binary
        ),
    )
    registry.register(
        CLAUDE_CODE_MANIFEST,
        ClaudeCodeAdapter,
        binary_resolver=lambda s: (
            s.claude_command[0] if s is not None else CLAUDE_CODE_MANIFEST.runtime.binary
        ),
        health_checker=_check_claude_health,
    )
    for profile in (GEMINI_PROFILE, QODER_PROFILE):
        registry.register(
            profile.manifest,
            lambda s, t, r, _p=profile: ACPAdapter(s, t, r, profile=_p),
            binary_resolver=lambda s, _p=profile: (
                getattr(s, _p.settings_command_field)[0]
                if s is not None
                else _p.manifest.runtime.binary
            ),
            health_checker=_make_acp_health_checker(profile),
        )
    registry.register(
        RESEARCH_MANIFEST,
        ResearchAdapter,
        binary_resolver=lambda _: None,
    )
    return registry
