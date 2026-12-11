#!/usr/bin/env python3
"""Generate clean schematic placeholder floorplan PNGs and floorplan_coords.json for all 5 estates."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from estates import ESTATES, get_estate

ROOT = Path(__file__).resolve().parent.parent
DATA_ESTATES_DIR = ROOT / "public" / "data" / "estates"
FLOORPLANS_DIR = ROOT / "public" / "floorplans"

WIDTH = 1200
HEIGHT = 900


def load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "C:/Windows/Fonts/msjh.ttc",
        "C:/Windows/Fonts/mingliu.ttc",
        "C:/Windows/Fonts/arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def build_block_layout(unit_numbers: list[int]) -> dict[int, tuple[int, int, int, int, str]]:
    """Arrange 11..34 units cleanly inside 1200x900 without overlap."""
    n = len(unit_numbers)
    cols = 4 if n <= 12 else 5 if n <= 20 else 6 if n <= 30 else 7
    rows = math.ceil(n / cols)

    margin_x = 48
    top_y = 148
    bottom_y = 835
    gap_x = 16
    gap_y = 18

    usable_w = WIDTH - 2 * margin_x
    usable_h = bottom_y - top_y
    cell_w = (usable_w - gap_x * (cols - 1)) // cols
    cell_h = min(135, (usable_h - gap_y * (rows - 1)) // rows)

    total_grid_h = rows * cell_h + (rows - 1) * gap_y
    start_y = top_y + (usable_h - total_grid_h) // 2

    layout: dict[int, tuple[int, int, int, int, str]] = {}
    for idx, unit_num in enumerate(unit_numbers):
        r = idx // cols
        c = idx % cols
        # Center the last row if partially filled
        items_in_row = cols if r < rows - 1 else (n - r * cols)
        row_w = items_in_row * cell_w + (items_in_row - 1) * gap_x
        row_start_x = (WIDTH - row_w) // 2

        x1 = row_start_x + c * (cell_w + gap_x)
        y1 = start_y + r * (cell_h + gap_y)
        x2 = x1 + cell_w
        y2 = y1 + cell_h

        if r == 0:
            orient = "北"
        elif r == rows - 1:
            orient = "南"
        elif c == 0:
            orient = "西"
        elif c == items_in_row - 1:
            orient = "東"
        else:
            orient = "內園"

        layout[unit_num] = (x1, y1, x2, y2, orient)
    return layout


def draw_placeholder_png(
    estate_name: str,
    block: str,
    layout: dict[int, tuple[int, int, int, int, str]],
    unit_areas: dict[int, int],
    out_path: Path,
) -> None:
    img = Image.new("RGB", (WIDTH, HEIGHT), "#f4f6f8")
    draw = ImageDraw.Draw(img)

    font_title = load_font(26)
    font_sub = load_font(16)
    unit_count = len(layout)
    font_unit = load_font(18 if unit_count > 24 else 22)
    font_area = load_font(13 if unit_count > 24 else 15)

    for gx in range(0, WIDTH, 40):
        draw.line([(gx, 0), (gx, HEIGHT)], fill="#e6ebf0", width=1)
    for gy in range(0, HEIGHT, 40):
        draw.line([(0, gy), (WIDTH, gy)], fill="#e6ebf0", width=1)

    for unit_num, (x1, y1, x2, y2, _orient) in layout.items():
        draw.rounded_rectangle((x1, y1, x2, y2), radius=8, fill="#ffffff", outline="#475569", width=2)
        cx = (x1 + x2) // 2
        cy = (y1 + y2) // 2
        area_sqft = unit_areas.get(unit_num)
        area_txt = f"{area_sqft} 呎" if area_sqft else "待定"
        draw.text((cx, cy - 13), f"{unit_num}室", fill="#0f172a", font=font_unit, anchor="mm")
        draw.text((cx, cy + 14), area_txt, fill="#475569", font=font_area, anchor="mm")

    draw.rounded_rectangle((36, 26, 620, 118), radius=10, fill="#ffffff", outline="#cbd5e1", width=2)
    draw.text((54, 48), f"{estate_name} {block}座 單位配置示意圖 (測試佔位圖)", fill="#0f172a", font=font_title)
    draw.text((54, 86), "請配合售樓說明書截圖與 tools/floorplan-annotator.html 標註真實座標", fill="#64748b", font=font_sub)

    cx, cy = 1110, 78
    draw.ellipse((cx - 32, cy - 32, cx + 32, cy + 32), fill="#ffffff", outline="#64748b", width=2)
    draw.polygon([(cx, cy - 24), (cx - 9, cy + 6), (cx, cy - 2), (cx + 9, cy + 6)], fill="#dc2626")
    draw.text((cx, cy - 44), "N", fill="#dc2626", font=font_sub, anchor="mm")

    draw.text(
        (WIDTH // 2, 868),
        "SCHEMATIC PLACEHOLDER — NOT TO ARCHITECTURAL SCALE",
        fill="#94a3b8",
        font=font_sub,
        anchor="mm",
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")


def generate_for_estate(estate: dict, force: bool = False) -> None:
    slug = estate["slug"]
    units_path = DATA_ESTATES_DIR / slug / "units.json"
    coords_path = DATA_ESTATES_DIR / slug / "floorplan_coords.json"

    if coords_path.exists() and not force:
        existing = json.loads(coords_path.read_text(encoding="utf-8"))
        if existing.get("isPlaceholder") is False:
            print(f"[{slug}] Skipping {coords_path} (isPlaceholder=false)")
            return

    units_data = json.loads(units_path.read_text(encoding="utf-8"))
    area_lookup: dict[str, dict[int, int]] = {b: {} for b in estate["blocks"]}
    for u in units_data["units"]:
        area_lookup[u["block"]][u["unit"]] = u["areaSqft"]

    coords_payload: dict = {
        "isPlaceholder": True,
        "note": (
            f"目前使用系統生成的測試佔位平面圖。要切換為 {estate['name']} 真實售樓說明書平面圖，"
            f"請截圖並存入 public/floorplans/{slug}/，再用 tools/floorplan-annotator.html 匯出至 "
            f"public/data/estates/{slug}/floorplan_coords.json。"
        ),
        "blocks": {},
    }

    for block in estate["blocks"]:
        unit_numbers = units_data["blocks"][block]["unitNumbers"]
        layout = build_block_layout(unit_numbers)
        filename = f"block-{block.lower()}.png"
        out_png = FLOORPLANS_DIR / slug / filename
        draw_placeholder_png(estate["name"], block, layout, area_lookup[block], out_png)

        coords_payload["blocks"][block] = {
            "image": f"floorplans/{slug}/{filename}",
            "width": WIDTH,
            "height": HEIGHT,
            "compassAngle": 0,
            "units": {
                str(unit_num): {
                    "points": [[x1, y1], [x2, y1], [x2, y2], [x1, y2]],
                    "orientation": f"{orient}（暫定）",
                    "viewNote": "佔位測試圖：請以 tools/floorplan-annotator.html 標註實際座向及景觀",
                }
                for unit_num, (x1, y1, x2, y2, orient) in layout.items()
            },
        }

    coords_path.parent.mkdir(parents=True, exist_ok=True)
    coords_path.write_text(
        json.dumps(coords_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"[{slug}] Generated {len(estate['blocks'])} placeholder floorplans & {coords_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--estate", help="Single estate slug (default: all 5 estates)")
    parser.add_argument("--force", action="store_true", help="Overwrite even if isPlaceholder=false")
    args = parser.parse_args()

    targets = [get_estate(args.estate)] if args.estate else ESTATES
    for estate in targets:
        generate_for_estate(estate, force=args.force)


if __name__ == "__main__":
    main()
