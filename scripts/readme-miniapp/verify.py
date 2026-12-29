#!/usr/bin/env python3
"""Check saved preview evidence without WeChat DevTools or a browser."""
import argparse
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

from PIL import Image


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--draft", action="store_true")
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[2]
    output = repo / "assets/miniprogram-overview"
    manifest = json.loads((output / ("draft-manifest.json" if args.draft else "manifest.json")).read_text())
    app = json.loads((repo / "miniprogram/app.json").read_text())
    routes = set(app["pages"])
    routes.update(package["root"] + "/" + route for package in app["subPackages"] for route in package["pages"])
    pages = manifest["pages"]
    covered = {page["route"] for page in pages}
    excluded = {page["route"] for page in manifest["excluded"]}
    assert covered.isdisjoint(excluded) and covered | excluded == routes
    assert len({page["id"] for page in pages}) == len(pages)
    assert manifest["coverage"]["denominator"] == len(routes)
    assert manifest["coverage"]["numerator"] == len(covered)
    assert manifest["coverage"]["screenshots"] == len(pages)
    assert manifest["coverage"]["percent"] == round(len(covered) / len(routes) * 100, 1)
    assert len(covered) / len(routes) >= 0.8
    for page in pages:
        image = output / page["screenshot"]
        with Image.open(image) as decoded:
            decoded.load()
            assert list(decoded.size) == page["dimensions"], image
        assert digest(image) == page["sha256"], image
    by_id = {page["id"]: page for page in pages}
    assert by_id["reader"]["route"] == by_id["recite"]["route"]
    assert by_id["reader"]["sha256"] != by_id["recite"]["sha256"]
    for file, expected in manifest["sources"].items():
        assert digest(repo / file) == expected, "Stale source: " + file
    for file, expected in manifest["captureInputs"].items():
        assert digest(Path(__file__).parent / file) == expected, "Stale capture input: " + file
    final = repo / manifest["output"]["path"]
    with Image.open(final) as decoded:
        decoded.load()
        assert list(decoded.size) == [manifest["output"]["width"], manifest["output"]["height"]]
        assert decoded.width >= (1000 if args.draft else 2400)
    assert digest(final) == manifest["output"]["sha256"]
    assert final.stat().st_size == manifest["output"]["bytes"]
    highlights_manifest_path = output / "highlights-manifest.json"
    highlights_manifest = json.loads(highlights_manifest_path.read_text())
    highlights_generator = Path(__file__).parent / "generate-highlights.py"
    assert digest(highlights_generator) == highlights_manifest["generatorSha256"]
    assert digest(output / "manifest.json") == highlights_manifest["sourceManifestSha256"]
    assert len(highlights_manifest["pages"]) == 8
    for item in highlights_manifest["pages"]:
        assert digest(repo / item["screenshot"]) == item["sha256"], item["screenshot"]
    highlights = repo / highlights_manifest["output"]
    with Image.open(highlights) as decoded:
        decoded.load()
        assert list(decoded.size) == highlights_manifest["dimensions"]
        assert decoded.width >= 2400
    assert digest(highlights) == highlights_manifest["sha256"]
    assert highlights.stat().st_size == highlights_manifest["bytes"]
    source = (output / "index.html").read_text()
    assert source.count('class="phone"') == len(pages)
    for name, text in [
        (output / "index.html", source),
        (repo / "README.md", (repo / "README.md").read_text()),
        (repo / "README.en-US.md", (repo / "README.en-US.md").read_text()),
    ]:
        if name.name in {"README.md", "README.en-US.md"}:
            assert 'href="assets/miniprogram-overview.webp"><img src="assets/miniprogram-highlights.webp"' in text
        for link in re.findall(r'(?:src|srcset|href)="([^"]+)"', text):
            parsed = urlsplit(link)
            if parsed.scheme or not parsed.path or link.startswith("//"):
                continue
            target = name.parent / unquote(parsed.path)
            assert target.exists(), "Broken relative link: " + str(target)
        for link in re.findall(r'(?<!!)\[[^\]]+\]\(([^)]+)\)', text):
            parsed = urlsplit(link)
            if not parsed.scheme and parsed.path:
                assert (name.parent / unquote(parsed.path)).exists(), link
    print(f"PASS: {len(pages)} full previews, {len(highlights_manifest['pages'])} selected; {len(covered)}/{len(routes)} routes ({manifest['coverage']['percent']}%); "
          f"{len(manifest['sources'])} source hashes; distinct browse/recite; HTML/READMEs links; "
          f"{manifest['output']['width']}×{manifest['output']['height']} output")


if __name__ == "__main__":
    main()
