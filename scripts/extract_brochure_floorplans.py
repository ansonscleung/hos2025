#!/usr/bin/env python3
"""Extract real official floorplan PNGs and pixel-accurate unit polygons from HKHA Sales Brochures."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import cv2
import numpy as np
import pymupdf
import requests

from estates import ESTATES, get_estate

ROOT = Path(__file__).resolve().parent.parent
DATA_ESTATES_DIR = ROOT / "public" / "data" / "estates"
FLOORPLANS_DIR = ROOT / "public" / "floorplans"

# Verified 1-based typical residential floorplan pages in each Sales Brochure PDF
TYPICAL_PAGES: dict[str, dict[str, list[int]]] = {
    "kai-yeung": {"A": [28, 30], "B": [36, 38]},
    "wui-hei": {"A": [24, 26], "B": [32, 34]},
    "ying-fai": {"A": [26], "B": [30]},
    "long-fung": {"A": [24], "B": [30, 32], "C": [36], "D": [42, 44]},
    "yu-fung": {"A": [30], "B": [42, 44], "C": [54, 56], "D": [66, 68]},
}

# Verified 1-based standalone floor-band pages (lowest podium/flat-roof floors & Yu Fung intermediate bands)
FLOOR_BAND_PAGES: dict[tuple[str, str], list[dict]] = {
    ("kai-yeung", "A"): [
        {"suffix": "1", "minFloor": 1, "maxFloor": 1, "kind": "podium", "label": "1樓（平台／簷篷層平面圖）", "pages": [24, 26]},
    ],
    ("kai-yeung", "B"): [
        {"suffix": "1", "minFloor": 1, "maxFloor": 1, "kind": "podium", "label": "1樓（平台／綠化天台層平面圖）", "pages": [32, 34]},
    ],
    ("wui-hei", "A"): [
        {"suffix": "2", "minFloor": 2, "maxFloor": 2, "kind": "podium", "label": "2樓（簷篷／平台層平面圖）", "pages": [20, 22]},
    ],
    ("wui-hei", "B"): [
        {"suffix": "2", "minFloor": 2, "maxFloor": 2, "kind": "podium", "label": "2樓（簷篷／平台層平面圖）", "pages": [28, 30]},
    ],
    ("ying-fai", "A"): [
        {"suffix": "2", "minFloor": 2, "maxFloor": 2, "kind": "podium", "label": "2樓（平台／綠化天台層平面圖）", "pages": [24]},
    ],
    ("ying-fai", "B"): [
        {"suffix": "3", "minFloor": 3, "maxFloor": 3, "kind": "podium", "label": "3樓（平台／簷篷層平面圖）", "pages": [28]},
    ],
    ("long-fung", "A"): [
        {"suffix": "2", "minFloor": 2, "maxFloor": 2, "kind": "podium", "label": "2樓（平台／簷篷層平面圖）", "pages": [22]},
    ],
    ("long-fung", "B"): [
        {"suffix": "3", "minFloor": 3, "maxFloor": 3, "kind": "podium", "label": "3樓（平台／簷篷層平面圖）", "pages": [26, 28]},
    ],
    ("long-fung", "C"): [
        {"suffix": "3", "minFloor": 3, "maxFloor": 3, "kind": "podium", "label": "3樓（平台／簷篷層平面圖）", "pages": [34]},
    ],
    ("long-fung", "D"): [
        {"suffix": "3", "minFloor": 3, "maxFloor": 3, "kind": "podium", "label": "3樓（平台／簷篷層平面圖）", "pages": [38, 40]},
    ],
    ("yu-fung", "A"): [
        {"suffix": "2", "minFloor": 2, "maxFloor": 2, "kind": "podium", "label": "2樓（平台／簷篷層平面圖）", "pages": [28]},
        {"suffix": "13-15", "minFloor": 13, "maxFloor": 15, "kind": "band", "label": "13–15樓平面圖", "pages": [32]},
    ],
    ("yu-fung", "B"): [
        {"suffix": "2", "minFloor": 2, "maxFloor": 2, "kind": "podium", "label": "2樓（平台／簷篷層平面圖）", "pages": [34, 36]},
        {"suffix": "3-12", "minFloor": 3, "maxFloor": 12, "kind": "band", "label": "3–12樓平面圖", "pages": [38, 40]},
    ],
    ("yu-fung", "C"): [
        {"suffix": "2", "minFloor": 2, "maxFloor": 2, "kind": "podium", "label": "2樓（平台／簷篷層平面圖）", "pages": [46, 48]},
        {"suffix": "3-11", "minFloor": 3, "maxFloor": 11, "kind": "band", "label": "3–11樓平面圖", "pages": [50, 52]},
    ],
    ("yu-fung", "D"): [
        {"suffix": "2", "minFloor": 2, "maxFloor": 2, "kind": "podium", "label": "2樓（平台／簷篷層平面圖）", "pages": [62, 64]},
        {"suffix": "15-29", "minFloor": 15, "maxFloor": 29, "kind": "band", "label": "15–29樓平面圖", "pages": [70, 72]},
    ],
}

# Verified floor-band roof variants for stepped-back upper floors (Long Fung B/C/D, Yu Fung C)
FLOOR_VARIANTS_SPEC: dict[tuple[str, str], list[dict]] = {
    ("long-fung", "B"): [
        {
            "suffix": "24",
            "minFloor": 24,
            "maxFloor": 24,
            "kind": "roof",
            "label": "24樓（3–4室為不可到達的天台）",
            "removedUnits": [3, 4],
            "patches": [
                {"page": 30, "roofMarker": "24樓不可到達的天台", "anchorUnits": [1, 2], "replaces": [3, 4]},
            ],
        },
        {
            "suffix": "25-40",
            "minFloor": 25,
            "maxFloor": 40,
            "kind": "roof",
            "label": "25–40樓（3–4及8–9室為不可到達的天台）",
            "removedUnits": [3, 4, 8, 9],
            "patches": [
                {"page": 30, "roofMarker": "24樓不可到達的天台", "anchorUnits": [1, 2], "replaces": [3, 4]},
                {"page": 32, "roofMarker": "25樓不可到達的天台", "anchorUnits": [10, 7], "replaces": [8, 9]},
            ],
        },
    ],
    ("long-fung", "C"): [
        {
            "suffix": "24-25",
            "minFloor": 24,
            "maxFloor": 25,
            "kind": "roof",
            "label": "24–25樓（5室為不可到達的天台）",
            "removedUnits": [5],
            "patches": [
                {"page": 36, "roofMarker": "24樓不可到達的天台", "anchorUnits": [6], "replaces": [5]},
            ],
        },
        {
            "suffix": "26-40",
            "minFloor": 26,
            "maxFloor": 40,
            "kind": "roof",
            "label": "26–40樓（3–5室為不可到達的天台）",
            "removedUnits": [3, 4, 5],
            "patches": [
                {"page": 36, "roofMarker": "24樓不可到達的天台", "anchorUnits": [6], "replaces": [5]},
                {"page": 36, "roofMarker": "26樓不可到達的天台", "anchorUnits": [1, 2], "replaces": [3, 4]},
            ],
        },
    ],
    ("long-fung", "D"): [
        {
            "suffix": "26-32",
            "minFloor": 26,
            "maxFloor": 32,
            "kind": "roof",
            "label": "26–32樓（12室為不可到達的天台）",
            "removedUnits": [12],
            "patches": [
                {"page": 42, "roofMarker": "26樓不可到達的天台", "anchorUnits": [11], "replaces": [12]},
            ],
        },
        {
            "suffix": "33-40",
            "minFloor": 33,
            "maxFloor": 40,
            "kind": "roof",
            "label": "33–40樓（7及11–12室為不可到達的天台）",
            "removedUnits": [7, 11, 12],
            "patches": [
                {"page": 42, "roofMarker": "33樓不可到達的天台", "anchorUnits": [], "replaces": [11, 12]},
                {"page": 44, "roofMarker": "33樓不可到達的天台", "anchorUnits": [5, 6], "replaces": [7]},
            ],
        },
    ],
    ("yu-fung", "C"): [
        {
            "suffix": "29-39",
            "minFloor": 29,
            "maxFloor": 39,
            "kind": "roof",
            "label": "29–39樓（17–19室位置為平台）",
            "removedUnits": [17, 18, 19],
            "patches": [
                {"page": 58, "roofMarker": "平台(只設於29樓)", "anchorUnits": [13, 14, 15, 16], "replaces": [17, 18, 19]},
            ],
        },
    ],
}

COMPASS_DIRS_8 = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"]


def resolve_brochure_path(estate: dict, pdf_dir: Path | None, cache_dir: Path) -> Path:
    slug = estate["slug"]
    if pdf_dir is not None:
        local = pdf_dir / f"brochure_{slug}.pdf"
        if local.exists():
            return local
    cache_dir.mkdir(parents=True, exist_ok=True)
    cached = cache_dir / f"brochure_{slug}.pdf"
    if not cached.exists():
        print(f"[{slug}] Downloading Sales Brochure from {estate['salesBrochureUrl']}...")
        resp = requests.get(
            estate["salesBrochureUrl"],
            headers={"User-Agent": "Mozilla/5.0 (compatible; HOS2025Tracker/1.0)"},
            timeout=180,
        )
        resp.raise_for_status()
        cached.write_bytes(resp.content)
    return cached


def detect_compass_angle(page: pymupdf.Page) -> int | None:
    """Detect clockwise north arrow angle (0 deg = up) from vector 'N' label."""
    for b in page.get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            for sp in ln.get("spans", []):
                if sp["text"].strip() == "N" and sp["bbox"][0] > 400 and sp["bbox"][1] < 400:
                    dx, dy = ln["dir"]
                    return round(math.degrees(math.atan2(dy, dx))) % 360
    return None


def vector_angle_to_zh(dx: float, dy: float, compass_angle: int) -> str:
    """Map vector from floorplan center to unit into 8 Chinese compass directions."""
    screen_cw_deg = math.degrees(math.atan2(dx, -dy)) % 360
    rel_north_deg = (screen_cw_deg - compass_angle) % 360
    idx = int((rel_north_deg + 22.5) // 45) % 8
    return COMPASS_DIRS_8[idx]


def clean_page_rgb(
    page: pymupdf.Page,
    rgb: np.ndarray,
    dpi: int,
    matched_units: dict[int, dict],
    main_keep_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Erase brochure chrome (headers, footers, Key Plan, Part Plans, cut-line text) without clipping units."""
    scale = dpi / 72.0
    h, w = rgb.shape[:2]
    out = rgb.copy()

    unit_bboxes = []
    min_u_y = h
    max_u_y = 0
    for info in matched_units.values():
        pts = np.array(info["poly"], dtype=np.int32)
        ux0, uy0 = int(pts[:, 0].min()), int(pts[:, 1].min())
        ux1, uy1 = int(pts[:, 0].max()), int(pts[:, 1].max())
        unit_bboxes.append((ux0, uy0, ux1, uy1))
        min_u_y = min(min_u_y, uy0)
        max_u_y = max(max_u_y, uy1)

    top_cut = min(int(115 * scale), max(0, min_u_y - 25))
    bot_cut = max(int(805 * scale), min(h, max_u_y + 25))
    if top_cut > 0:
        out[:top_cut, :] = 255
    if bot_cut < h:
        out[bot_cut:, :] = 255

    if main_keep_mask is not None and (main_keep_mask > 0).any():
        k = max(31, int(24 * scale) | 1)
        keep_zone = cv2.dilate(
            main_keep_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
        )
        out[keep_zone == 0] = 255

    for b in page.get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            txt = "".join(sp["text"] for sp in ln["spans"]).strip()
            bb = ln["bbox"]
            if any(
                k in txt
                for k in [
                    "其餘部",
                    "Refer",
                    "平面圖",
                    "Floor Plan",
                    "指示圖",
                    "KEY PLAN",
                    "Key Plan",
                    "比例尺",
                    "SCALE",
                    "住宅物業",
                    "Residential Properties",
                    "Development",
                ]
            ):
                x0, y0, x1, y1 = [int(v * scale) for v in bb]
                overlaps_unit = any(
                    not (x1 < ux0 or x0 > ux1 or y1 < uy0 or y0 > uy1)
                    for ux0, uy0, ux1, uy1 in unit_bboxes
                )
                if not overlaps_unit:
                    out[max(0, y0 - 6) : min(h, y1 + 6), max(0, x0 - 6) : min(w, x1 + 6)] = 255
    return out


def extract_page_anchors(page: pymupdf.Page, dpi: int) -> dict:
    """Extract cut-line text position/direction, LIFT LOBBY center, and LIFT centers."""
    scale = dpi / 72.0
    ref_boxes = []
    ref_dir = None
    lobby = None
    lifts = []
    for b in page.get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            txt = "".join(sp["text"] for sp in ln["spans"]).strip()
            bb = ln["bbox"]
            if bb[2] < 320 and bb[1] > 460:
                continue
            if "其餘部" in txt or "Refer" in txt:
                ref_boxes.append(bb)
                if ref_dir is None:
                    ref_dir = ln["dir"]
            if "LIFT LOBBY" in txt or "升降機大堂" in txt:
                lobby = (
                    (bb[0] + bb[2]) / 2 * scale,
                    (bb[1] + bb[3]) / 2 * scale,
                )
            if txt == "LIFT":
                lifts.append(
                    (
                        (bb[0] + bb[2]) / 2 * scale,
                        (bb[1] + bb[3]) / 2 * scale,
                    )
                )
    ref_pt = (
        (
            float(np.mean([(b[0] + b[2]) / 2 for b in ref_boxes])) * scale,
            float(np.mean([(b[1] + b[3]) / 2 for b in ref_boxes])) * scale,
        )
        if ref_boxes
        else None
    )
    return {"ref_pt": ref_pt, "ref_dir": ref_dir, "lobby": lobby, "lifts": lifts}


def wall_ink(rgb: np.ndarray) -> np.ndarray:
    """Binary mask of dark structural CAD walls (excluding colored dimensions/fills)."""
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    sat = rgb.max(axis=2).astype(np.int16) - rgb.min(axis=2).astype(np.int16)
    return ((gray < 80) & (sat < 35)).astype(np.uint8) * 255


def refine_around_point(
    w1: np.ndarray,
    w2: np.ndarray,
    px2: float,
    py2: float,
    dx0: int,
    dy0: int,
    radius: int = 180,
    search_r: int = 60,
) -> tuple[int, int, float]:
    """Refine translation around an anchor patch using normalized template matching."""
    h1, w1_w = w1.shape
    h2, w2_w = w2.shape
    tx0, ty0 = max(0, int(px2 - radius)), max(0, int(py2 - radius))
    tx1, ty1 = min(w2_w, int(px2 + radius)), min(h2, int(py2 + radius))
    tmpl = w2[ty0:ty1, tx0:tx1]
    if tmpl.shape[0] < 40 or tmpl.shape[1] < 40 or tmpl.sum() == 0:
        return dx0, dy0, -1.0
    sx0, sy0 = max(0, tx0 + dx0 - search_r), max(0, ty0 + dy0 - search_r)
    sx1, sy1 = min(w1_w, tx1 + dx0 + search_r), min(h1, ty1 + dy0 + search_r)
    srch = w1[sy0:sy1, sx0:sx1]
    if srch.shape[0] < tmpl.shape[0] or srch.shape[1] < tmpl.shape[1]:
        return dx0, dy0, -1.0
    res = cv2.matchTemplate(srch, tmpl, cv2.TM_CCOEFF_NORMED)
    _, max_val, _, max_loc = cv2.minMaxLoc(res)
    return sx0 + max_loc[0] - tx0, sy0 + max_loc[1] - ty0, float(max_val)


def find_cut_edge_shift(
    w1: np.ndarray,
    w2: np.ndarray,
    ref1: tuple[float, float],
    ref2: tuple[float, float],
    ref_dir: tuple[float, float],
) -> tuple[int, int]:
    """Align two non-overlapping cut halves flush along the cut-line normal."""
    ux, uy = ref_dir
    norm = math.hypot(ux, uy) or 1.0
    ux, uy = ux / norm, uy / norm
    nx, ny = -uy, ux

    def edge_proj(wmask: np.ndarray, rx: float, ry: float) -> float:
        ys, xs = np.where(wmask > 0)
        dx = xs - rx
        dy = ys - ry
        tang = dx * ux + dy * uy
        proj = dx * nx + dy * ny
        near = (np.abs(tang) < 180) & (np.abs(proj) < 250)
        p_near = proj[near]
        if len(p_near) == 0:
            return 0.0
        side = 1 if np.median(p_near) >= 0 else -1
        if side > 0:
            pts = p_near[p_near > -40]
            return float(np.percentile(pts if len(pts) else p_near, 2))
        pts = p_near[p_near < 40]
        return float(np.percentile(pts if len(pts) else p_near, 98))

    e1 = edge_proj(w1, ref1[0], ref1[1])
    e2 = edge_proj(w2, ref2[0], ref2[1])
    dx = (ref1[0] + e1 * nx) - (ref2[0] + e2 * nx)
    dy = (ref1[1] + e1 * ny) - (ref2[1] + e2 * ny)
    return int(round(dx)), int(round(dy))


def extract_page_candidates(
    page: pymupdf.Page, expected_units: set[int], dpi: int
) -> tuple[np.ndarray, dict[int, dict], int | None, dict, np.ndarray]:
    """Render page and extract best-separated unit polygons matched to PDF unit labels."""
    scale = dpi / 72.0
    pix = page.get_pixmap(dpi=dpi)
    h, w = pix.height, pix.width
    raw_rgb = np.frombuffer(pix.samples, dtype=np.uint8).reshape(h, w, pix.n)[:, :, :3].copy()

    compass_angle = detect_compass_angle(page)
    anchors = extract_page_anchors(page, dpi)

    # Identify top 2 alternating residential fill colors (greenish/teal)
    fill_areas: dict[tuple[int, int, int], float] = {}
    for dr in page.get_drawings():
        f = dr.get("fill")
        if not f or len(f) != 3:
            continue
        r, g, _b = f
        if g > r and g > 0.65:
            area = dr["rect"].width * dr["rect"].height
            if area > 100:
                key = tuple(round(c * 255) for c in f)
                fill_areas[key] = fill_areas.get(key, 0.0) + area

    unit_rgbs = [k for k, _ in sorted(fill_areas.items(), key=lambda kv: -kv[1])[:2]]

    # Collect large residential unit number text spans (excluding bottom-left key plan)
    label_candidates: list[tuple[int, int, int]] = []
    for b in page.get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            for sp in ln.get("spans", []):
                t = sp["text"].strip()
                if t.isdigit() and sp["size"] >= 10.0 and sp["font"] != "Inter-Regular":
                    u = int(t)
                    if u in expected_units:
                        x0, y0, x1, y1 = sp["bbox"]
                        cx = int(((x0 + x1) / 2) * scale)
                        cy = int(((y0 + y1) / 2) * scale)
                        label_candidates.append((u, cx, cy))

    rgb_i16 = raw_rgb.astype(np.int16)
    color_masks = []
    for target in unit_rgbs:
        t_arr = np.array(target, dtype=np.int16).reshape(1, 1, 3)
        dist = np.abs(rgb_i16 - t_arr).max(axis=2)
        color_masks.append((dist <= 12).astype(np.uint8) * 255)

    # Identify the main building footprint (excludes floating Part Plan insets and Key Plan boxes).
    # Use morph-opened thick structural walls so thin dashed/callout lines cannot bridge Part Plans to the main tower.
    combined_res = color_masks[0].copy()
    for m in color_masks[1:]:
        combined_res |= m
    thick_wall = cv2.morphologyEx(wall_ink(raw_rgb), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    structural = combined_res | thick_wall
    structural[: int(35 * scale), :] = 0
    structural[int(808 * scale) :, :] = 0
    for b in page.get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            txt = "".join(sp["text"] for sp in ln["spans"]).strip()
            bb = ln["bbox"]
            if ("指示圖" in txt or "KEY PLAN" in txt.upper()) and bb[0] < 350 and bb[1] > 460:
                structural[int(450 * scale) :, : int(330 * scale)] = 0

    footprint_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (35, 35))
    dilated_struct = cv2.dilate(structural, footprint_kernel)
    fp_n, fp_lbl, fp_stats, _ = cv2.connectedComponentsWithStats(dilated_struct, connectivity=8)
    main_footprint_mask = np.zeros((h, w), dtype=np.uint8)
    if fp_n > 1:
        # Pick largest structural component containing residential fill
        best_fp_lid = max(
            range(1, fp_n),
            key=lambda lid: int(fp_stats[lid, cv2.CC_STAT_AREA])
            if (combined_res[fp_lbl == lid] > 0).any()
            else 0,
        )
        main_footprint_mask = (fp_lbl == best_fp_lid).astype(np.uint8) * 255

    best_result: dict[int, dict] = {}
    best_score = (-1, -1, -1)

    for ksz in (15, 11, 9, 7, 5):
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (ksz, ksz))
        comps = []
        for mask in color_masks:
            closed = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)
            num_lbl, lbl_img, stats, _ = cv2.connectedComponentsWithStats(closed, connectivity=8)
            for lid in range(1, num_lbl):
                area = int(stats[lid, cv2.CC_STAT_AREA])
                if area < 2000:
                    continue
                comp_mask = (lbl_img == lid).astype(np.uint8) * 255
                cnts, _ = cv2.findContours(comp_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
                if not cnts:
                    continue
                cnt = max(cnts, key=cv2.contourArea)
                approx = cv2.approxPolyDP(cnt, 2.5, True)
                comps.append(
                    {
                        "area": area,
                        "mask": comp_mask,
                        "poly": approx.reshape(-1, 2).tolist(),
                    }
                )

        matched: dict[int, dict] = {}
        for u, cx, cy in label_candidates:
            y_lo, y_hi = max(0, cy - 8), min(h, cy + 9)
            x_lo, x_hi = max(0, cx - 8), min(w, cx + 9)
            hits = [c for c in comps if c["mask"][y_lo:y_hi, x_lo:x_hi].any()]
            if not hits:
                continue
            in_main = 1 if (0 <= cy < h and 0 <= cx < w and main_footprint_mask[cy, cx] > 0) else 0
            best_c = max(hits, key=lambda c: c["area"])
            cand_rank = (in_main, best_c["area"])
            prev = matched.get(u)
            if prev is None or cand_rank > (prev["in_main"], prev["area"]):
                matched[u] = {
                    "comp_id": id(best_c),
                    "in_main": in_main,
                    "area": best_c["area"],
                    "poly": best_c["poly"],
                    "labelPoint": [cx, cy],
                }

        comp_owners: dict[int, int] = {}
        dups = 0
        for u, info in matched.items():
            cid = info["comp_id"]
            if cid in comp_owners and comp_owners[cid] != u:
                dups += 1
            comp_owners[cid] = u

        in_main_count = sum(info["in_main"] for info in matched.values())
        score = (1 if dups == 0 else 0, in_main_count, len(matched))
        if score > best_score:
            best_score = score
            best_result = matched
        if dups == 0 and len(matched) >= len(best_result):
            break

    # Build tower_keep_mask from ALL structural components containing any matched main-tower unit,
    # rather than only the single largest component (preserves multi-wing towers separated by lobbies
    # while still dropping detached Key Plans, Part Plan insets, and page chrome).
    tower_keep_mask = np.zeros((h, w), dtype=np.uint8)
    kept_lids: set[int] = set()
    for info in best_result.values():
        lx, ly = info["labelPoint"]
        if 0 <= ly < h and 0 <= lx < w:
            lid = int(fp_lbl[ly, lx])
            if lid > 0:
                kept_lids.add(lid)
        pts = np.array(info["poly"], dtype=np.int32)
        cv2.fillPoly(tower_keep_mask, [pts], 255)
    for lid in kept_lids:
        tower_keep_mask[fp_lbl == lid] = 255
    if not (tower_keep_mask > 0).any():
        tower_keep_mask = main_footprint_mask.copy()

    # Include attached yellow podiums / flat roofs / canopies connected to any kept tower wing
    r_ch = raw_rgb[:, :, 0].astype(np.int16)
    g_ch = raw_rgb[:, :, 1].astype(np.int16)
    b_ch = raw_rgb[:, :, 2].astype(np.int16)
    yellow_mask = ((r_ch > 215) & (g_ch > 175) & (b_ch < 170) & (r_ch - b_ch > 55)).astype(np.uint8) * 255
    yellow_closed = cv2.morphologyEx(yellow_mask, cv2.MORPH_CLOSE, np.ones((11, 11), np.uint8))
    attached_podium_mask = np.zeros((h, w), dtype=np.uint8)
    yn, ylbl, yst, _ = cv2.connectedComponentsWithStats(yellow_closed, connectivity=8)
    if yn > 1 and (tower_keep_mask > 0).any():
        fp_near = cv2.dilate(tower_keep_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25)))
        for lid in range(1, yn):
            if int(yst[lid, cv2.CC_STAT_AREA]) < 1000:
                continue
            comp = ylbl == lid
            if (comp & (fp_near > 0)).any():
                attached_podium_mask[comp] = 255
    main_keep_mask = tower_keep_mask | attached_podium_mask

    cleaned_rgb = clean_page_rgb(page, raw_rgb, dpi, best_result, main_keep_mask)
    return cleaned_rgb, best_result, compass_angle, anchors, attached_podium_mask


def stitch_two_pages(
    p1_data: dict,
    p2_data: dict,
    p1_owned: dict[int, dict],
    p2_owned: dict[int, dict],
    slug: str,
    block: str,
    dpi: int,
) -> tuple[np.ndarray, dict[int, dict], tuple[float, float] | None]:
    """Align, rotate if needed, and stitch two split brochure pages into one floorplan."""
    rgb1 = p1_data["rgb"]
    rgb2 = p2_data["rgb"]
    podium1 = p1_data.get("podium_mask", np.zeros(rgb1.shape[:2], dtype=np.uint8))
    podium2 = p2_data.get("podium_mask", np.zeros(rgb2.shape[:2], dtype=np.uint8))
    m1 = p1_data["anchors"]
    m2 = p2_data["anchors"]

    # Rotate Page 2 if its cut-line orientation differs from Page 1 (e.g. Wui Hei B = +30 deg)
    dtheta = 0.0
    if m1["ref_dir"] and m2["ref_dir"]:
        a1 = math.degrees(math.atan2(m1["ref_dir"][1], m1["ref_dir"][0]))
        a2 = math.degrees(math.atan2(m2["ref_dir"][1], m2["ref_dir"][0]))
        diff = ((a1 - a2 + 180) % 360) - 180
        if abs(diff) > 2.0:
            dtheta = diff

    if abs(dtheta) > 0.1:
        h2, w2 = rgb2.shape[:2]
        M = cv2.getRotationMatrix2D((w2 / 2, h2 / 2), -dtheta, 1.0)
        rad = abs(math.radians(dtheta))
        nw = int(w2 * math.cos(rad) + h2 * math.sin(rad))
        nh = int(w2 * math.sin(rad) + h2 * math.cos(rad))
        M[0, 2] += (nw - w2) / 2
        M[1, 2] += (nh - h2) / 2
        rgb2 = cv2.warpAffine(rgb2, M, (nw, nh), borderValue=(255, 255, 255))
        podium2 = cv2.warpAffine(podium2, M, (nw, nh), flags=cv2.INTER_NEAREST, borderValue=0)

        def xform(pt: tuple[float, float] | list[int]) -> tuple[float, float]:
            return (
                float(M[0, 0] * pt[0] + M[0, 1] * pt[1] + M[0, 2]),
                float(M[1, 0] * pt[0] + M[1, 1] * pt[1] + M[1, 2]),
            )

        if m2["ref_pt"]:
            m2["ref_pt"] = xform(m2["ref_pt"])
        if m2["lobby"]:
            m2["lobby"] = xform(m2["lobby"])
        m2["lifts"] = [xform(p) for p in m2["lifts"]]

        transformed_p2 = {}
        for u, info in p2_owned.items():
            pts = [[round(x), round(y)] for x, y in (xform(p) for p in info["poly"])]
            lx, ly = xform(info["labelPoint"])
            transformed_p2[u] = {"points": pts, "labelPoint": [round(lx), round(ly)]}
        p2_owned = transformed_p2
    else:
        p2_owned = {
            u: {"points": info["poly"], "labelPoint": info["labelPoint"]}
            for u, info in p2_owned.items()
        }

    p1_owned_clean = {
        u: {"points": info["poly"], "labelPoint": info["labelPoint"]}
        for u, info in p1_owned.items()
    }

    w1 = wall_ink(rgb1)
    w2 = wall_ink(rgb2)

    # Determine translation (dx, dy) placing rgb2 onto rgb1
    if m1["lobby"] and m2["lobby"]:
        # Rule A: exact shared LIFT LOBBY anchor (wui-hei A, long-fung B, long-fung D)
        if slug == "long-fung" and block == "B" and m1["ref_pt"] and m2["ref_pt"] and m1["ref_dir"]:
            # Cut-edge flush alignment matches the angled corridor cut cleanly on Long Fung B
            dx, dy = find_cut_edge_shift(w1, w2, m1["ref_pt"], m2["ref_pt"], m1["ref_dir"])
        else:
            dx = int(round(m1["lobby"][0] - m2["lobby"][0]))
            dy = int(round(m1["lobby"][1] - m2["lobby"][1]))
    elif slug == "kai-yeung" and m1["ref_pt"] and m2["ref_pt"] and m1["lifts"] and m2["lifts"]:
        # Rule B: shared LIFT shafts near cut line, refined by dilated wall template match
        rx1, ry1 = m1["ref_pt"]
        rx2, ry2 = m2["ref_pt"]
        near1 = sorted(m1["lifts"], key=lambda p: abs(p[1] - ry1))[:3]
        near2 = sorted(m2["lifts"], key=lambda p: abs(p[1] - ry2))[:3]
        lx1 = float(np.mean([p[0] for p in near1]))
        ly1 = float(np.mean([p[1] for p in near1]))
        lx2 = float(np.mean([p[0] for p in near2]))
        ly2 = float(np.mean([p[1] for p in near2]))
        dx0, dy0 = int(round(lx1 - lx2)), int(round(ly1 - ly2))
        k3 = np.ones((3, 3), np.uint8)
        dx_ref, dy_ref, sc = refine_around_point(
            cv2.dilate(w1, k3), cv2.dilate(w2, k3), lx2, ly2, dx0, dy0, radius=180, search_r=60
        )
        dx, dy = (dx_ref, dy_ref) if sc >= 0.35 else (dx0, dy0)
    elif m1["ref_pt"] and m2["ref_pt"] and m1["ref_dir"]:
        # Rule C: non-overlapping cut-line edges (wui-hei B rotated, yu-fung B/C/D T-cut)
        dx, dy = find_cut_edge_shift(w1, w2, m1["ref_pt"], m2["ref_pt"], m1["ref_dir"])
    else:
        raise RuntimeError(f"[{slug} {block}] Unable to find alignment anchors between split pages")

    h1, w1_w = rgb1.shape[:2]
    h2, w2_w = rgb2.shape[:2]
    min_x, min_y = min(0, dx), min(0, dy)
    max_x, max_y = max(w1_w, dx + w2_w), max(h1, dy + h2)
    cw, ch = max_x - min_x, max_y - min_y
    ox1, oy1 = -min_x, -min_y
    ox2, oy2 = dx - min_x, dy - min_y

    c1 = np.full((ch, cw, 3), 255, dtype=np.uint8)
    c2 = np.full((ch, cw, 3), 255, dtype=np.uint8)
    c1[oy1 : oy1 + h1, ox1 : ox1 + w1_w] = rgb1
    c2[oy2 : oy2 + h2, ox2 : ox2 + w2_w] = rgb2
    stitched = np.minimum(c1, c2)

    stitched_podium = np.zeros((ch, cw), dtype=np.uint8)
    stitched_podium[oy1 : oy1 + h1, ox1 : ox1 + w1_w] |= podium1
    stitched_podium[oy2 : oy2 + h2, ox2 : ox2 + w2_w] |= podium2

    combined_units: dict[int, dict] = {}
    for u, info in p1_owned_clean.items():
        combined_units[u] = {
            "points": [[px + ox1, py + oy1] for px, py in info["points"]],
            "labelPoint": [info["labelPoint"][0] + ox1, info["labelPoint"][1] + oy1],
        }
    for u, info in p2_owned.items():
        combined_units[u] = {
            "points": [[px + ox2, py + oy2] for px, py in info["points"]],
            "labelPoint": [info["labelPoint"][0] + ox2, info["labelPoint"][1] + oy2],
        }

    # Tightly crop around residential unit polygons AND attached podium/flat roofs
    scale = dpi / 72.0
    pad = int(42 * scale)
    all_pts = np.vstack([np.array(u["points"], dtype=np.int32) for u in combined_units.values()])
    x0 = int(all_pts[:, 0].min()) - pad
    y0 = int(all_pts[:, 1].min()) - pad
    x1 = int(all_pts[:, 0].max()) + pad
    y1 = int(all_pts[:, 1].max()) + pad
    pys, pxs = np.where(stitched_podium > 0)
    if len(pxs) > 0:
        ppad = int(24 * scale)
        x0 = min(x0, int(pxs.min()) - ppad)
        y0 = min(y0, int(pys.min()) - ppad)
        x1 = max(x1, int(pxs.max()) + ppad)
        y1 = max(y1, int(pys.max()) + ppad)
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(cw, x1), min(ch, y1)

    cropped = stitched[y0:y1, x0:x1].copy()
    shifted_units = {
        u: {
            "points": [[px - x0, py - y0] for px, py in info["points"]],
            "labelPoint": [info["labelPoint"][0] - x0, info["labelPoint"][1] - y0],
        }
        for u, info in combined_units.items()
    }

    lobby_pts: list[tuple[float, float]] = []
    if m1["lobby"]:
        lobby_pts.append((m1["lobby"][0] + ox1, m1["lobby"][1] + oy1))
    if m2["lobby"]:
        lobby_pts.append((m2["lobby"][0] + ox2, m2["lobby"][1] + oy2))
    lift_pts = [(p[0] + ox1, p[1] + oy1) for p in m1["lifts"]] + [
        (p[0] + ox2, p[1] + oy2) for p in m2["lifts"]
    ]
    if lobby_pts:
        lobby_pt: tuple[float, float] | None = (
            float(np.mean([p[0] for p in lobby_pts])) - x0,
            float(np.mean([p[1] for p in lobby_pts])) - y0,
        )
    elif lift_pts:
        lobby_pt = (
            float(np.mean([p[0] for p in lift_pts])) - x0,
            float(np.mean([p[1] for p in lift_pts])) - y0,
        )
    else:
        lobby_pt = None

    return cropped, shifted_units, lobby_pt


def detect_unit_orientations(
    canvas: np.ndarray,
    units_raw: dict[int, dict],
    compass_angle: int,
    lobby_pt: tuple[float, float] | None,
) -> dict[int, tuple[str, str]]:
    """Compute (positionDir relative to Lift Lobby, windowDir facing open exterior air) per unit."""
    h, w = canvas.shape[:2]
    scale_f = max(w, h) / 1800.0
    gray = cv2.cvtColor(canvas, cv2.COLOR_RGB2GRAY)
    sat = canvas.max(axis=2).astype(np.int16) - canvas.min(axis=2).astype(np.int16)

    dark_ink = ((gray < 110) & (sat < 35)).astype(np.uint8) * 255
    solid_wall = cv2.morphologyEx(dark_ink, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))

    all_units_mask = np.zeros((h, w), dtype=np.uint8)
    unit_masks: dict[int, np.ndarray] = {}
    for u, info in units_raw.items():
        um = np.zeros((h, w), dtype=np.uint8)
        pts = np.array(info["points"], dtype=np.int32)
        cv2.fillPoly(um, [pts], 255)
        unit_masks[u] = um
        all_units_mask |= um

    k_seal = max(41, int(68 * scale_f) | 1)
    shell = dark_ink | all_units_mask
    sealed = cv2.morphologyEx(
        shell, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_seal, k_seal))
    )
    inv = (sealed == 0).astype(np.uint8)
    inv_pad = np.pad(inv, 1, constant_values=1)
    ff = np.zeros((h + 4, w + 4), dtype=np.uint8)
    cv2.floodFill(inv_pad, ff, (0, 0), 2)
    exterior_air = (inv_pad[1:-1, 1:-1] == 2).astype(np.uint8) * 255
    obstacles = all_units_mask | solid_wall

    if lobby_pt is not None and 0 <= lobby_pt[0] <= w and 0 <= lobby_pt[1] <= h:
        core_x, core_y = lobby_pt
    else:
        interior_core = (
            (exterior_air == 0) & (all_units_mask == 0) & (solid_wall == 0)
        ).astype(np.uint8) * 255
        core_ys, core_xs = np.where(interior_core > 0)
        if len(core_xs) > 0:
            core_x, core_y = float(np.median(core_xs)), float(np.median(core_ys))
        else:
            core_x, core_y = w / 2.0, h / 2.0

    d_wall_max = max(12, int(16 * scale_f))
    d_ray_min = max(16, int(18 * scale_f))
    d_ray_clear = max(65, int(85 * scale_f))
    cone_angles = (math.radians(-18), math.radians(18))
    min_seg_len = 10.0 * scale_f
    sample_step = max(2.0, 2.0 * scale_f)
    min_vote = 14.0 * scale_f

    out: dict[int, tuple[str, str]] = {}
    for u, info in units_raw.items():
        um = unit_masks[u]
        other_obs = obstacles & cv2.bitwise_not(cv2.dilate(um, np.ones((7, 7), np.uint8)))
        cnts, _ = cv2.findContours(um, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        win_cone: dict[str, float] = {}
        win_straight: dict[str, float] = {}
        ext_buckets: dict[str, float] = {}

        if cnts:
            cnt = max(cnts, key=cv2.contourArea)
            approx = cv2.approxPolyDP(cnt, 3.0, True).reshape(-1, 2)
            npts = len(approx)
            for i in range(npts):
                p1 = approx[i]
                p2 = approx[(i + 1) % npts]
                dx, dy = float(p2[0] - p1[0]), float(p2[1] - p1[1])
                seg_len = math.hypot(dx, dy)
                if seg_len < min_seg_len:
                    continue
                nx, ny = dy / seg_len, -dx / seg_len
                mx, my = (p1[0] + p2[0]) / 2.0, (p1[1] + p2[1]) / 2.0
                tx, ty = int(round(mx + nx * 6)), int(round(my + ny * 6))
                if 0 <= tx < w and 0 <= ty < h and um[ty, tx] > 0:
                    nx, ny = -nx, -ny

                base_ang = math.atan2(ny, nx)
                cone_vecs = [(math.cos(base_ang + a), math.sin(base_ang + a)) for a in cone_angles]
                steps = max(3, int(seg_len / sample_step))
                step_wt = seg_len / steps
                cone_open = 0.0
                straight_open = 0.0
                ext_open = 0.0

                for s in range(1, steps):
                    t = s / steps
                    sx = p1[0] + dx * t
                    sy = p1[1] + dy * t

                    clear_center = True
                    saw_ext = False
                    for d in range(d_ray_min, d_ray_clear + 1, 4):
                        rx, ry = int(round(sx + nx * d)), int(round(sy + ny * d))
                        if not (0 <= rx < w and 0 <= ry < h):
                            saw_ext = True
                            break
                        if exterior_air[ry, rx] > 0:
                            saw_ext = True
                        if other_obs[ry, rx] > 0:
                            clear_center = False
                            break
                    if not (clear_center and saw_ext):
                        continue
                    ext_open += step_wt

                    hit_solid = False
                    for d in range(2, d_wall_max + 1, 2):
                        rx, ry = int(round(sx + nx * d)), int(round(sy + ny * d))
                        if 0 <= rx < w and 0 <= ry < h and solid_wall[ry, rx] > 0:
                            hit_solid = True
                            break
                    if hit_solid:
                        continue
                    straight_open += step_wt

                    cone_ok = True
                    for cx_v, cy_v in cone_vecs:
                        for d in range(d_ray_min, int(d_ray_clear * 0.85) + 1, 5):
                            rx, ry = int(round(sx + cx_v * d)), int(round(sy + cy_v * d))
                            if not (0 <= rx < w and 0 <= ry < h):
                                break
                            if other_obs[ry, rx] > 0:
                                cone_ok = False
                                break
                        if not cone_ok:
                            break
                    if cone_ok:
                        cone_open += step_wt

                d_zh = vector_angle_to_zh(nx, ny, compass_angle)
                if ext_open >= min_vote:
                    ext_buckets[d_zh] = ext_buckets.get(d_zh, 0.0) + ext_open
                if straight_open >= min_vote:
                    win_straight[d_zh] = win_straight.get(d_zh, 0.0) + straight_open
                if cone_open >= min_vote:
                    win_cone[d_zh] = win_cone.get(d_zh, 0.0) + cone_open

        buckets = win_cone if win_cone else (win_straight if win_straight else ext_buckets)
        sorted_b = sorted(buckets.items(), key=lambda kv: -kv[1])
        win_dirs: list[str] = []
        if sorted_b:
            top_wt = sorted_b[0][1]
            win_dirs.append(sorted_b[0][0])
            if len(sorted_b) > 1 and sorted_b[1][1] >= max(28.0 * scale_f, top_wt * 0.48):
                win_dirs.append(sorted_b[1][0])

        lx, ly = info["labelPoint"]
        pos_dir = vector_angle_to_zh(lx - core_x, ly - core_y, compass_angle)
        win_dir = "／".join(win_dirs) if win_dirs else pos_dir
        out[u] = (pos_dir, win_dir)

    return out


def apply_roof_patch(
    doc: pymupdf.Document,
    variant_canvas: np.ndarray,
    base_units: dict[int, dict],
    patch_spec: dict,
    all_removed_units: list[int],
    dpi: int,
) -> None:
    """Composite a Part Plan's yellow inaccessible roof / flat roof onto variant_canvas."""
    scale = dpi / 72.0
    pg = doc[patch_spec["page"] - 1]
    pix = pg.get_pixmap(dpi=dpi)
    ph, pw = pix.height, pix.width
    raw_rgb = np.frombuffer(pix.samples, dtype=np.uint8).reshape(ph, pw, pix.n)[:, :, :3].copy()

    # 1. Locate the roofMarker text center on this PDF page
    marker_txt = patch_spec["roofMarker"]
    marker_pt = None
    for b in pg.get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            txt = "".join(sp["text"] for sp in ln["spans"]).strip()
            if marker_txt in txt:
                bb = ln["bbox"]
                marker_pt = ((bb[0] + bb[2]) / 2 * scale, (bb[1] + bb[3]) / 2 * scale)
                break
        if marker_pt:
            break
    if marker_pt is None:
        raise RuntimeError(f"Could not locate roof marker {marker_txt!r} on page {patch_spec['page']}")

    # 2. Identify yellow roof component nearest marker_pt
    r_ch = raw_rgb[:, :, 0].astype(np.int16)
    g_ch = raw_rgb[:, :, 1].astype(np.int16)
    b_ch = raw_rgb[:, :, 2].astype(np.int16)
    yellow_mask = ((r_ch > 215) & (g_ch > 175) & (b_ch < 170) & (r_ch - b_ch > 55)).astype(np.uint8) * 255
    yellow_closed = cv2.morphologyEx(yellow_mask, cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))
    yn, ylbl, yst, ycent = cv2.connectedComponentsWithStats(yellow_closed, connectivity=8)
    best_ylid = None
    best_ydist = 1e9
    for lid in range(1, yn):
        if yst[lid, cv2.CC_STAT_AREA] < 1500:
            continue
        cx, cy = float(ycent[lid][0]), float(ycent[lid][1])
        d = math.hypot(cx - marker_pt[0], cy - marker_pt[1])
        if d < best_ydist:
            best_ydist = d
            best_ylid = lid
    if best_ylid is None:
        raise RuntimeError(f"No yellow roof component near {marker_txt!r} on page {patch_spec['page']}")

    roof_comp = (ylbl == best_ylid).astype(np.uint8) * 255
    rx0 = int(yst[best_ylid, cv2.CC_STAT_LEFT])
    ry0 = int(yst[best_ylid, cv2.CC_STAT_TOP])
    rx1 = rx0 + int(yst[best_ylid, cv2.CC_STAT_WIDTH])
    ry1 = ry0 + int(yst[best_ylid, cv2.CC_STAT_HEIGHT])
    roof_cx, roof_cy = float(ycent[best_ylid][0]), float(ycent[best_ylid][1])

    # 3. Compute exact (pdx, pdy) mapping source page -> variant_canvas
    anchor_units: list[int] = patch_spec["anchorUnits"]
    base_wall = cv2.dilate(wall_ink(variant_canvas), np.ones((3, 3), np.uint8))
    src_wall = cv2.dilate(wall_ink(raw_rgb), np.ones((3, 3), np.uint8))

    if anchor_units:
        # Find the occurrence of each anchor unit closest to the yellow roof center
        pairs = []
        for au in anchor_units:
            cands = []
            for b in pg.get_text("dict")["blocks"]:
                for ln in b.get("lines", []):
                    for sp in ln.get("spans", []):
                        t = sp["text"].strip()
                        if t == str(au) and sp["size"] >= 10.0 and sp["font"] != "Inter-Regular":
                            bb = sp["bbox"]
                            cx = (bb[0] + bb[2]) / 2 * scale
                            cy = (bb[1] + bb[3]) / 2 * scale
                            cands.append((math.hypot(cx - roof_cx, cy - roof_cy), cx, cy))
            if not cands:
                continue
            cands.sort(key=lambda x: x[0])
            _, sx, sy = cands[0]
            bx, by = base_units[au]["labelPoint"]
            pairs.append((bx - sx, by - sy, sx, sy))
        if not pairs:
            raise RuntimeError(f"Could not find anchor units {anchor_units} on page {patch_spec['page']}")
        pdx = int(round(float(np.median([p[0] for p in pairs]))))
        pdy = int(round(float(np.median([p[1] for p in pairs]))))
        # Refine slightly around first anchor
        _, _, ax, ay = pairs[0]
        rdx, rdy, corr = refine_around_point(base_wall, src_wall, ax, ay, pdx, pdy, radius=110, search_r=22)
        if corr >= 0.45:
            pdx, pdy = rdx, rdy
    else:
        # Long Fung D 33/F left wing (replaces 11 & 12): match W.M.C. label just above-left of the roof
        # against the Main Building's W.M.C. above-left of Unit 12!
        replaces_pts = np.vstack([np.array(base_units[u]["points"], dtype=np.int32) for u in patch_spec["replaces"]])
        target_x0 = int(replaces_pts[:, 0].min())
        target_y0 = int(replaces_pts[:, 1].min())
        wmc_cands = []
        for b in pg.get_text("dict")["blocks"]:
            for ln in b.get("lines", []):
                txt = "".join(sp["text"] for sp in ln["spans"]).strip()
                if txt == "W.M.C.":
                    bb = ln["bbox"]
                    wx = (bb[0] + bb[2]) / 2 * scale
                    wy = (bb[1] + bb[3]) / 2 * scale
                    wmc_cands.append((wx, wy))
        # Source W.M.C. closest to top-left of roof_comp (rx0, ry0)
        src_wmc = min(wmc_cands, key=lambda p: math.hypot(p[0] - rx0, p[1] - ry0))
        # Main W.M.C. closest to (rx0_main, ry0_main) -> find via Main page U12 delta or match against variant_canvas W.M.C.
        # Even simpler: on page 42, Main U12 is at base_units[12]["labelPoint"], while Main p.42 U12 is closest to Main W.M.C.!
        u12_cands = []
        for b in pg.get_text("dict")["blocks"]:
            for ln in b.get("lines", []):
                for sp in ln.get("spans", []):
                    if sp["text"].strip() == "12" and sp["size"] >= 10.0 and sp["font"] != "Inter-Regular":
                        bb = sp["bbox"]
                        u12_cands.append(((bb[0] + bb[2]) / 2 * scale, (bb[1] + bb[3]) / 2 * scale))
        # Main U12 on p.42 is the one whose relative offset to base_units[12] also brings W.M.C. to target_x0..target_y0
        # Actually, Main U12 is the topmost/largest U12 (not the 10/18/F inset), or simply the one closest to any W.M.C. within 250px!
        main_wmc = min(
            wmc_cands,
            key=lambda wpt: min(
                math.hypot(wpt[0] - u12[0], wpt[1] - u12[1])
                for u12 in u12_cands
            )
            if wpt[1] < ry0 - 100
            else 1e9,
        )
        # Main U12 on p.42 is BELOW main_wmc (above it at y=972 is the 10/18/F small inset!)
        main_u12_p42 = min(
            [u12 for u12 in u12_cands if u12[1] > main_wmc[1]],
            key=lambda u12: math.hypot(u12[0] - main_wmc[0], u12[1] - main_wmc[1]),
        )
        # Offset from p.42 Main coords to variant_canvas coords
        p42_to_canvas_x = base_units[12]["labelPoint"][0] - main_u12_p42[0]
        p42_to_canvas_y = base_units[12]["labelPoint"][1] - main_u12_p42[1]
        target_wmc_x = main_wmc[0] + p42_to_canvas_x
        target_wmc_y = main_wmc[1] + p42_to_canvas_y
        pdx = int(round(target_wmc_x - src_wmc[0]))
        pdy = int(round(target_wmc_y - src_wmc[1]))
        # Refine slightly around the shared top corridor black wall
        rdx, rdy, corr = refine_around_point(base_wall, src_wall, src_wmc[0] + 180, src_wmc[1] + 10, pdx, pdy, radius=140, search_r=20)
        if corr >= 0.45:
            pdx, pdy = rdx, rdy

    # 4. Erase removed units on variant_canvas while protecting all kept units' polygons
    vh, vw = variant_canvas.shape[:2]
    replaces_mask = np.zeros((vh, vw), dtype=np.uint8)
    for ru in patch_spec["replaces"]:
        pts = np.array(base_units[ru]["points"], dtype=np.int32)
        cv2.fillPoly(replaces_mask, [pts], 255)
    replaces_zone = cv2.dilate(replaces_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (44, 44)))

    kept_mask = np.zeros((vh, vw), dtype=np.uint8)
    removed_set = set(all_removed_units)
    for u, uinfo in base_units.items():
        if u not in removed_set:
            pts = np.array(uinfo["points"], dtype=np.int32)
            cv2.fillPoly(kept_mask, [pts], 255)
    kept_protected = cv2.dilate(kept_mask, np.ones((7, 7), np.uint8))

    clear_mask = (replaces_zone > 0) & (kept_protected == 0)
    variant_canvas[clear_mask] = 255

    # 5. Extract roof patch (yellow roof + surrounding perimeter walls + roof label, excluding PART PLAN captions)
    src_patch_clean = raw_rgb.copy()
    for b in pg.get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            txt = "".join(sp["text"] for sp in ln["spans"]).strip()
            if "PART PLAN" in txt.upper() or "部分平面圖" in txt:
                x0, y0, x1, y1 = [int(v * scale) for v in ln["bbox"]]
                src_patch_clean[max(0, y0 - 6) : min(ph, y1 + 6), max(0, x0 - 6) : min(pw, x1 + 6)] = 255

    patch_region = cv2.dilate(roof_comp, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (36, 36)))
    # Copy patch pixels inside patch_region & outside kept_protected onto variant_canvas
    py_idx, px_idx = np.where(patch_region > 0)
    vy = py_idx + pdy
    vx = px_idx + pdx
    valid = (vy >= 0) & (vy < vh) & (vx >= 0) & (vx < vw)
    py_idx, px_idx, vy, vx = py_idx[valid], px_idx[valid], vy[valid], vx[valid]

    not_kept = kept_protected[vy, vx] == 0
    py_idx, px_idx, vy, vx = py_idx[not_kept], px_idx[not_kept], vy[not_kept], vx[not_kept]

    patch_pixels = src_patch_clean[py_idx, px_idx]
    non_white = (patch_pixels < 248).any(axis=1)
    variant_canvas[vy[non_white], vx[non_white]] = patch_pixels[non_white]


def build_floor_variants(
    doc: pymupdf.Document,
    slug: str,
    block: str,
    base_canvas_full: np.ndarray,
    base_units_full: dict[int, dict],
    downscale: float,
    dpi: int,
) -> list[dict]:
    """Generate floor-band specific PNG variants for stepped-back upper floors."""
    specs = FLOOR_VARIANTS_SPEC.get((slug, block), [])
    if not specs:
        return []

    out_variants = []
    cw = round(base_canvas_full.shape[1] * downscale) if downscale < 1.0 else base_canvas_full.shape[1]
    ch = round(base_canvas_full.shape[0] * downscale) if downscale < 1.0 else base_canvas_full.shape[0]

    for spec in specs:
        v_canvas = base_canvas_full.copy()
        for patch_spec in spec["patches"]:
            apply_roof_patch(
                doc,
                v_canvas,
                base_units_full,
                patch_spec,
                spec["removedUnits"],
                dpi,
            )
        if downscale < 1.0:
            v_canvas = cv2.resize(v_canvas, (cw, ch), interpolation=cv2.INTER_AREA)

        filename = f"block-{block.lower()}-{spec['suffix']}.png"
        out_png = FLOORPLANS_DIR / slug / filename
        cv2.imwrite(
            str(out_png),
            cv2.cvtColor(v_canvas, cv2.COLOR_RGB2BGR),
            [cv2.IMWRITE_PNG_COMPRESSION, 9],
        )
        out_variants.append(
            {
                "minFloor": spec["minFloor"],
                "maxFloor": spec["maxFloor"],
                "kind": spec.get("kind", "roof"),
                "label": spec["label"],
                "image": f"floorplans/{slug}/{filename}",
                "removedUnits": spec["removedUnits"],
            }
        )
        print(f"[{slug} {block}] Generated floor variant {spec['suffix']} -> {out_png.name}")

    return out_variants


def extract_floor_band_canvas(
    doc: pymupdf.Document,
    slug: str,
    estate_name: str,
    block: str,
    page_nums: list[int],
    expected_units: set[int],
    dpi: int,
    max_dim: int,
    view_note_source: str,
) -> tuple[np.ndarray, np.ndarray, dict[int, dict], dict[str, dict], int, int, int, float]:
    """Extract, stitch, crop, and normalize a single- or two-page floorplan band."""
    scale = dpi / 72.0
    per_page = []
    for pno in page_nums:
        rgb, matched, compass, anchors, podium_mask = extract_page_candidates(
            doc[pno - 1], expected_units, dpi
        )
        per_page.append(
            {
                "pno": pno,
                "rgb": rgb,
                "matched": matched,
                "compass": compass,
                "anchors": anchors,
                "podium_mask": podium_mask,
            }
        )

    # Assign each unit to the single page preferring main footprint, then largest area
    best_owner: dict[int, tuple[int, dict]] = {}
    for p_idx, pdata in enumerate(per_page):
        for u, info in pdata["matched"].items():
            cand_rank = (info["in_main"], info["area"])
            if u not in best_owner or cand_rank > (best_owner[u][1]["in_main"], best_owner[u][1]["area"]):
                best_owner[u] = (p_idx, info)

    missing = sorted(expected_units - set(best_owner.keys()))
    if missing:
        raise RuntimeError(f"[{slug} {block}] Missing polygons for units on pages {page_nums}: {missing}")

    compass_candidates = [p["compass"] for p in per_page if p["compass"] is not None]
    compass_angle = compass_candidates[0] if compass_candidates else 0

    if len(per_page) == 1:
        pdata = per_page[0]
        rgb = pdata["rgb"]
        podium_mask = pdata["podium_mask"]
        h, w = rgb.shape[:2]
        owned = {u: info for u, (_, info) in best_owner.items()}
        all_pts = np.vstack([np.array(info["poly"], dtype=np.int32) for info in owned.values()])
        pad = int(38 * scale)
        x0 = int(all_pts[:, 0].min()) - pad
        y0 = int(all_pts[:, 1].min()) - pad
        x1 = int(all_pts[:, 0].max()) + pad
        y1 = int(all_pts[:, 1].max()) + pad
        pys, pxs = np.where(podium_mask > 0)
        if len(pxs) > 0:
            ppad = int(22 * scale)
            x0 = min(x0, int(pxs.min()) - ppad)
            y0 = min(y0, int(pys.min()) - ppad)
            x1 = max(x1, int(pxs.max()) + ppad)
            y1 = max(y1, int(pys.max()) + ppad)
        x0, y0 = max(0, x0), max(0, y0)
        x1, y1 = min(w, x1), min(h, y1)
        canvas = rgb[y0:y1, x0:x1].copy()
        final_units_raw = {
            u: {
                "points": [[int(px - x0), int(py - y0)] for px, py in info["poly"]],
                "labelPoint": [int(info["labelPoint"][0] - x0), int(info["labelPoint"][1] - y0)],
            }
            for u, info in owned.items()
        }
        a_lobby = pdata["anchors"]["lobby"]
        a_lifts = pdata["anchors"]["lifts"]
        if a_lobby is not None:
            lobby_pt: tuple[float, float] | None = (a_lobby[0] - x0, a_lobby[1] - y0)
        elif a_lifts:
            lobby_pt = (
                float(np.mean([p[0] for p in a_lifts])) - x0,
                float(np.mean([p[1] for p in a_lifts])) - y0,
            )
        else:
            lobby_pt = None
    elif len(per_page) == 2:
        p1_owned = {u: info for u, (owner_idx, info) in best_owner.items() if owner_idx == 0}
        p2_owned = {u: info for u, (owner_idx, info) in best_owner.items() if owner_idx == 1}
        canvas, final_units_raw, lobby_pt = stitch_two_pages(
            per_page[0], per_page[1], p1_owned, p2_owned, slug, block, dpi
        )
    else:
        raise RuntimeError(f"[{slug} {block}] Unexpected page count {len(per_page)}")

    orient_map = detect_unit_orientations(canvas, final_units_raw, compass_angle, lobby_pt)

    ch, cw = canvas.shape[:2]
    downscale = 1.0
    if max(cw, ch) > max_dim:
        downscale = max_dim / max(cw, ch)
        new_w = round(cw * downscale)
        new_h = round(ch * downscale)
        resized = cv2.resize(canvas, (new_w, new_h), interpolation=cv2.INTER_AREA)
        cw, ch = new_w, new_h
    else:
        resized = canvas

    units_out: dict[str, dict] = {}
    for u in sorted(final_units_raw.keys()):
        raw = final_units_raw[u]
        pts = [
            [max(0, min(cw, round(px * downscale))), max(0, min(ch, round(py * downscale)))]
            for px, py in raw["points"]
        ]
        lx = max(0, min(cw, round(raw["labelPoint"][0] * downscale)))
        ly = max(0, min(ch, round(raw["labelPoint"][1] * downscale)))
        pos_dir, win_dir = orient_map[u]
        units_out[str(u)] = {
            "points": pts,
            "labelPoint": [lx, ly],
            "positionDir": pos_dir,
            "windowDir": win_dir,
            "orientation": f"窗向{win_dir} · 大廈{pos_dir}面",
            "viewNote": f"{estate_name}官方售樓說明書{view_note_source}（可於 tools/floorplan-annotator.html 微調景觀備註）",
        }

    return canvas, resized, final_units_raw, units_out, cw, ch, compass_angle, downscale


def process_block(
    doc: pymupdf.Document,
    slug: str,
    estate_name: str,
    block: str,
    page_nums: list[int],
    expected_units: set[int],
    dpi: int,
    max_dim: int,
) -> dict:
    canvas, resized, final_units_raw, units_out, cw, ch, compass_angle, downscale = extract_floor_band_canvas(
        doc,
        slug,
        estate_name,
        block,
        page_nums,
        expected_units,
        dpi,
        max_dim,
        "標準層平面圖",
    )

    floor_variants = build_floor_variants(
        doc, slug, block, canvas, final_units_raw, downscale, dpi
    )

    for spec in FLOOR_BAND_PAGES.get((slug, block), []):
        _, v_resized, _, v_units_out, v_cw, v_ch, v_compass, _ = extract_floor_band_canvas(
            doc,
            slug,
            estate_name,
            block,
            spec["pages"],
            expected_units,
            dpi,
            max_dim,
            f" {spec['label']}",
        )
        v_filename = f"block-{block.lower()}-{spec['suffix']}.png"
        v_out_png = FLOORPLANS_DIR / slug / v_filename
        v_out_png.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(
            str(v_out_png),
            cv2.cvtColor(v_resized, cv2.COLOR_RGB2BGR),
            [cv2.IMWRITE_PNG_COMPRESSION, 9],
        )
        floor_variants.append(
            {
                "minFloor": spec["minFloor"],
                "maxFloor": spec["maxFloor"],
                "kind": spec["kind"],
                "label": spec["label"],
                "image": f"floorplans/{slug}/{v_filename}",
                "width": v_cw,
                "height": v_ch,
                "compassAngle": v_compass,
                "removedUnits": [],
                "units": v_units_out,
            }
        )
        print(
            f"[{slug} {block}] Generated standalone floor band {spec['suffix']} -> {v_out_png.name} "
            f"({v_cw}x{v_ch}px, N={v_compass}°)"
        )

    floor_variants.sort(key=lambda v: (v["minFloor"], v["maxFloor"]))

    filename = f"block-{block.lower()}.png"
    out_png = FLOORPLANS_DIR / slug / filename
    out_png.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(
        str(out_png),
        cv2.cvtColor(resized, cv2.COLOR_RGB2BGR),
        [cv2.IMWRITE_PNG_COMPRESSION, 9],
    )

    block_cfg: dict = {
        "image": f"floorplans/{slug}/{filename}",
        "width": cw,
        "height": ch,
        "compassAngle": compass_angle,
        "units": units_out,
    }
    if floor_variants:
        block_cfg["floorVariants"] = floor_variants
    return block_cfg


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--estate", help="Single estate slug (default: all 5 estates)")
    parser.add_argument(
        "--pdf-dir",
        type=Path,
        default=None,
        help="Optional directory containing cached brochure_<slug>.pdf files",
    )
    parser.add_argument("--dpi", type=int, default=150)
    parser.add_argument("--max-dim", type=int, default=1800)
    args = parser.parse_args()

    cache_dir = args.pdf_dir or (ROOT / ".cache" / "brochures")
    targets = [get_estate(args.estate)] if args.estate else ESTATES

    for estate in targets:
        slug = estate["slug"]
        units_json = json.loads((DATA_ESTATES_DIR / slug / "units.json").read_text(encoding="utf-8"))
        pdf_path = resolve_brochure_path(estate, args.pdf_dir, cache_dir)
        doc = pymupdf.open(pdf_path)

        coords_payload: dict = {
            "isPlaceholder": False,
            "note": f"已從 {estate['name']} 官方售樓說明書自動裁切並對齊拼接標準層平面圖及擷取 SVG 多邊形座標。",
            "blocks": {},
        }

        for block in estate["blocks"]:
            expected_units = set(units_json["blocks"][block]["unitNumbers"])
            pnos = TYPICAL_PAGES[slug][block]
            blk_cfg = process_block(
                doc,
                slug,
                estate["name"],
                block,
                pnos,
                expected_units,
                args.dpi,
                args.max_dim,
            )
            coords_payload["blocks"][block] = blk_cfg
            print(
                f"[{slug} {block}] {len(blk_cfg['units'])}/{len(expected_units)} units | "
                f"{blk_cfg['width']}x{blk_cfg['height']}px | N={blk_cfg['compassAngle']}°"
            )

        coords_path = DATA_ESTATES_DIR / slug / "floorplan_coords.json"
        coords_path.write_text(
            json.dumps(coords_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        print(f"[{slug}] Saved {coords_path}")


if __name__ == "__main__":
    main()
