"""Read-only Research adapter (`write_scope="none"`, zero subprocesses or shell execution)."""

from __future__ import annotations

import asyncio
import errno
import html
import ipaddress
import os
import re
import secrets
import socket
import stat
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlsplit

import httpx

from .. import telemetry
from ..config import Settings
from ..models import Task
from .base import AdapterEvidence, AdapterManifest, AdapterRuntime

RESEARCH_MANIFEST = AdapterManifest(
    id="research",
    display_name="只读调研",
    contract_version=1,
    kind="research",
    capabilities=["repo.read", "web.read"],
    write_scope="none",
    session_model="stateless",
    interrupt="best_effort",
    outbound_actions=[],
    evidence=AdapterEvidence(diff=False, transcript="bounded", validation_hook=False),
    runtime=AdapterRuntime(binary=None, min_version=None),
)

MAX_FILE_BYTES = 16_384
MAX_TOTAL_REPO_BYTES = 48_000
MAX_REPO_FILES = 8
MAX_WEB_CHARS = 24_000
MAX_REDIRECTS = 3
SUMMARY_LIMIT = 64_000
O_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
O_DIRECTORY = getattr(os, "O_DIRECTORY", 0)

_BLOCKED_EXACT_HOSTS = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "ip6-localhost",
        "ip6-loopback",
        "metadata",
        "metadata.google.internal",
        "169.254.169.254",
    }
)
_BLOCKED_HOST_SUFFIXES = (
    ".localhost",
    ".local",
    ".internal",
    ".localdomain",
    ".home.arpa",
)
_URL_CANDIDATE_RE = re.compile(r"(?i)\b(?:https?|file|ftp|gopher)://[^\s<>\"'`\])]+")
_EXPLICIT_READ_RE = re.compile(r"(?:^|\s)read:([^\s\"'`]+)")
_BACKTICK_PATH_RE = re.compile(r"`([^`\s]+)`")
_HTML_TAG_RE = re.compile(r"<[^>]+>")


def is_secret_path(rel_path: str) -> bool:
    """Return True if any segment looks like repository metadata, runtime state, or secrets."""
    parts = [part for part in rel_path.replace("\\", "/").split("/") if part]
    for raw in parts:
        lower = raw.lower()
        if lower in {".git", ".deermate", ".npmrc", ".netrc", "token", "secrets", "credentials"}:
            return True
        if lower == ".env" or lower.startswith(".env."):
            return True
        if lower.startswith(("id_rsa", "id_ed25519", "id_ecdsa", "credentials", "secret")):
            return True
        if lower.endswith((".pem", ".key", ".p12", ".pfx", ".keystore")):
            return True
    return False


def _open_safe_regular_file(project_root: Path, rel_path: str) -> str:
    cleaned = rel_path.strip().replace("\\", "/")
    if not cleaned or "\0" in cleaned:
        raise PermissionError("invalid repository path")
    if cleaned.startswith("/") or (len(cleaned) >= 2 and cleaned[1] == ":"):
        raise PermissionError(f"absolute paths are refused: {rel_path}")
    parts = [part for part in cleaned.split("/") if part not in {"", "."}]
    if not parts or any(part == ".." for part in parts):
        raise PermissionError(f"path traversal is refused: {rel_path}")
    if is_secret_path("/".join(parts)):
        raise PermissionError(f"sensitive or git metadata path is refused: {rel_path}")

    root_fd = os.open(project_root, os.O_RDONLY | O_DIRECTORY | O_NOFOLLOW)
    cur_fd = root_fd
    try:
        for segment in parts[:-1]:
            next_fd = os.open(segment, os.O_RDONLY | O_DIRECTORY | O_NOFOLLOW, dir_fd=cur_fd)
            os.close(cur_fd)
            cur_fd = next_fd
        file_fd = os.open(parts[-1], os.O_RDONLY | O_NOFOLLOW, dir_fd=cur_fd)
    except OSError as exc:
        os.close(cur_fd)
        if exc.errno in {
            errno.ELOOP,
            errno.ENOTDIR,
            errno.EACCES,
            getattr(errno, "EMLINK", -1),
        }:
            raise PermissionError(f"refused non-regular or symlinked path: {rel_path}") from exc
        raise
    else:
        os.close(cur_fd)

    try:
        st = os.fstat(file_fd)
        if not stat.S_ISREG(st.st_mode):
            raise PermissionError(f"refused non-regular repository object: {rel_path}")
        chunks: list[bytes] = []
        remaining = MAX_FILE_BYTES
        while remaining > 0:
            chunk = os.read(file_fd, min(4096, remaining))
            if not chunk:
                break
            chunks.append(chunk)
            remaining -= len(chunk)
        return b"".join(chunks).decode("utf-8", errors="replace").replace("\0", "")
    finally:
        os.close(file_fd)


def read_repo_file(project_root: Path, rel_path: str) -> str:
    """Safely read up to MAX_FILE_BYTES from a regular non-secret file inside project_root."""
    root = project_root.resolve(strict=True)
    return _open_safe_regular_file(root, rel_path)


def list_repo_entries(project_root: Path, *, limit: int = 40) -> list[str]:
    """List safe top-level regular files and directories inside project_root without shell tools."""
    root = project_root.resolve(strict=True)
    entries: list[str] = []
    with os.scandir(root) as it:
        for entry in sorted(it, key=lambda item: item.name):
            if entry.name.startswith(".") and entry.name in {".git", ".deermate", ".env"}:
                continue
            if is_secret_path(entry.name) or entry.is_symlink():
                continue
            suffix = "/" if entry.is_dir(follow_symlinks=False) else ""
            entries.append(f"{entry.name}{suffix}")
            if len(entries) >= limit:
                break
    return entries


def _is_public_ip(raw_ip: str) -> bool:
    ip = ipaddress.ip_address(raw_ip.split("%", 1)[0])
    if getattr(ip, "ipv4_mapped", None) is not None:
        mapped = ip.ipv4_mapped
        if mapped is not None:
            return _is_public_ip(str(mapped))
    return bool(
        ip.is_global
        and not ip.is_private
        and not ip.is_loopback
        and not ip.is_link_local
        and not ip.is_multicast
        and not ip.is_reserved
        and not ip.is_unspecified
    )


async def validate_public_url(
    url: str,
    *,
    dns_resolver: Callable[..., Any] | None = None,
) -> str:
    """Validate that url is strictly a public HTTP(S) target and resolves only to public IPs."""
    candidate = url.strip()
    if not candidate or len(candidate) > 4096:
        raise PermissionError("invalid or oversized URL")
    parsed = urlsplit(candidate)
    scheme = parsed.scheme.lower()
    if scheme not in {"http", "https"}:
        raise PermissionError(f"unsupported URL scheme: {scheme or 'none'}")
    if parsed.username or parsed.password:
        raise PermissionError("URL credentials are forbidden")
    hostname = (parsed.hostname or "").rstrip(".").lower()
    if not hostname:
        raise PermissionError("URL host is required")
    if hostname in _BLOCKED_EXACT_HOSTS or any(
        hostname.endswith(sfx) for sfx in _BLOCKED_HOST_SUFFIXES
    ):
        raise PermissionError(f"blocked internal hostname: {hostname}")

    is_ip_literal = True
    try:
        ipaddress.ip_address(hostname)
    except ValueError:
        is_ip_literal = False

    if is_ip_literal:
        if not _is_public_ip(hostname):
            raise PermissionError(f"blocked non-public IP literal: {hostname}")
    else:
        if "." not in hostname:
            raise PermissionError(f"blocked non-public host: {hostname}")
        port = parsed.port or (443 if scheme == "https" else 80)
        resolver = dns_resolver or socket.getaddrinfo
        try:
            infos = await asyncio.to_thread(resolver, hostname, port, 0, socket.SOCK_STREAM)
        except OSError as exc:
            raise PermissionError(f"DNS lookup failed for {hostname}") from exc
        if not infos:
            raise PermissionError(f"DNS lookup returned no addresses for {hostname}")
        for info in infos:
            sockaddr = info[4]
            if not sockaddr:
                continue
            addr = str(sockaddr[0])
            try:
                if not _is_public_ip(addr):
                    raise PermissionError(f"blocked non-public resolved address for {hostname}")
            except ValueError as exc:
                raise PermissionError(f"invalid resolved address for {hostname}") from exc

    return candidate


def _extract_text_from_response(response: httpx.Response) -> str:
    raw_text = response.text[: MAX_WEB_CHARS * 2].replace("\0", "")
    ctype = str(response.headers.get("content-type") or "").lower()
    if "html" in ctype or "<html" in raw_text[:256].lower():
        raw_text = html.unescape(_HTML_TAG_RE.sub(" ", raw_text))
    cleaned = re.sub(r"[ \t\r\f\v]+", " ", raw_text)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned[:MAX_WEB_CHARS]


async def web_fetch_public_url(
    url: str,
    *,
    client: httpx.AsyncClient | None = None,
    dns_resolver: Callable[..., Any] | None = None,
) -> str:
    """Fetch a public HTTP(S) page cleanly and wrap content in <untrusted_reference>."""
    current = await validate_public_url(url, dns_resolver=dns_resolver)
    owns_client = client is None
    active = client or httpx.AsyncClient(follow_redirects=False, timeout=15.0)
    try:
        for _ in range(MAX_REDIRECTS + 1):
            resp = await active.get(
                current,
                follow_redirects=False,
                headers={"User-Agent": "DeerMate-Research/0.1"},
            )
            if resp.status_code in {301, 302, 303, 307, 308}:
                location = resp.headers.get("location")
                if not location:
                    raise PermissionError("redirect missing location header")
                next_url = urljoin(current, location)
                current = await validate_public_url(next_url, dns_resolver=dns_resolver)
                continue
            resp.raise_for_status()
            body = _extract_text_from_response(resp)
            safe_attr = html.escape(current, quote=True)
            return (
                f'<untrusted_reference source="web" url="{safe_attr}">\n'
                f"{body}\n"
                "</untrusted_reference>"
            )
        raise PermissionError("too many redirects")
    finally:
        if owns_client:
            await active.aclose()


def _extract_candidate_paths(prompt: str) -> list[str]:
    candidates: list[str] = []
    for match in _EXPLICIT_READ_RE.findall(prompt):
        candidates.append(match.rstrip(",.;:)"))
    for match in _BACKTICK_PATH_RE.findall(prompt):
        if "://" not in match and ("/" in match or "." in match):
            candidates.append(match)
    deduped: list[str] = []
    for item in candidates:
        if item and item not in deduped:
            deduped.append(item)
    return deduped[:MAX_REPO_FILES]


def _extract_candidate_urls(prompt: str) -> list[str]:
    deduped: list[str] = []
    for raw in _URL_CANDIDATE_RE.findall(prompt):
        cleaned = raw.rstrip(",.;:)")
        if cleaned and cleaned not in deduped:
            deduped.append(cleaned)
    return deduped[:4]


class ResearchAdapter:
    """Stateless read-only Research adapter with strict zero-shell and zero-worktree isolation."""

    manifest = RESEARCH_MANIFEST

    def __init__(
        self,
        settings: Settings,
        task: Task,
        record,
        *,
        http_client: httpx.AsyncClient | None = None,
        dns_resolver: Callable[..., Any] | None = None,
    ):
        self.settings = settings
        self.task = task
        self.record = record
        self.http_client = http_client
        self.dns_resolver = dns_resolver
        self.session_id: str | None = f"research-{task.task_id}"
        self.turn_id: str | None = None
        self.summary: str = ""
        self.policy_denied: bool = False
        self._interrupted: bool = False

    @property
    def project_root(self) -> Path:
        return self.settings.projects[self.task.project_id].root

    @telemetry.observed("research.session.open")
    async def start(self) -> None:
        if not self.project_root.is_dir():
            raise FileNotFoundError(f"project root does not exist: {self.project_root}")
        self.turn_id = f"research-turn-{secrets.token_hex(8)}"
        await self.record("turn.ready", {"turn_id": self.turn_id})
        telemetry.current_attributes(
            {
                "deermate.native_session_id": self.session_id,
                "deermate.native_turn_id": self.turn_id,
            }
        )

    @telemetry.observed("research.turn")
    async def run(self) -> str:
        sections: list[str] = []
        total_repo_bytes = 0
        inspected_files: list[str] = []

        for rel_path in _extract_candidate_paths(self.task.prompt):
            if self._interrupted:
                return "interrupted"
            try:
                content = await asyncio.to_thread(read_repo_file, self.project_root, rel_path)
            except PermissionError as exc:
                self.policy_denied = True
                await self.record(
                    "policy.denied",
                    {"kind": "repo.read", "path": rel_path[:256], "reason": str(exc)[:512]},
                )
                sections.append(f"[policy_denied repo path] {rel_path}: {exc}")
            except OSError as exc:
                sections.append(f"[repo path unavailable] {rel_path}: {exc}")
            else:
                if total_repo_bytes < MAX_TOTAL_REPO_BYTES:
                    allowance = MAX_TOTAL_REPO_BYTES - total_repo_bytes
                    clipped = content[:allowance]
                    total_repo_bytes += len(clipped)
                    inspected_files.append(rel_path)
                    safe_path = html.escape(rel_path, quote=True)
                    sections.append(
                        f'<repo_excerpt path="{safe_path}">\n{clipped}\n</repo_excerpt>'
                    )

        for url in _extract_candidate_urls(self.task.prompt):
            if self._interrupted:
                return "interrupted"
            try:
                excerpt = await web_fetch_public_url(
                    url,
                    client=self.http_client,
                    dns_resolver=self.dns_resolver,
                )
            except (PermissionError, ValueError) as exc:
                self.policy_denied = True
                await self.record(
                    "policy.denied",
                    {"kind": "web.read", "url": url[:512], "reason": str(exc)[:512]},
                )
                sections.append(f"[policy_denied web url] {url}: {exc}")
            except httpx.HTTPError as exc:
                sections.append(f"[web fetch error] {url}: {type(exc).__name__}")
            else:
                sections.append(excerpt)

        if not inspected_files and not self._interrupted:
            entries = await asyncio.to_thread(list_repo_entries, self.project_root)
            listing = ", ".join(entries) if entries else "(empty)"
            sections.insert(0, f"Repository entries: {listing}")

        if self._interrupted:
            return "interrupted"

        self.summary = "\n\n".join(sections)[:SUMMARY_LIMIT]
        await self.record(
            "research.completed",
            {
                "files": inspected_files,
                "policy_denied": self.policy_denied,
                "summary_length": len(self.summary),
            },
        )
        telemetry.current_attributes({"deermate.status": "completed"})
        return "completed"

    async def answer(self, answers: dict[str, list[str]]) -> None:
        raise ValueError("research adapter has no live input request")

    async def interrupt(self) -> None:
        self._interrupted = True

    async def validate(self, command: list[str]) -> dict:
        raise PermissionError("read-only research adapter cannot run validation commands")

    async def close(self) -> None:
        return None


__all__ = [
    "RESEARCH_MANIFEST",
    "ResearchAdapter",
    "is_secret_path",
    "list_repo_entries",
    "read_repo_file",
    "validate_public_url",
    "web_fetch_public_url",
]
