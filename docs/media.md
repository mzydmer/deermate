# README images and workspace tour

The README pairs a **30-second product concept showcase** with real screenshots and an unedited recording of **Workspace v2 running locally**. All visible names, preferences, and followed topics in the real-UI media belong to a dedicated demo account, and the showcase film uses illustrative flows only. No private account, model credential, fabricated assistant answer, or live coding result appears in either recording.

## Current media

| Asset | Contents |
| --- | --- |
| [deermark-dark.png](assets/readme/deermark-dark.png) / [deermark-light.png](assets/readme/deermark-light.png) / [deermark-avatar.png](assets/readme/deermark-avatar.png) | Adaptive dark/light README header emblems and full-bleed square avatar featuring the leaping warm-toned DeerMate smart-glasses fawn mascot with a glowing AI chat-spark bubble. |
| [architecture.png](assets/readme/architecture.png) | Promoted system topology visual from [README v3 design assets](prd/assets/readme-tech-v3/architecture.png) showing Go admission, DeerFlow Router, local Python Worker/Codex, DeerMem, work evidence, and clearly separated planned adapters. |
| [workspace.png](assets/readme/workspace.png) | Actual desktop assistant home, with the recent-items section collapsed using its normal control. |
| [memory-mobile.png](assets/readme/memory-mobile.png) | Actual memory page at a 390px viewport. |
| [deermate-showcase.mp4](assets/readme/deermate-showcase.mp4) | 30-second, 1280×720 24fps silent H.264 product concept film illustrating DeerMate's AI workflow, control boundaries, local Codex handoff, memory controls, and evidence receipts. |
| [deermate-showcase-preview.gif](assets/readme/deermate-showcase-preview.gif) | 6-second excerpt from the showcase film (`1.0s–7.0s`, 8fps), optimized for GitHub inline README preview. |
| [workspace-tour.mp4](assets/readme/workspace-tour.mp4) | 22-second, silent H.264 walkthrough of the running local Workspace v2 interface. |
| [workspace-preview.gif](assets/readme/workspace-preview.gif) | Seven seconds from the real-UI recording (`workspace-tour.mp4`), retained for reference. |

[Watch / download the showcase MP4](https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/deermate-showcase.mp4) · [Watch / download the 22s real UI MP4](https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/workspace-tour.mp4). GitHub playback depends on the client; the README provides a direct raw download link.

## What happens in the product concept film

The 30-second showcase in `scripts/readme_showcase.html` walks through six illustrative beats:

1. **Your Private AI (`0–4.5s`)**: The DeerMate mark and holographic control core introduce a personal AI control plane.
2. **Autonomy with Control (`4.5–9.5s`)**: One goal enters the AI orchestrator (`DeerFlow`), and the `Go` control plane verifies permissions, project scope, and budget before admitting work.
3. **Always-On Workflow (`9.5–15.0s`)**: Conversation continues on the assistant lane without blocking independent background Codex execution.
4. **Cloud to Your Machine (`15.0–20.5s`)**: Authorized HTTPS/SSH connects cloud coordination to local hardware; after a simulated link drop, the anchored operation reconciles onto the same native session without replaying work.
5. **Memory & Proof (`20.5–25.5s`)**: Source-bound `DeerMem + FTS5` context obeys a deletion barrier on forgotten items, alongside separate `Code Diff`, `Independent Validation`, and `Traceable Provenance` proof cards.
6. **Open Source Alpha (`25.5–30.0s`)**: Self-hosted, MIT-licensed summary (`Go + DeerFlow + Codex`).

Reproduce deterministically without running a live server or model:

```bash
python3 scripts/render_readme_showcase.py
```

This writes `deermate-showcase.mp4`, `deermate-showcase-preview.gif`, and [its render receipt](verification/readme-showcase-2026-12-06.json) using local headless Chrome and PyAV with zero external network requests.

## What happens in the real UI walkthrough

1. Open the assistant home, with a real followed topic and three manually saved sample preferences.
2. Open **About you**, correct the answer preference, and wait for the actual save to complete through Go and DeerMem.
3. Return home and see the updated preference in the summary.
4. Create an empty **Temporary chat** and show its memory policy banner.

No chat model is called and no Native task runs. This clip demonstrates the interface and these storage operations; automatic extraction, tool selection, device connectivity, and Codex execution have [separate verification evidence](verification/README.md). The bottom caption is an editorial disclosure added by the capture script, not a product feature.

## Reproduce

Use a **fresh loopback-only test instance** with Workspace v2 images, an empty database, no configured models, and no enrolled devices. The ordinary [single-host bundle](single-host.md) can run with cached images; choose a separate project name and port, such as `deermate-readme` and `2046`. Keep its volumes separate from any personal installation. Initialize a synthetic administrator through the normal setup endpoint.

The capture script requires that administrator's private JSON file to contain `email`, `password`, `origin`, and `synthetic_owner: true`. The origin must match the loopback URL. Do not use production credentials or mark a personal account as synthetic.

```bash
python -m pip install -r requirements-media.txt
npm install --prefix .deermate/media-node playwright@1.62.1
.deermate/media-node/node_modules/.bin/playwright install chromium ffmpeg

DEERMATE_MEDIA_URL=http://localhost:2046 \
DEERMATE_MEDIA_ADMIN=/absolute/path/to/synthetic-admin.json \
DEERMATE_PLAYWRIGHT_MODULE="$PWD/.deermate/media-node/node_modules/playwright" \
node scripts/capture_readme.cjs

python scripts/render_readme.py
```

To use an installed Chrome, set `DEERMATE_BROWSER_EXECUTABLE` to its absolute executable path. The renderer uses system FFmpeg when available, then `imageio-ffmpeg`, or an explicit `--ffmpeg` path.

The capture tool creates a separate synthetic administrator, reconciles that account if interrupted, seeds real manual memories, and records actual browser actions. It blocks model submissions, rejects an instance with enrolled devices, and disables the demo account on exit. Temporary credentials and raw video remain under ignored `.deermate/readme-media/`; authentication cookies stay in memory. Stop the isolated test stack when finished; do not copy its database or credentials into the repository.

The renderer exports H.264/yuv420p with fast-start metadata and a smaller GIF excerpt. It decode-checks both, limits file sizes, and writes a [sanitized receipt](verification/readme-media-2026-11-10.json) with hashes. Review the desktop/mobile images and video frames before publishing. No runtime code is changed by these tools.

## Historical concept film

The October storyboard is retained for old links: [concept MP4](assets/deermate-concept.mp4), [GIF](assets/concept-preview.gif), [poster](assets/concept-poster.png), [hero](assets/hero.png), and [storyboard](assets/storyboard.png). Its labels, Python-first topology, planned integrations, and development stage describe that early proposal. They are **not the current architecture or capability statement**, and are no longer used in the README.

`scripts/render_concept.py` reproduces only that archived 24-second simulated film. It does not generate the current product tour or its screenshots.

## Provenance

The product interface, deer mark, capture tooling, and editorial captions are DeerMate assets. The current screenshots and video use the repository's design system. No third-party product logos, music, stock footage, private chats, or external account data are included. Fonts are resolved locally and are not redistributed. Original code and media are provided under the repository's MIT license.
