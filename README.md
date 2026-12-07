<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/deermark-dark.png" />
    <img src="docs/assets/readme/deermark-light.png" alt="DeerMate" width="120" />
  </picture>

  <h1>DeerMate</h1>

  <p><strong>Your Private AI. Your Agents. Your Machines.</strong></p>
  <p>An always-on, self-hosted personal AI assistant that keeps your context, delegates coding work to Codex on your own hardware, and brings back verifiable diffs and test receipts.</p>

  <p>
    <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-111111?style=flat-square" /></a>
    <a href="https://github.com/mzydmer/deermate/actions/workflows/ci.yml"><img alt="DeerMate checks" src="https://img.shields.io/github/actions/workflow/status/mzydmer/deermate/ci.yml?branch=main&style=flat-square&label=checks" /></a>
    <a href="https://github.com/mzydmer/deermate/releases/tag/v0.1.0-alpha.1"><img alt="Release: v0.1.0-alpha.1" src="https://img.shields.io/badge/release-v0.1.0--alpha.1-007cf0?style=flat-square" /></a>
    <img alt="Stage: Alpha" src="https://img.shields.io/badge/stage-Alpha-555555?style=flat-square" />
  </p>

  <p><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

  <p>
    <a href="#why-deermate">Why DeerMate</a> ·
    <a href="#inside-the-workspace">Workspace</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#get-started">Get started</a> ·
    <a href="#research">Research</a> ·
    <a href="docs/product/guide/overview.md">Docs</a> ·
    <a href="CONTRIBUTING.md">Contribute</a>
  </p>

  <br />

  <a href="https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/deermate-showcase.mp4">
    <img src="docs/assets/readme/deermate-showcase-preview.gif" alt="DeerMate 30-second product concept film preview" width="880" />
  </a>

  <p>
    <strong><a href="https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/deermate-showcase.mp4">▶ Watch 30s Product Film</a></strong> ·
    <a href="https://raw.githubusercontent.com/mzydmer/deermate/main/docs/assets/readme/deermate-showcase.mp4">Download MP4</a> ·
    <a href="https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/workspace-tour.mp4">Real UI Recording (22s)</a> ·
    <a href="docs/media.md">Media Details</a>
  </p>

  <p><em>Product concept film illustrating DeerMate's workflow, scoped permissions, local Codex delegation, controllable memory, and verifiable outcomes (not a live run). The unedited <a href="https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/workspace-tour.mp4">22-second local UI walkthrough</a> with sample data remains available separately.</em></p>
</div>

---

## Why DeerMate?

Most AI tools force a compromise: ordinary chats forget context and stall whenever real work takes more than a prompt, while cloud-only coding agents pull your repositories and credentials into someone else's runtime. **DeerMate separates conversation, authorization, and execution** — giving you one persistent personal assistant built around **DeerFlow**, a **Go control plane**, and a **Python Worker** running **Codex** on your own machines.

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>⚡ Always-On Assistant, Parallel Agents</h3>
      <p>Keep talking in your assistant workspace while long coding tasks execute independently in the background. New questions stay responsive without owning or blocking active builds.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🖥️ Cloud Reach, Local Power</h3>
      <p>Coordinate from anywhere over scoped HTTPS or SSH while source files and native credentials stay on your own device. If a link drops, DeerMate reconciles the original operation onto the same native session without replaying work.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🛡️ Authority Outside the Prompt</h3>
      <p>A prompt cannot widen machine access or invent paths. The Go control plane enforces identity, registered project scopes, budgets, and operation IDs before any agent work is admitted.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🧠 Controllable Memory &amp; Verifiable Proof</h3>
      <p>Preferences stay source-bound, inspectable, correctable, and forgettable behind strict deletion barriers. Completed work separates isolated diffs, independent validation output, and uncertain outcomes.</p>
    </td>
  </tr>
</table>

| Capability | Ordinary AI Chat | Cloud-Only Coding Agents | DeerMate |
| --- | --- | --- | --- |
| **Where repos &amp; keys live** | Paste snippets into cloud chat | Vendor-hosted cloud containers | Scoped workspaces on **your own machines** |
| **Long coding tasks** | Blocks chat or loses thread | Separate isolated job per run | **Parallel Router + Worker**; stay in one conversation |
| **Disconnects &amp; restarts** | Manual copy-paste retry | Risk of duplicate or lost runs | **Operation ID reconciliation** onto the same native root |
| **Personal memory** | Opaque auto-summaries | Usually stateless per task | **Source-bound**, editable, and forgettable (**DeerMem + FTS5**) |
| **Completion proof** | Text claim ("Done!") | Varies by sandbox runner | **Execution, independent validation, and unknowns kept separate** |

---

## Inside the workspace

Pick up recent topics with timestamps, manage what the assistant remembers about you, spin up isolated temporary chats, or send scoped coding work to your authorized Codex instance — all from one clean interface.

<p align="center">
  <img src="docs/assets/readme/workspace.png" alt="DeerMate assistant home with a followed topic, a single message input, and saved preferences. Actual local UI with a demo account." width="880" />
</p>

| In the workspace | What it gives you |
| --- | --- |
| **Pick up a topic** | Surface recent items with source timestamps, jump back into the original thread, or tell the assistant what comes next. |
| **Keep useful context** | Ordinary preferences carry across conversations. Inspect sources and scopes, correct facts, pause capture, or forget items in **About you**. |
| **Keep a chat separate** | A **Temporary chat** neither reads nor adds long-term memory while keeping its ordinary conversation history. |
| **Work with your Codex** | Connect a scoped project on your machine. Follow-up turns reuse the same native session and workspace, tracking results and validation per round. |
| **Inspect the result** | **My work** separates execution output, independent validation commands, and uncertain states — a model's summary alone never counts as verification. |

Memory capture is on by default for new accounts; existing choices are preserved. Coding execution requires a configured model, an available executor, and valid device authorization. See the [usage guide](docs/product/guide/quickstart.md) and [device setup](docs/agent-authorizations.md).

<details>
<summary>📱 View mobile memory interface &amp; 22s real UI walkthrough</summary>

<br />

<p align="center">
  <img src="docs/assets/readme/memory-mobile.png" alt="Memory management in the actual 390px interface, with demo data." width="390" />
</p>

- Watch the unedited [22-second local UI recording (MP4)](https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/workspace-tour.mp4) showing a real memory correction persisted through Go and DeerMem, followed by creating an empty temporary chat.

</details>

---

## Architecture

DeerMate connects **DeerFlow**'s conversational runtime with a **Go control plane** and an authorized **Python Worker** on your machine. Go owns admission, identity, project scope, budgets, and durable operation records before any native turn begins.

<p align="center">
  <img src="docs/assets/readme/architecture.png" alt="DeerMate architecture concept: Go control plane, DeerFlow Router, Python Worker on your machine, private DeerMem memory, work evidence, and planned adapters." width="880" />
</p>
<p align="center"><em>Architecture concept showing current core components alongside clearly separated planned adapters.</em></p>

| Layer | Responsibility |
| --- | --- |
| **Go Control Plane** | Owns authentication, policy, project scope, budgets, durable operation IDs, and work records. |
| **DeerFlow Router &amp; Runtime** | Coordinates conversation flow, typed routing proposals, and bounded context injection. |
| **Python Worker &amp; Local Codex** | Runs on your authorized device, enforces project roots, maintains the native Codex session, and returns diffs &amp; validation receipts. |
| **Private Memory (`DeerMem + FTS5`)** | Stores source-bound preferences and bounded retrieval behind policy checks and deletion barriers; clear preferences take a fast path, while general extraction stays within model budgets. |

<details>
<summary>Text topology (Mermaid)</summary>

```mermaid
flowchart LR
    U[You] --> G[Go control plane]
    G <--> R[DeerFlow Router]
    G -->|Runtime + authorized relay| W[Python Worker]
    W <--> C[Codex on your machine]
    G -->|Policy and provenance| M[Private memory]
    R <-->|Bounded context| M
```

</details>

> [!NOTE]
> **Transport &amp; isolation boundaries:** Communication uses HTTPS or SSH; the participating cloud application and execution endpoints can read task content — DeerMate makes **no claim of end-to-end encryption**. Git worktrees isolate code edits, not operating-system access. Refreshing the home page never calls a model or starts a coding task. See [Architecture](docs/architecture.md) · [Security](docs/security.md) · [OpenTelemetry Observability](docs/observability.md).

---

## Get started

Public self-hosted Alpha: **[v0.1.0-alpha.1](https://github.com/mzydmer/deermate/releases/tag/v0.1.0-alpha.1)** (Worker `0.1.0a1`) is published as a prerelease with verified wheel/sdist assets and checksums. See [platforms, checksums, source build, compatibility and rollback](releases/alpha-notes.md). Hosted rollout is tracked separately.

### 1. Prerequisites

For the full local workspace, use **macOS, Docker Desktop, Python 3.12+, Git, Helm 3.18+ (3.x), and Codex CLI on `PATH`**. The first `init` checks for Codex and `up` starts a host Worker with a generated-key SSH development connection. See the [platform notes](docs/local-docker.md#主机预检).

If Codex is missing, follow the [official OpenAI installation instructions](https://learn.chatgpt.com/docs/codex/cli#install-codex) (macOS: `curl -fsSL https://chatgpt.com/codex/install.sh | sh`), then continue in a terminal where `command -v codex` succeeds.

### 2. Clone & install

```bash
git clone --branch v0.1.0-alpha.1 --depth 1 https://github.com/mzydmer/deermate.git
cd deermate
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[dev]' 'cryptography==48.0.1'
```

*Note: The `cryptography==48.0.1` constraint uses a published binary wheel for the supported Intel Mac; newer source-only versions may require OpenSSL build tools. See the [dependency notes](docs/local-docker.md#主机预检).*

### 3. Host preflight

This block stops at the first failed check:

```bash
(
  set -e
  command -v codex || { echo "Codex CLI is missing; install it before init." >&2; exit 1; }
  docker info --format '{{.OSType}}/{{.Architecture}}'
  helm version --short
)
```

### 4. Launch the workspace

```bash
(
  set -e
  python scripts/local_docker.py init
  python scripts/local_docker.py build
  python scripts/local_docker.py up
)
```

Open **http://localhost:2026**. On a fresh profile, reaching the first-administrator setup page completes the startup check; create your administrator to finish setup. Startup submits no model requests or Native turns and does not require Codex sign-in. Configure a chat model when ready to use the assistant. Before coding tasks, check `codex login status`; optional [live verification](docs/local-docker.md#可选真实执行验收) is a separate step that consumes Codex quota. The first build downloads the pinned DeerFlow and image dependencies.

### Deployment guides

| Deployment | Guide |
| --- | --- |
| Local workspace, model setup, and verification | [Local Docker](docs/local-docker.md) |
| Small Linux server with Docker Compose | [Single-host deployment](docs/single-host.md) |
| Worker only on macOS/Linux | [Worker setup](docs/local-worker.md) |
| Kubernetes / ACK | [Optional cluster deployment](docs/ack-deployment.md) |

Optional [OpenTelemetry tracing](docs/observability.md) connects operation, task, and native-turn identities. It is off by default, exports no message content, and supports interchangeable OTLP backends; [ARMS setup](deploy/observability/arms/README.md) is provided separately.

---

## Current scope & roadmap

**Workspace v2 is released to the existing hosted installation.** The assistant, memory management, Go login/API, and Codex adapter have implementation and verification evidence. Real-provider memory, native multi-turn, browser, and deployment checks have separate scopes in the [verification index](docs/verification/README.md).

| Integration | Status |
| --- | --- |
| **Codex · MCP · Scoped HTTPS / SSH Worker** | **Implemented (Alpha)** — execution requires valid project and device authorization. |
| **GitHub observation** | **Implemented (Bounded single-repository Alpha)** — sources and automatic execution are configured separately. |
| **Claude / ACP · DeepSeek Harness · Qoder** | **Planned** — additional executor adapters on the roadmap. |
| **Hermesh · Product Hunt · Mail · Desktop automation** | **Planned** — optional bridges and workflows. |

[Development status](docs/STATUS.md) · [Roadmap](docs/roadmap.md) · [Changelog](docs/product/changelog.md)

---

## Research

DeerMate explores persistent coordination across agent sessions and personal devices. It builds on the [DSH Super-agent Router/Worker idea](https://github.com/deepseek-ai/dsh-superagent-prototype) and studies three core questions:

| Question | Mechanism to evaluate |
| --- | --- |
| **Can the assistant stay responsive during long work?** | Separate Router/Worker sessions and direct delivery of already-associated events. |
| **Can work recover without duplicate side effects?** | Persistent operation identity, one native root per conversation, and explicit uncertainty. |
| **Can personal context remain useful and correctable?** | Source-bound memory, limited retrieval, scope checks, and deletion barriers. |

The [first offline Router study](docs/research/router-offline-v1/README.md) reports 36 planned samples: **33 complete, 2 unknown, and 1 full-barrier failure**; six separate same-version repeats passed. It publishes raw JSON/JSONL, manifests, an independent judge, and a real duplicate-effect negative control. **These scripted toy results do not establish real-model quality, billing, or human-attention gains.**

[Research spec](docs/specs/m4-continuous-agent.md) · [Evaluation methods](docs/product/technical/evaluation.md) · [Citation (`CITATION.cff`)](CITATION.cff) · [Citation &amp; reproducibility](docs/research/references.md) (experimental reports also need the full source commit and dataset/results versions; see [fixed upstream research sources](docs/specs/m4-continuous-agent.md#15-调研依据与已接受选择)).

---

## Open-source ecosystem

Built on [DeerFlow](https://github.com/bytedance/deer-flow), [Codex](https://github.com/openai/codex), [MCP](https://github.com/modelcontextprotocol/python-sdk), and [AsyncSSH](https://github.com/ronf/asyncssh). [DSH Super-agent](https://github.com/deepseek-ai/dsh-superagent-prototype) informs the research architecture; [Hermesh](https://github.com/hermeshai/hermesh) is an optional bridge direction. These are independent projects with their own licenses and service terms.

## Contribute

Start with [CONTRIBUTING.md](CONTRIBUTING.md). Coding agents should read [AGENTS.md](AGENTS.md); all frontend work follows [design.md](design.md). Useful contributions include executor adapters, recovery cases, memory counterexamples, and reproducible evaluations.

<p align="center">
  <a href="https://github.com/mzydmer/deermate/issues">Issues</a> ·
  <a href="SECURITY.md">Security reports</a> ·
  <a href="docs/EVOLUTION.md">Project evolution</a> ·
  <a href="LICENSE">MIT License</a> · © 2026 DeerMate contributors
</p>
