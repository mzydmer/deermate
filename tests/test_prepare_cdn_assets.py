import hashlib
import json
import tarfile

import pytest

from scripts.prepare_cdn_assets import MEDIA, pack


def test_export_layout_and_object_hashes(tmp_path):
    public = tmp_path / "public"
    chunks = public / "_next/static/chunks"
    chunks.mkdir(parents=True)
    media = public / "deermate/media"
    media.mkdir(parents=True)
    for filename in ("app.js", "theme.css", "app.js.map"):
        (chunks / filename).write_bytes(b"asset")
    for filename in MEDIA:
        (media / filename).write_bytes(b"media")
    archive = tmp_path / "assets.tar.gz"
    assert pack(public, archive, "image", "revision") == 4
    with tarfile.open(archive) as tar:
        receipt = json.load(tar.extractfile("manifest.json"))
        assert receipt["objects"]["_next/static/chunks/app.js"] == {
            "bytes": 5,
            "sha256": hashlib.sha256(b"asset").hexdigest(),
        }
        assert sorted(tar.getnames()) == sorted(
            ["manifest.json"] + ["public/" + key for key in receipt["objects"]]
        )
        assert not any(key.endswith(".map") for key in receipt["objects"])
    (chunks / "unexpected.js").symlink_to(archive)
    with pytest.raises(ValueError, match="Unexpected link"):
        pack(public, archive, "image", "revision")
