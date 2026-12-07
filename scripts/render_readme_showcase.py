"""Render the deterministic 30-second README AI showcase MP4 and 7-second GIF."""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import subprocess
from datetime import UTC, datetime
from pathlib import Path

import av
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SCENE_HTML = ROOT / "scripts/readme_showcase.html"
OUT_DIR = ROOT / "docs/assets/readme"
RECEIPT_PATH = ROOT / "docs/verification/readme-showcase-2026-12-06.json"
CHROME_BIN = "/usr/bin/google-chrome"

FPS = 24
DURATION_SECONDS = 30.0
TOTAL_FRAMES = int(FPS * DURATION_SECONDS)
LOGICAL_W, LOGICAL_H = 1280, 720
SCALE = 1.0
OUT_W, OUT_H = int(LOGICAL_W * SCALE), int(LOGICAL_H * SCALE)

GIF_START = 1.0
GIF_SECONDS = 6.0
GIF_FPS = 8
GIF_FRAMES = int(GIF_SECONDS * GIF_FPS)

CONTACT_TIMES = [
    1.5, 3.8, 6.0, 8.6,
    11.5, 14.0, 16.4, 17.7,
    19.6, 22.4, 24.4, 28.2,
]


def encode_mp4_from_frames(
    page,
    out_path: Path,
    crf: str = "19",
) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with av.open(str(out_path), mode="w", options={"movflags": "faststart"}) as container:
        container.metadata["title"] = "DeerMate product concept showcase"
        container.metadata["comment"] = "Illustrative product and architecture flow; no live run"
        stream = container.add_stream("libx264", rate=FPS)
        stream.width = OUT_W
        stream.height = OUT_H
        stream.pix_fmt = "yuv420p"
        stream.options = {"crf": crf, "preset": "medium", "profile": "high"}

        for frame_idx in range(TOTAL_FRAMES):
            t = frame_idx / FPS
            page.evaluate("(t) => window.renderFrame(t)", t)
            jpg_bytes = page.screenshot(type="jpeg", quality=95)
            img = Image.open(io.BytesIO(jpg_bytes)).convert("RGB")
            assert img.size == (OUT_W, OUT_H), f"Unexpected size {img.size}"
            vf = av.VideoFrame.from_image(img)
            vf.pts = frame_idx
            for pkt in stream.encode(vf):
                container.mux(pkt)
        for pkt in stream.encode():
            container.mux(pkt)


def reencode_mp4(src_path: Path, dst_path: Path, crf: str) -> None:
    with (
        av.open(str(src_path), mode="r") as inp,
        av.open(str(dst_path), mode="w", options={"movflags": "faststart"}) as out,
    ):
        out.metadata.update(inp.metadata)
        stream = out.add_stream("libx264", rate=FPS)
        stream.width = OUT_W
        stream.height = OUT_H
        stream.pix_fmt = "yuv420p"
        stream.options = {"crf": crf, "preset": "medium", "profile": "high"}
        for idx, frame in enumerate(inp.decode(video=0)):
            rgb = frame.to_image().convert("RGB")
            vf = av.VideoFrame.from_image(rgb)
            vf.pts = idx
            for pkt in stream.encode(vf):
                out.mux(pkt)
        for pkt in stream.encode():
            out.mux(pkt)


def render_gif(page, out_path: Path) -> tuple[int, int, int]:
    raw_frames: list[Image.Image] = []
    for idx in range(GIF_FRAMES):
        t = GIF_START + idx / GIF_FPS
        page.evaluate("(t) => window.renderFrame(t)", t)
        png_bytes = page.screenshot(type="png")
        img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
        raw_frames.append(img)

    attempts = [
        (854, 480, 64),
        (720, 405, 64),
        (720, 405, 48),
        (640, 360, 64),
    ]
    duration_ms = round(1000 / GIF_FPS)
    sample_indices = sorted(
        {0, GIF_FRAMES // 4, GIF_FRAMES // 2, (3 * GIF_FRAMES) // 4, GIF_FRAMES - 1}
    )
    for width, height, colors in attempts:
        resized = [f.resize((width, height), Image.Resampling.LANCZOS) for f in raw_frames]
        mosaic = Image.new("RGB", (width, height * len(sample_indices)))
        for row, idx in enumerate(sample_indices):
            mosaic.paste(resized[idx], (0, row * height))
        palette_img = mosaic.quantize(
            colors=colors,
            method=Image.Quantize.MEDIANCUT,
            dither=Image.Dither.NONE,
        )
        quantized = [
            f.quantize(palette=palette_img, dither=Image.Dither.NONE)
            for f in resized
        ]
        quantized[0].save(
            out_path,
            save_all=True,
            append_images=quantized[1:],
            duration=duration_ms,
            loop=0,
            optimize=True,
        )
        if out_path.stat().st_size <= 2_000_000:
            return width, height, colors

    assert out_path.stat().st_size < 2_500_000, "GIF exceeded 2.5 MB limit"
    return attempts[-1]


def render_contact_sheet(page, out_path: Path) -> None:
    cell_w, cell_h = 640, 360
    cols, rows = 4, 3
    sheet = Image.new("RGB", (cell_w * cols, cell_h * rows), (6, 8, 14))
    draw = ImageDraw.Draw(sheet)
    for idx, t in enumerate(CONTACT_TIMES):
        page.evaluate("(t) => window.renderFrame(t)", t)
        png_bytes = page.screenshot(type="png")
        img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
        thumb = img.resize((cell_w, cell_h), Image.Resampling.LANCZOS)
        x = (idx % cols) * cell_w
        y = (idx // cols) * cell_h
        sheet.paste(thumb, (x, y))
        draw.rectangle((x + 8, y + 8, x + 94, y + 28), fill=(4, 6, 12))
        draw.text((x + 14, y + 12), f"t = {t:.1f}s", fill=(0, 223, 216))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, optimize=True)


def verify_media(mp4_path: Path, gif_path: Path) -> tuple[dict, dict]:
    raw_mp4 = mp4_path.read_bytes()
    moov_pos = raw_mp4.find(b"moov")
    mdat_pos = raw_mp4.find(b"mdat")
    assert 0 <= moov_pos < mdat_pos, "MP4 does not have faststart moov before mdat"

    mp4_frames = 0
    with av.open(str(mp4_path), mode="r") as container:
        vs = container.streams.video[0]
        assert (vs.width, vs.height) == (OUT_W, OUT_H)
        pix_fmt = vs.pix_fmt
        assert pix_fmt == "yuv420p", f"Unexpected pixel format {pix_fmt}"
        for frame in container.decode(video=0):
            _ = frame.width
            mp4_frames += 1
    assert mp4_frames == TOTAL_FRAMES, f"Expected {TOTAL_FRAMES} MP4 frames, got {mp4_frames}"

    gif_frames = 0
    with av.open(str(gif_path), mode="r") as container:
        gvs = container.streams.video[0]
        gif_size = [gvs.width, gvs.height]
        for frame in container.decode(video=0):
            _ = frame.width
            gif_frames += 1
    assert gif_frames == GIF_FRAMES, f"Expected {GIF_FRAMES} GIF frames, got {gif_frames}"

    return (
        {
            "codec": "H.264",
            "pixel_format": pix_fmt,
            "width": OUT_W,
            "height": OUT_H,
            "fps": FPS,
            "duration_seconds": DURATION_SECONDS,
            "decoded_frames": mp4_frames,
            "faststart_moov_before_mdat": True,
            "audio": False,
        },
        {
            "width": gif_size[0],
            "height": gif_size[1],
            "fps": GIF_FPS,
            "seconds": GIF_SECONDS,
            "decoded_frames": gif_frames,
        },
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--contact-sheet",
        type=Path,
        help="Optional PNG path for 4x3 keyframe grid",
    )
    parser.add_argument(
        "--contact-sheet-only",
        action="store_true",
        help="Render only the contact sheet for fast visual review",
    )
    parser.add_argument(
        "--reuse-mp4",
        action="store_true",
        help="Reuse existing deermate-showcase.mp4 if present and render GIF + receipt",
    )
    args = parser.parse_args()
    if args.contact_sheet_only:
        assert args.contact_sheet, "--contact-sheet is required with --contact-sheet-only"

    assert SCENE_HTML.is_file(), f"Missing {SCENE_HTML}"
    mp4_path = OUT_DIR / "deermate-showcase.mp4"
    gif_path = OUT_DIR / "deermate-showcase-preview.gif"

    page_errors: list[str] = []
    external_requests: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=CHROME_BIN,
            headless=True,
            args=["--no-sandbox", "--disable-gpu-sandbox", "--disable-dev-shm-usage"],
        )
        context = browser.new_context(
            viewport={"width": LOGICAL_W, "height": LOGICAL_H},
            device_scale_factor=SCALE,
        )

        def on_route(route) -> None:
            url = route.request.url
            if url.startswith("file://") or url.startswith("data:"):
                route.continue_()
            else:
                external_requests.append(url)
                route.abort()

        context.route("**/*", on_route)
        page = context.new_page()
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.goto(f"{SCENE_HTML.as_uri()}?deterministic=1", wait_until="load")
        page.wait_for_function("() => window.__showcaseReady === true")
        page.evaluate("() => document.fonts.ready")

        if args.contact_sheet_only:
            render_contact_sheet(page, args.contact_sheet)
            browser.close()
            assert page_errors == [], f"Page errors detected: {page_errors}"
            assert external_requests == [], f"External requests blocked: {external_requests}"
            print(json.dumps({"passed": True, "contact_sheet": str(args.contact_sheet)}))
            return

        if not (args.reuse_mp4 and mp4_path.is_file()):
            encode_mp4_from_frames(page, mp4_path, crf="19")
            if mp4_path.stat().st_size > 6_000_000:
                tmp_mp4 = mp4_path.with_suffix(".tmp.mp4")
                reencode_mp4(mp4_path, tmp_mp4, crf="23")
                tmp_mp4.replace(mp4_path)
                assert mp4_path.stat().st_size <= 6_000_000, "MP4 exceeded 6 MB limit"

        gif_w, gif_h, gif_colors = render_gif(page, gif_path)

        if args.contact_sheet:
            render_contact_sheet(page, args.contact_sheet)

        browser.close()

    assert page_errors == [], f"Page errors detected: {page_errors}"
    assert external_requests == [], f"External requests blocked: {external_requests}"

    video_meta, gif_meta = verify_media(mp4_path, gif_path)
    gif_meta["max_colors"] = gif_colors
    assert (gif_meta["width"], gif_meta["height"]) == (gif_w, gif_h)

    source_sha = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True
    ).strip()

    files_meta = {}
    for asset in [mp4_path, gif_path]:
        raw = asset.read_bytes()
        files_meta[asset.name] = {
            "bytes": len(raw),
            "sha256": hashlib.sha256(raw).hexdigest(),
        }

    receipt = {
        "passed": True,
        "kind": "readme_showcase_concept_film",
        "source_base": source_sha,
        "rendered_at_utc": datetime.now(UTC).isoformat(),
        "illustrative_only": True,
        "live_model_calls": 0,
        "native_tasks": 0,
        "page_errors": page_errors,
        "external_requests": external_requests,
        "video": video_meta,
        "gif": gif_meta,
        "files": files_meta,
        "scope": (
            "Deterministic local Chromium + PyAV render of scripts/readme_showcase.html; "
            "illustrative product and architecture flow only, not a live recording or runtime test."
        ),
    }
    RECEIPT_PATH.parent.mkdir(parents=True, exist_ok=True)
    RECEIPT_PATH.write_text(json.dumps(receipt, indent=2) + "\n")

    print(
        json.dumps(
            {
                "passed": True,
                "mp4_bytes": files_meta[mp4_path.name]["bytes"],
                "gif_bytes": files_meta[gif_path.name]["bytes"],
                "gif_dimensions": [gif_w, gif_h],
                "gif_colors": gif_colors,
            }
        )
    )


if __name__ == "__main__":
    main()
