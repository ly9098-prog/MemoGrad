#!/usr/bin/env python3
"""Build the compact README contact sheet from verified page captures."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
ASSET_DIR = ROOT / "assets/miniprogram-overview"
OUTPUT = ROOT / "assets/miniprogram-highlights.webp"
MANIFEST = ASSET_DIR / "highlights-manifest.json"
PICKS = [
    ("home", "学习首页"),
    ("dashboard", "学习报告"),
    ("practice", "专项练习"),
    ("wrong-book", "错题复盘"),
    ("papers", "408 真题"),
    ("knowledge-detail", "知识点详情"),
    ("formulas", "速记卡库"),
    ("pomodoro-stats", "番茄钟统计"),
]
SCALE = 2
WIDTH = 1800 * SCALE
BACKGROUND = (246, 247, 243)
INK = (24, 61, 49)
MUTED = (105, 126, 114)
RULE = (207, 218, 208)
FRAME = (41, 49, 46)
FONT_PATH = os.environ.get("MINIPROGRAM_PREVIEW_FONT", "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc")


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def font(size: int, index: int = 0) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_PATH, size * SCALE, index=index)


def main() -> None:
    full = json.loads((ASSET_DIR / "manifest.json").read_text())
    pages = {item["id"]: item for item in full["pages"]}
    selected = []
    for page_id, label in PICKS:
        page = pages[page_id]
        source = ROOT / "assets/miniprogram-overview" / page["screenshot"]
        if sha(source) != page["sha256"]:
            raise SystemExit(f"Screenshot changed; refresh the full preview first: {source}")
        selected.append((page_id, label, source, page["sha256"]))

    margin = 60 * SCALE
    card_width = 375 * SCALE
    screen_width = 360 * SCALE
    screen_height = round(screen_width * 1688 / 780)
    row_top = [380 * SCALE, 1320 * SCALE]
    height = 2280 * SCALE
    canvas = Image.new("RGB", (WIDTH, height), BACKGROUND)
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 100 * SCALE), "MemoGrad", font=font(28), fill=INK)
    draw.text((margin + 250 * SCALE, 108 * SCALE), "微信小程序", font=font(16), fill=MUTED)
    draw.text((margin, 190 * SCALE), "主要学习流程", font=font(58), fill=INK)
    draw.text((WIDTH - margin, 225 * SCALE), "8 个代表页面", font=font(19), fill=MUTED, anchor="ra")
    draw.line((margin, 300 * SCALE, WIDTH - margin, 300 * SCALE), fill=RULE, width=2 * SCALE)

    row_titles = [("01", "从开始练习，到复盘巩固"), ("02", "真题、知识速记与专注")]
    for row, (number, title) in enumerate(row_titles):
        top = row_top[row]
        draw.text((margin, top - 44 * SCALE), number, font=font(17), fill=MUTED)
        draw.text((margin + 56 * SCALE, top - 51 * SCALE), title, font=font(24), fill=INK)
        row_items = selected[row * 4 : row * 4 + 4]
        gap = (WIDTH - 2 * margin - 4 * card_width) // 3
        for col, (_, label, source, _) in enumerate(row_items):
            x = margin + col * (card_width + gap)
            image = Image.open(source).convert("RGB")
            image.thumbnail((screen_width, screen_height), Image.Resampling.LANCZOS)
            screen_x = x + (card_width - image.width) // 2
            screen_y = top
            frame = (screen_x - 15 * SCALE, screen_y - 15 * SCALE, screen_x + image.width + 15 * SCALE, screen_y + image.height + 15 * SCALE)
            draw.rounded_rectangle(frame, radius=78 * SCALE, fill=FRAME, outline=(112, 126, 116), width=2 * SCALE)
            draw.rounded_rectangle((screen_x, screen_y, screen_x + image.width, screen_y + image.height), radius=62 * SCALE, fill=(255, 255, 255))
            mask = Image.new("L", image.size, 0)
            ImageDraw.Draw(mask).rounded_rectangle((0, 0, image.width - 1, image.height - 1), radius=62 * SCALE, fill=255)
            canvas.paste(image, (screen_x, screen_y), mask)
            draw.rounded_rectangle((screen_x - 5 * SCALE, screen_y + 210 * SCALE, screen_x - 1 * SCALE, screen_y + 285 * SCALE), radius=3 * SCALE, fill=(97, 109, 100))
            draw.rounded_rectangle((screen_x + image.width + 1 * SCALE, screen_y + 290 * SCALE, screen_x + image.width + 5 * SCALE, screen_y + 385 * SCALE), radius=3 * SCALE, fill=(97, 109, 100))
            draw.text((x + 15 * SCALE, screen_y + image.height + 54 * SCALE), label, font=font(20), fill=INK)

    canvas.save(OUTPUT, format="WEBP", lossless=True, method=6)
    report = {
        "output": OUTPUT.relative_to(ROOT).as_posix(),
        "dimensions": list(canvas.size),
        "sha256": sha(OUTPUT),
        "bytes": OUTPUT.stat().st_size,
        "sourceManifestSha256": sha(ASSET_DIR / "manifest.json"),
        "generatorSha256": sha(Path(__file__)),
        "pages": [{"id": page_id, "label": label, "screenshot": source.relative_to(ROOT).as_posix(), "sha256": digest} for page_id, label, source, digest in selected],
    }
    MANIFEST.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
