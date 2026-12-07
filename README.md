<h1 align="center">DeerMate</h1>
<p align="center"><strong>Your private assistant. Your agents. Your machines.</strong></p>
<p align="center">Pick up where you left off, keep useful context, and send work to your own Codex.</p>
<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-black" /></a>
  <a href="https://github.com/mzydmer/deermate/actions/workflows/ci.yml"><img alt="DeerMate checks" src="https://github.com/mzydmer/deermate/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="Stage: Alpha" src="https://img.shields.io/badge/stage-Alpha-555" />
</p>
<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>
<p align="center"><a href="#get-started">Get started</a> · <a href="docs/product/guide/overview.md">Product guide</a> · <a href="#research">Research</a> · <a href="CONTRIBUTING.md">Contribute</a></p>

DeerMate is a self-hosted personal assistant built around **DeerFlow**, with a **Go control plane** and a **Python Worker**. Talk through a goal, continue an existing topic, or delegate a bounded coding task to an authorized device. Work, memory, and execution evidence stay accessible from one workspace.

![DeerMate assistant home with a followed topic, a single message input, and saved preferences. Actual local UI with a demo account.](docs/assets/readme/workspace.png)

## See DeerMate in action

[![Watch the 30-second DeerMate product concept film.](docs/assets/readme/deermate-showcase-preview.gif)](https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/deermate-showcase.mp4)

**[▶ Watch the 30-second product film](https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/deermate-showcase.mp4)** · [Download MP4](https://raw.githubusercontent.com/mzydmer/deermate/main/docs/assets/readme/deermate-showcase.mp4) · [Real UI recording (22s)](https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/workspace-tour.mp4) · [Media details](docs/media.md)

Product concept film illustrating DeerMate's workflow, scoped permissions, local Codex delegation, controllable memory, and verifiable outcomes (not a live run). The unedited [22-second local UI walkthrough](https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/workspace-tour.mp4) with sample data remains available separately.

## What you can do

| | In the workspace |
| --- | --- |
| **Pick up a topic** | See a few recent items with source times, return to the original conversation, or tell the assistant what comes next. |
| **Keep useful context** | Ordinary preferences can be remembered across chats. Review their source and scope, correct them, pause capture, or forget a fact in **About you**. |
| **Keep a chat separate** | A temporary topic neither reads nor adds long-term memory. Its ordinary chat history is still saved. |
| **Work with your Codex** | Connect a scoped project on your machine. Follow-up turns keep the same native session and workspace, with separate results and validation per round. |
| **Inspect the result** | **My work** separates execution, independent validation, and uncertain outcomes. A model's summary alone does not establish success. |

Memory is on by default for new accounts; existing choices are preserved. Coding work requires a configured model, an available executor, and valid device authorization. See the [usage guide](docs/product/guide/quickstart.md) and [device setup](docs/agent-authorizations.md).

<details>
<summary>Mobile memory view</summary>

<img src="docs/assets/readme/memory-mobile.png" alt="Memory management in the actual 390px interface, with demo data." width="390" />

</details>

## Get started

Public self-hosted Alpha: [v0.1.0-alpha.1](https://github.com/mzydmer/deermate/releases/tag/v0.1.0-alpha.1) (Worker `0.1.0a1`) is published as a prerelease with verified wheel/sdist assets and checksums. [Platforms, checksums, source build, compatibility and rollback](releases/alpha-notes.md). Hosted rollout is tracked separately.

For the full local workspace, use **macOS, Docker Desktop, Python 3.12+, Git, Helm 3.18+ (3.x), and Codex CLI on PATH**. The helper checks for Codex during the first `init` and starts a host Worker and a generated-key SSH development connection during `up`. See the [platform notes](docs/local-docker.md#主机预检).

If Codex is missing, follow the [official OpenAI installation instructions](https://learn.chatgpt.com/docs/codex/cli#install-codex) (macOS: `curl -fsSL https://chatgpt.com/codex/install.sh | sh`), then open a terminal where `command -v codex` succeeds.

```bash
git clone --branch v0.1.0-alpha.1 --depth 1 https://github.com/mzydmer/deermate.git
cd deermate
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[dev]' 'cryptography==48.0.1'
```

The dependency constraint uses a published binary wheel for the supported Intel Mac; newer source-only versions may require OpenSSL build tools. See the [dependency notes](docs/local-docker.md#主机预检).

Run the host preflight. This block stops at the first failed check:

```bash
(
  set -e
  command -v codex || { echo "Codex CLI is missing; install it before init." >&2; exit 1; }
  docker info --format '{{.OSType}}/{{.Architecture}}'
  helm version --short
)
```

After the preflight succeeds, start the workspace:

```bash
(
  set -e
  python scripts/local_docker.py init
  python scripts/local_docker.py build
  python scripts/local_docker.py up
)
```

Open **http://localhost:2026**. On a fresh profile, reaching the first-administrator setup page completes the startup check; create your administrator to finish setup. Startup submits no model requests or Native turns and does not require Codex sign-in. Configure a chat model when ready to use the assistant. Before coding tasks, check `codex login status`; optional [live verification](docs/local-docker.md#可选真实执行验收) is a separate step that consumes Codex quota. The first build downloads the pinned DeerFlow and image dependencies.

| Deployment | Guide |
| --- | --- |
| Local workspace, model setup, and verification | [Local Docker](docs/local-docker.md) |
| Small Linux server with Docker Compose | [Single-host deployment](docs/single-host.md) |
| Worker only on macOS/Linux | [Worker setup](docs/local-worker.md) |
| Kubernetes / ACK | [Optional cluster deployment](docs/ack-deployment.md) |

Optional [OpenTelemetry tracing](docs/observability.md) connects operation, task and native-turn identities. It is off by default, exports no message content, and supports interchangeable OTLP backends; [ARMS setup](deploy/observability/arms/README.md) is provided separately.

## How it fits together

```mermaid
flowchart LR
    U[You] --> G[Go control plane]
    G <--> R[DeerFlow Router]
    G -->|Runtime + authorized relay| W[Python Worker]
    W <--> C[Codex on your machine]
    G -->|Policy and provenance| M[Private memory]
    R <-->|Bounded context| M
```

The Router coordinates the conversation; the Worker owns its coding session. Go checks identity, project scope, budgets, and operation IDs before admitting work. After a lost acknowledgement, DeerMate reconciles the original operation rather than submitting it again.

Personal memory reuses DeerMem files and FTS5. Clear preferences take a fast path; general extraction has a bounded model budget. Refreshing the home page does not call a model or start a coding task.

Transport uses HTTPS or SSH. The cloud application and execution endpoints can read task content; this is **not a claim of end-to-end encryption**. Worktrees isolate code changes, not operating-system access. [Architecture](docs/architecture.md) · [Security](docs/security.md)

## Research

DeerMate explores persistent coordination across agent sessions and personal devices. It builds on the [DSH Super-agent Router/Worker idea](https://github.com/deepseek-ai/dsh-superagent-prototype) and studies three questions:

| Question | Mechanism to evaluate |
| --- | --- |
| Can the assistant stay responsive during long work? | Separate Router/Worker sessions and direct delivery of already-associated events. |
| Can work recover without duplicate side effects? | Persistent operation identity, one native root per conversation, and explicit uncertainty. |
| Can personal context remain useful and correctable? | Source-bound memory, limited retrieval, scope checks, and deletion barriers. |

The [first offline Router study](docs/research/router-offline-v1/README.md) reports 36 planned samples: 33 complete, two unknown and one full-barrier failure; six separate same-version repeats passed. It publishes raw JSON/JSONL, manifests, an independent judge and a real duplicate-effect negative control. These scripted toy results do not establish real-model quality, billing or human-attention gains. [Research spec](docs/specs/m4-continuous-agent.md) · [Evaluation methods](docs/product/technical/evaluation.md)

Cite [DeerMate as software](CITATION.cff). [Citation and reproducibility](docs/research/references.md) explains this project's choices alongside the [fixed upstream research sources](docs/specs/m4-continuous-agent.md#15-调研依据与已接受选择). Experimental reports also need the full source commit and dataset/results versions.

## Current scope

**Workspace v2 is released to the existing hosted installation.** The assistant, memory management, Go login/API, and Codex adapter have implementation and verification evidence. Real-provider memory, native multi-turn, browser, and deployment checks have separate scopes in the [verification index](docs/verification/README.md).

| Integration | Status |
| --- | --- |
| Codex; MCP; scoped HTTPS / SSH Worker connection | Implemented; execution requires valid project/device authorization. |
| GitHub observation | Bounded single-repository Alpha; sources and automatic execution are configured separately. |
| Claude / ACP, DeepSeek Harness, Qoder | Additional executor adapters are planned. |
| Hermesh, Product Hunt tracking, mail, desktop automation | Optional bridges and workflows are planned. |

[Development status](docs/STATUS.md) · [Roadmap](docs/roadmap.md) · [Changelog](docs/product/changelog.md)

## Open-source ecosystem

Built on [DeerFlow](https://github.com/bytedance/deer-flow), [Codex](https://github.com/openai/codex), [MCP](https://github.com/modelcontextprotocol/python-sdk), and [AsyncSSH](https://github.com/ronf/asyncssh). [DSH Super-agent](https://github.com/deepseek-ai/dsh-superagent-prototype) informs the research architecture; [Hermesh](https://github.com/hermeshai/hermesh) is an optional bridge direction. These are independent projects, with their own licenses and service terms.

## Contribute

Start with [CONTRIBUTING.md](CONTRIBUTING.md). Coding agents should read [AGENTS.md](AGENTS.md); all frontend work follows [design.md](design.md). Useful contributions include executor adapters, recovery cases, memory counterexamples, and reproducible evaluations.

[Issues](https://github.com/mzydmer/deermate/issues) · [Security reports](SECURITY.md) · [Project evolution](docs/EVOLUTION.md)

[MIT](LICENSE) · © 2026 DeerMate contributors
