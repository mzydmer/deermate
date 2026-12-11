"""Export public CDN objects from the exact frontend in a successful GHCR publish."""

import argparse
import hashlib
import json
import os
import subprocess
import tarfile
import tempfile
from pathlib import Path

if __package__:
    from .production_release import request_payload, require
else:
    from production_release import request_payload, require


MEDIA = ("deermate-showcase.mp4", "deermate-showcase-poster.webp")


def pack(public, output, image, revision):
    files = {}
    for path in sorted(public.rglob("*")):
        require(not path.is_symlink(), f"Unexpected link in static output: {path.name}")
        if path.is_dir() or path.suffix == ".map":
            continue
        require(path.is_file(), f"Unexpected static object: {path.name}")
        files[path.relative_to(public).as_posix()] = path
    for extension in (".js", ".css"):
        require(
            any(name.startswith("_next/static/") and name.endswith(extension) for name in files),
            f"No compiled {extension} in frontend",
        )
    for name in MEDIA:
        require(f"deermate/media/{name}" in files, f"Missing {name}")
    manifest = {"revision": revision, "frontend_image": image, "objects": {}}
    with tarfile.open(output, "w:gz") as archive:
        for name, path in files.items():
            with path.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            manifest["objects"][name] = {"sha256": digest, "bytes": path.stat().st_size}
            archive.add(path, arcname="public/" + name, recursive=False)
        receipt = public.parent / "manifest.json"
        receipt.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        archive.add(receipt, arcname="manifest.json")
    return len(files)


def export(receipts, repository, revision, run_id, output):
    publish = json.loads((receipts / "publish-receipt.json").read_text())
    smoke = json.loads((receipts / "workspace-smoke.json").read_text())
    image = request_payload(publish, smoke, repository, revision, run_id)["images"]["frontend"]
    subprocess.run(["docker", "pull", "--quiet", "--platform", "linux/amd64", image], check=True)
    meta = json.loads(subprocess.check_output(["docker", "image", "inspect", image]))[0]
    require(
        image in meta["RepoDigests"]
        and meta["Os"] == "linux"
        and meta["Architecture"] == "amd64"
        and meta["Config"]["Labels"]["org.opencontainers.image.revision"] == revision,
        "Frontend digest/platform/revision mismatch",
    )
    output.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        stage = Path(tmp)
        public = stage / "public"
        chunks = public / "_next/static"
        media = public / "deermate/media"
        chunks.mkdir(parents=True)
        media.mkdir(parents=True)
        container = subprocess.check_output(
            ["docker", "create", "--network=none", image], text=True
        ).strip()
        try:
            root = container + ":/app/frontend"
            subprocess.run(["docker", "cp", root + "/.next/static/.", chunks], check=True)
            for name in MEDIA:
                subprocess.run(
                    ["docker", "cp", root + "/public/deermate/media/" + name, media / name],
                    check=True,
                )
        finally:
            subprocess.run(["docker", "rm", "-v", container], check=True)
        archive = stage / "assets.tar.gz"
        count = pack(public, archive, image, revision)
        os.replace(archive, output)
    print(f"Prepared {count} public objects from {image} in {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--receipts", type=Path, required=True)
    parser.add_argument("--repository", required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--run-id", required=True, type=int)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    export(args.receipts, args.repository, args.revision, args.run_id, args.output)
