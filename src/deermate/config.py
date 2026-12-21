import tomllib
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Project(BaseModel):
    model_config = ConfigDict(extra="forbid")
    root: Path
    allow_write: bool = False
    test_command: list[str] | None = None

    @field_validator("root")
    @classmethod
    def root_exists(cls, value: Path) -> Path:
        value = value.expanduser().resolve()
        if not value.is_dir():
            raise ValueError("project root must be an existing directory")
        return value

    @field_validator("test_command")
    @classmethod
    def valid_command(cls, value: list[str] | None) -> list[str] | None:
        if value is not None and (not value or not value[0] or any("\0" in x for x in value)):
            raise ValueError("test_command must be a non-empty argv array without NUL bytes")
        return value


FORBIDDEN_CLAUDE_FLAGS = (
    "--dangerously-skip-permissions",
    "--allow-dangerously-skip-permissions",
    "--yolo",
)

FORBIDDEN_ACP_FLAGS = (
    "--dangerously-skip-permissions",
    "--allow-dangerously-skip-permissions",
    "--yolo",
    "-y",
    "--bypass-permissions",
    "--auto-approve",
    "--skip-permissions",
    "--trust-all",
)

_FORBIDDEN_ACP_FLAG_VALUES: tuple[tuple[str, frozenset[str]], ...] = (
    ("--permission-mode", frozenset({"bypasspermissions"})),
    ("--approval-mode", frozenset({"yolo", "bypass", "auto"})),
    ("--mode", frozenset({"yolo", "bypass"})),
)


def find_forbidden_claude_flag(argv: list[str] | tuple[str, ...]) -> str | None:
    for idx, raw in enumerate(argv):
        token = str(raw).strip()
        lowered = token.lower()
        for flag in FORBIDDEN_CLAUDE_FLAGS:
            if lowered == flag or lowered.startswith(f"{flag}="):
                return flag
        if lowered in {"bypasspermissions", "--permission-mode=bypasspermissions"}:
            return "bypassPermissions"
        if lowered == "--permission-mode" and idx + 1 < len(argv):
            if str(argv[idx + 1]).strip().lower() == "bypasspermissions":
                return "bypassPermissions"
    return None


def find_forbidden_acp_flag(argv: list[str] | tuple[str, ...]) -> str | None:
    for idx, raw in enumerate(argv):
        token = str(raw).strip()
        lowered = token.lower()
        for flag in FORBIDDEN_ACP_FLAGS:
            if lowered == flag or (flag != "-y" and lowered.startswith(f"{flag}=")):
                return flag
        if lowered == "bypasspermissions":
            return "bypassPermissions"
        for flag, blocked_values in _FORBIDDEN_ACP_FLAG_VALUES:
            prefix = f"{flag}="
            if lowered.startswith(prefix):
                val = lowered[len(prefix) :].strip()
                if val in blocked_values:
                    return f"{flag}={val}"
            elif lowered == flag and idx + 1 < len(argv):
                next_val = str(argv[idx + 1]).strip().lower()
                if next_val in blocked_values:
                    return f"{flag} {next_val}"
    return None


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    state_dir: Path = Path(".deermate")
    codex_command: list[str] = Field(default_factory=lambda: ["codex", "app-server"])
    claude_command: list[str] = Field(default_factory=lambda: ["claude"])
    gemini_command: list[str] = Field(default_factory=lambda: ["gemini", "--acp"])
    qoder_command: list[str] = Field(default_factory=lambda: ["qoder", "--acp"])
    model: str | None = None
    task_timeout_seconds: int = Field(default=1800, ge=5, le=7200)
    test_timeout_seconds: int = Field(default=120, ge=1, le=1800)
    max_concurrent_tasks: int = Field(default=1, ge=1, le=8)
    projects: dict[str, Project]

    @field_validator("state_dir")
    @classmethod
    def absolute_state_dir(cls, value: Path) -> Path:
        return value.expanduser().resolve()

    @field_validator("codex_command")
    @classmethod
    def valid_codex(cls, value: list[str]) -> list[str]:
        if not value or any(not x or "\0" in x for x in value):
            raise ValueError("codex_command must be a non-empty argv array")
        return value

    @field_validator("claude_command")
    @classmethod
    def valid_claude(cls, value: list[str]) -> list[str]:
        if not value or any(not x or "\0" in x for x in value):
            raise ValueError("claude_command must be a non-empty argv array")
        forbidden = find_forbidden_claude_flag(value)
        if forbidden is not None:
            raise ValueError(f"claude_command must not contain bypass flag: {forbidden}")
        return value

    @field_validator("gemini_command")
    @classmethod
    def valid_gemini(cls, value: list[str]) -> list[str]:
        if not value or any(not x or "\0" in x for x in value):
            raise ValueError("gemini_command must be a non-empty argv array")
        forbidden = find_forbidden_acp_flag(value)
        if forbidden is not None:
            raise ValueError(f"gemini_command must not contain bypass flag: {forbidden}")
        return value

    @field_validator("qoder_command")
    @classmethod
    def valid_qoder(cls, value: list[str]) -> list[str]:
        if not value or any(not x or "\0" in x for x in value):
            raise ValueError("qoder_command must be a non-empty argv array")
        forbidden = find_forbidden_acp_flag(value)
        if forbidden is not None:
            raise ValueError(f"qoder_command must not contain bypass flag: {forbidden}")
        return value

    @field_validator("projects")
    @classmethod
    def have_projects(cls, value: dict[str, Project]) -> dict[str, Project]:
        if not value:
            raise ValueError("at least one administrator-configured project is required")
        return value

    def policy(self, project_id: str) -> dict:
        out = {
            "project": self.projects[project_id].model_dump(mode="json"),
            "codex_command": self.codex_command,
            "model": self.model,
            "task_timeout_seconds": self.task_timeout_seconds,
            "test_timeout_seconds": self.test_timeout_seconds,
        }
        if self.claude_command != ["claude"]:
            out["claude_command"] = self.claude_command
        if self.gemini_command != ["gemini", "--acp"]:
            out["gemini_command"] = self.gemini_command
        if self.qoder_command != ["qoder", "--acp"]:
            out["qoder_command"] = self.qoder_command
        return out


def load_settings(path: Path) -> Settings:
    with path.open("rb") as source:
        return Settings.model_validate(tomllib.load(source))
