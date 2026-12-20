#!/usr/bin/env python3
"""Generate monochrome PaTalk ClockKit complication PNGs and Asset Catalog metadata."""

from __future__ import annotations

import json
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / "watch" / "TekWatch" / "Assets.xcassets"

# (name, role_in_complicationset, (w38, h38), (w42, h42))
COMPLICATION_SPECS = [
    ("Modular", "modular", (52, 52), (58, 58)),
    ("Utilitarian", "utilitarian", (40, 18), (44, 20)),
    ("Circular", "circular", (36, 36), (40, 40)),
    ("ExtraLarge", "extra-large", (182, 182), (203, 203)),
]

EXTRA_IMAGESETS = [
    ("PaTalkGraphicCircular", (84, 84), (94, 94)),
    ("PaTalkGraphicCorner", (40, 40), (44, 44)),
]


def draw_patalk_eyes(width: int, height: int) -> Image.Image:
    """Draw PaTalk's two white oval eyes (left narrower, right rounder) on transparent BG."""
    scale = 4
    sw, sh = width * scale, height * scale
    img = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Fit eyes comfortably inside the canvas with padding so circular/corner masks don't clip.
    content_h = sh * 0.62
    content_w = sw * 0.78

    if width > height * 1.4:
        # Wide utilitarian slot: scale by height so eyes stay well-proportioned.
        eye_unit = content_h
    else:
        eye_unit = min(content_w, content_h)

    left_w = eye_unit * 0.34
    left_h = eye_unit * 0.68
    right_w = eye_unit * 0.52
    right_h = eye_unit * 0.74
    gap = eye_unit * 0.22

    total_w = left_w + gap + right_w
    if total_w > content_w:
        shrink = content_w / total_w
        left_w *= shrink
        left_h *= shrink
        right_w *= shrink
        right_h *= shrink
        gap *= shrink
        total_w = content_w

    start_x = (sw - total_w) / 2.0
    center_y = sh / 2.0

    # Left eye (narrower oval)
    lx0 = start_x
    ly0 = center_y - left_h / 2.0
    draw.ellipse([lx0, ly0, lx0 + left_w, ly0 + left_h], fill=(255, 255, 255, 255))

    # Right eye (rounder oval)
    rx0 = start_x + left_w + gap
    ry0 = center_y - right_h / 2.0
    draw.ellipse([rx0, ry0, rx0 + right_w, ry0 + right_h], fill=(255, 255, 255, 255))

    return img.resize((width, height), Image.Resampling.LANCZOS)


def write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def write_watch_imageset(folder: Path, prefix: str, size38: tuple[int, int], size42: tuple[int, int]) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    file38 = f"{prefix}-38mm.png"
    file42 = f"{prefix}-42mm.png"

    draw_patalk_eyes(*size38).save(folder / file38, format="PNG")
    draw_patalk_eyes(*size42).save(folder / file42, format="PNG")

    write_json(
        folder / "Contents.json",
        {
            "images": [
                {
                    "idiom": "watch",
                    "scale": "2x",
                    "subtype": "38mm",
                    "filename": file38,
                },
                {
                    "idiom": "watch",
                    "scale": "2x",
                    "subtype": "42mm",
                    "filename": file42,
                },
            ],
            "info": {"author": "xcode", "version": 1},
        },
    )


def main() -> None:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    write_json(ASSETS_DIR / "Contents.json", {"info": {"author": "xcode", "version": 1}})

    complication_set_dir = ASSETS_DIR / "Complication.complicationset"
    complication_assets = []

    for name, role, size38, size42 in COMPLICATION_SPECS:
        # 1. Entry inside Complication.complicationset
        child_set = complication_set_dir / f"{name}.imageset"
        write_watch_imageset(child_set, name, size38, size42)
        complication_assets.append(
            {
                "idiom": "watch",
                "filename": f"{name}.imageset",
                "role": role,
            }
        )

        # 2. Top-level imageset so UIImage(named: "PaTalk<Name>") resolves reliably at runtime
        runtime_set = ASSETS_DIR / f"PaTalk{name}.imageset"
        write_watch_imageset(runtime_set, f"PaTalk{name}", size38, size42)

    write_json(
        complication_set_dir / "Contents.json",
        {
            "assets": complication_assets,
            "info": {"author": "xcode", "version": 1},
        },
    )

    for name, size38, size42 in EXTRA_IMAGESETS:
        write_watch_imageset(ASSETS_DIR / f"{name}.imageset", name, size38, size42)

    print(f"Generated complication assets in {ASSETS_DIR.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
