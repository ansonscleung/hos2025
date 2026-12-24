"""Extract architectural flat polygons from all 32 HKHS brochure floorplan images.

Replaces placeholder 72x64 boxes in:
  - public/data/estates/hemma-sky/floorplan_coords.json
  - public/data/estates/hemma-sapphire/floorplan_coords.json

Uses structural party-wall detection, flat tint classification, and multi-source
seeded region growing on a 2x downsampled grid, followed by shapely polygonization
and exterior window-point projection.
"""

from __future__ import annotations

import argparse
import heapq
import json
import math
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
DATA_ESTATES = ROOT / "public" / "data" / "estates"
PUBLIC_DIR = ROOT / "public"


def binary_dilate(mask: np.ndarray, radius: int) -> np.ndarray:
    out = mask.copy()
    for _ in range(radius):
        p = np.pad(out, 1, mode="constant", constant_values=False)
        out = (
            p[1:-1, 1:-1]
            | p[:-2, 1:-1]
            | p[2:, 1:-1]
            | p[1:-1, :-2]
            | p[1:-1, 2:]
            | p[:-2, :-2]
            | p[:-2, 2:]
            | p[2:, :-2]
            | p[2:, 2:]
        )
    return out


def binary_erode(mask: np.ndarray, radius: int) -> np.ndarray:
    return ~binary_dilate(~mask, radius)


def mask_to_polygon(mask: np.ndarray, scale: int, simplify_tol: float) -> Polygon | None:
    ys, xs = np.where(mask)
    if len(xs) == 0:
        return None
    rects = []
    for y in np.unique(ys):
        row = xs[ys == y]
        if len(row) == 0:
            continue
        # Group contiguous horizontal runs
        splits = np.where(np.diff(row) > 1)[0] + 1
        for seg in np.split(row, splits):
            rects.append(box(int(seg[0]) * scale, int(y) * scale, (int(seg[-1]) + 1) * scale, (int(y) + 1) * scale))
    geom = unary_union(rects)
    if isinstance(geom, MultiPolygon):
        geom = max(geom.geoms, key=lambda g: g.area)
    if not isinstance(geom, Polygon) or geom.is_empty:
        return None
    poly = Polygon(geom.exterior).simplify(simplify_tol, preserve_topology=True)
    if isinstance(poly, MultiPolygon):
        poly = max(poly.geoms, key=lambda g: g.area)
    return poly if isinstance(poly, Polygon) and not poly.is_empty else None


def classify_unit_tint_local(
    label_pt: tuple[int, int],
    passable: np.ndarray,
    blue_1: np.ndarray,
    blue_2: np.ndarray,
    scale: int,
) -> int:
    """Classify flat tint via a bounded BFS that never crosses structural walls."""
    seed = find_seed_pixel(label_pt, passable, blue_1 | blue_2, scale)
    if seed is None:
        return 1
    h, w = passable.shape
    sy, sx = seed
    q = deque([(sy, sx)])
    seen = {(sy, sx)}
    c1 = 0
    c2 = 0
    while q and len(seen) < 900:
        cy, cx = q.popleft()
        if blue_2[cy, cx]:
            c2 += 1
        elif blue_1[cy, cx]:
            c1 += 1
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and (ny, nx) not in seen and passable[ny, nx]:
                if abs(ny - sy) <= 32 and abs(nx - sx) <= 32:
                    seen.add((ny, nx))
                    q.append((ny, nx))
    return 2 if c2 > c1 else 1


def find_seed_pixel(
    label_pt: tuple[int, int],
    allowed: np.ndarray,
    preferred: np.ndarray,
    scale: int,
) -> tuple[int, int] | None:
    h, w = allowed.shape
    sx = max(0, min(w - 1, round(label_pt[0] / scale)))
    sy = max(0, min(h - 1, round(label_pt[1] / scale)))
    if preferred[sy, sx]:
        return (sy, sx)
    for max_r in (8, 18, 30):
        best = None
        best_d2 = 10**9
        y0, y1 = max(0, sy - max_r), min(h, sy + max_r + 1)
        x0, x1 = max(0, sx - max_r), min(w, sx + max_r + 1)
        ys, xs = np.where(preferred[y0:y1, x0:x1])
        if len(ys) == 0:
            ys, xs = np.where(allowed[y0:y1, x0:x1])
        for dy, dx in zip(ys, xs):
            py, px = y0 + int(dy), x0 + int(dx)
            d2 = (py - sy) ** 2 + (px - sx) ** 2
            if d2 < best_d2:
                best_d2 = d2
                best = (py, px)
        if best is not None:
            return best
    return None


def extract_floorplan_polygons(
    img_path: Path,
    units: dict[str, dict],
    area_by_unit: dict[int, float],
) -> dict[str, Polygon]:
    scale = 2
    rgb_full = np.array(Image.open(img_path).convert("RGB"))
    fh, fw, _ = rgb_full.shape
    r_f = rgb_full[:, :, 0].astype(np.int16)
    g_f = rgb_full[:, :, 1].astype(np.int16)
    b_f = rgb_full[:, :, 2].astype(np.int16)

    # Structural walls (party walls & corridor walls are ~200-300mm = 6-11px thick);
    # interior partitions (75-100mm = 2-3px) are excluded so rooms within a flat merge cleanly.
    dark_full = (np.maximum(np.maximum(r_f, g_f), b_f) < 105) & (np.abs(r_f - b_f) < 35)
    dark_u8 = dark_full.astype(np.uint8)
    # Fast 5x5 box sum via integral image
    cs = np.pad(dark_u8, ((1, 0), (1, 0)), mode="constant").cumsum(axis=0).cumsum(axis=1)
    p = np.pad(cs, 2, mode="edge")
    dark_5x5 = p[5:, 5:] - p[:-5, 5:] - p[5:, :-5] + p[:-5, :-5]
    thick_wall_full = dark_5x5[:fh, :fw] >= 20

    # Downsample by 2x
    dh, dw = fh // scale, fw // scale
    rgb = rgb_full[: dh * scale, : dw * scale].reshape(dh, scale, dw, scale, 3).mean(axis=(1, 3))
    thick_wall = (
        thick_wall_full[: dh * scale, : dw * scale]
        .reshape(dh, scale, dw, scale)
        .any(axis=(1, 3))
    )

    # Full-res blue tint masks (avoiding averaging blur at boundaries)
    blue_1_full = (b_f > 180) & (r_f > 170) & ((b_f - r_f) >= 5) & ((b_f - r_f) <= 21) & ((r_f - g_f) < 14)
    blue_2_full = (b_f > 180) & (r_f > 165) & ((b_f - r_f) > 21) & ((r_f - g_f) < 14)
    # Use majority vote (mean >= 0.5) and strip 1px anti-aliased blue_1 fringes around blue_2
    blue_1 = blue_1_full[: dh * scale, : dw * scale].reshape(dh, scale, dw, scale).mean(axis=(1, 3)) >= 0.5
    blue_2 = blue_2_full[: dh * scale, : dw * scale].reshape(dh, scale, dw, scale).mean(axis=(1, 3)) >= 0.5
    blue_1 = blue_1 & (~binary_dilate(blue_2, 1))

    # White background / corridor mask (pure white, not shaded blue)
    white_full = (np.minimum(np.minimum(r_f, g_f), b_f) > 246) & ((b_f - r_f) <= 4) & ((r_f - b_f) <= 4)
    white = white_full[: dh * scale, : dw * scale].reshape(dh, scale, dw, scale).all(axis=(1, 3))

    # Exterior + large corridor regions: flood-fill strictly through pure white (never red dimension lines!)
    exterior = np.zeros((dh, dw), dtype=bool)
    visited = np.zeros((dh, dw), dtype=bool)
    white_passable = white & (~thick_wall) & (~blue_1) & (~blue_2)
    for y in range(dh):
        for x in range(dw):
            if not white_passable[y, x] or visited[y, x]:
                continue
            comp = []
            q = deque([(y, x)])
            visited[y, x] = True
            touches_border = y == 0 or y == dh - 1 or x == 0 or x == dw - 1
            while q:
                cy, cx = q.popleft()
                comp.append((cy, cx))
                if cy == 0 or cy == dh - 1 or cx == 0 or cx == dw - 1:
                    touches_border = True
                for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                    if 0 <= ny < dh and 0 <= nx < dw and not visited[ny, nx] and white_passable[ny, nx]:
                        visited[ny, nx] = True
                        q.append((ny, nx))
            # White components >= 90 downsampled px (~360 full px) are exterior, lifts, stairs or corridors
            if touches_border or len(comp) >= 90:
                for cy, cx in comp:
                    exterior[cy, cx] = True

    # Determine each unit's tint class without crossing thick_wall
    unit_list = sorted(units.items(), key=lambda kv: int(kv[0]))
    room_passable = (~thick_wall) & (~exterior)
    unit_class: dict[str, int] = {}
    for k, u in unit_list:
        unit_class[k] = classify_unit_tint_local(
            tuple(u["labelPoint"]), room_passable, blue_1, blue_2, scale
        )

    # Multi-source Dijkstra per tint class (plus interior fixtures/walls inside the unit)
    # A unit of class c can traverse pixels that are NOT thick_wall, NOT exterior, and NOT opposite blue class.
    key_to_idx = {k: idx for idx, (k, _) in enumerate(unit_list)}
    # Keep non-blue traversal strictly within 4 downsampled px (8 full px) of own blue tint
    near_blue = {1: binary_dilate(blue_1, 4), 2: binary_dilate(blue_2, 4)}

    def run_growth(seed_overrides: dict[str, tuple[int, int]]) -> tuple[np.ndarray, dict[str, Polygon]]:
        owner = np.full((dh, dw), -1, dtype=np.int16)
        dist_map = np.full((dh, dw), 10**6, dtype=np.int32)
        q: list[tuple[int, int, int, int]] = []

        for k, u in unit_list:
            idx = key_to_idx[k]
            cls = unit_class[k]
            pref = blue_1 if cls == 1 else blue_2
            allowed = (~thick_wall) & (~exterior) & (~(blue_2 if cls == 1 else blue_1))
            seed = seed_overrides.get(k) or find_seed_pixel(tuple(u["labelPoint"]), allowed, pref, scale)
            if seed is None:
                continue
            sy, sx = seed
            owner[sy, sx] = idx
            dist_map[sy, sx] = 0
            heapq.heappush(q, (0, idx, sy, sx))

        while q:
            d, idx, cy, cx = heapq.heappop(q)
            if d > dist_map[cy, cx]:
                continue
            k = unit_list[idx][0]
            cls = unit_class[k]
            opp_blue = blue_2 if cls == 1 else blue_1
            own_blue = blue_1 if cls == 1 else blue_2
            near_own = near_blue[cls]
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                if not (0 <= ny < dh and 0 <= nx < dw):
                    continue
                if thick_wall[ny, nx] or exterior[ny, nx] or opp_blue[ny, nx] or not near_own[ny, nx]:
                    continue
                # Cost 1 through own blue tint, cost 4 through interior partition/white fixture
                step = 1 if own_blue[ny, nx] else 4
                nd = d + step
                if nd < dist_map[ny, nx]:
                    if nd > 900:
                        continue
                    dist_map[ny, nx] = nd
                    owner[ny, nx] = idx
                    heapq.heappush(q, (nd, idx, ny, nx))

        polys_out: dict[str, Polygon] = {}
        for k, u in unit_list:
            idx = key_to_idx[k]
            umask = owner == idx
            # Fill small holes inside unit (e.g. thick column or 1px wall gaps) by closing 2px while respecting other owners
            closed = binary_erode(binary_dilate(umask, 2), 2)
            umask = umask | (closed & (owner == -1) & (~exterior))
            poly = mask_to_polygon(umask, scale=scale, simplify_tol=3.0)
            if poly is None:
                poly = Polygon(u["points"])
            polys_out[k] = poly
        return owner, polys_out

    owner, raw_polys = run_growth({})

    # Fallback recovery: if an initial labelPoint landed on a wall edge next to a neighbour unit,
    # recover the nearest large unclaimed blue component within 45 downsampled px.
    if area_by_unit:
        ratios_pass1 = [
            raw_polys[k].area / (area_by_unit[int(k)] / 10.7639)
            for k in raw_polys
            if area_by_unit.get(int(k))
        ]
        if ratios_pass1:
            med_pass1 = float(np.median(ratios_pass1))
            undersized = [
                (k, u)
                for k, u in unit_list
                if area_by_unit.get(int(k))
                and raw_polys[k].area < med_pass1 * (area_by_unit[int(k)] / 10.7639) * 0.55
            ]
            if undersized:
                unclaimed = (owner == -1) & (~thick_wall) & (~exterior) & (blue_1 | blue_2)
                vis_un = np.zeros((dh, dw), dtype=bool)
                comps: list[list[tuple[int, int]]] = []
                for uy in range(dh):
                    for ux in range(dw):
                        if not unclaimed[uy, ux] or vis_un[uy, ux]:
                            continue
                        comp: list[tuple[int, int]] = []
                        cq = deque([(uy, ux)])
                        vis_un[uy, ux] = True
                        while cq:
                            cy, cx = cq.popleft()
                            comp.append((cy, cx))
                            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                                if 0 <= ny < dh and 0 <= nx < dw and not vis_un[ny, nx] and unclaimed[ny, nx]:
                                    vis_un[ny, nx] = True
                                    cq.append((ny, nx))
                        if len(comp) >= 150:
                            comps.append(comp)
                seed_overrides: dict[str, tuple[int, int]] = {}
                for k, u in undersized:
                    lsx = round(u["labelPoint"][0] / scale)
                    lsy = round(u["labelPoint"][1] / scale)
                    near_comps = [
                        comp
                        for comp in comps
                        if any((py - lsy) ** 2 + (px - lsx) ** 2 <= 45**2 for py, px in comp)
                    ]
                    if not near_comps:
                        continue
                    best_comp = max(near_comps, key=len)
                    c1 = sum(1 for py, px in best_comp if blue_1[py, px])
                    c2 = sum(1 for py, px in best_comp if blue_2[py, px])
                    new_cls = 2 if c2 > c1 else 1
                    unit_class[k] = new_cls
                    target_mask = blue_2 if new_cls == 2 else blue_1
                    my = sum(py for py, _ in best_comp) / len(best_comp)
                    mx = sum(px for _, px in best_comp) / len(best_comp)
                    pts_cls = [(py, px) for py, px in best_comp if target_mask[py, px]] or best_comp
                    seed_overrides[k] = min(pts_cls, key=lambda pt: (pt[0] - my) ** 2 + (pt[1] - mx) ** 2)
                if seed_overrides:
                    owner, raw_polys = run_growth(seed_overrides)

    # Enforce strict pairwise non-overlap (larger area unit or earlier? Actually clip minor border overlap)
    cleaned: dict[str, Polygon] = {}
    accum = None
    for k, _ in sorted(unit_list, key=lambda kv: raw_polys[kv[0]].area):
        p = raw_polys[k]
        if accum is not None and p.intersects(accum):
            diff = p.difference(accum)
            if isinstance(diff, MultiPolygon):
                diff = max(diff.geoms, key=lambda g: g.area)
            if isinstance(diff, Polygon) and not diff.is_empty and diff.area > 100:
                p = diff
        p = p.simplify(3.0, preserve_topology=True)
        if isinstance(p, MultiPolygon):
            p = max(p.geoms, key=lambda g: g.area)
        cleaned[k] = p
        accum = p if accum is None else accum.union(p)

    # Sanity check against official saleable area
    ratios = []
    for k, p in cleaned.items():
        sqft = area_by_unit.get(int(k))
        if sqft:
            ratios.append(p.area / (sqft / 10.7639))
    med_ratio = float(np.median(ratios)) if ratios else 1000.0
    for k, p in cleaned.items():
        sqft = area_by_unit.get(int(k))
        if sqft:
            r = p.area / (sqft / 10.7639)
            if r < med_ratio * 0.55 or r > med_ratio * 1.45:
                print(
                    f"  [WARN] {img_path.name} unit {chr(64 + int(k))}: "
                    f"px/m={math.sqrt(r):.1f} vs median {math.sqrt(med_ratio):.1f} ({sqft} sqft)"
                )

    return cleaned


def ray_window_point(poly: Polygon, label_pt: list[float], dx: float, dy: float, fallback: list[int]) -> list[int]:
    ray = LineString([label_pt, [label_pt[0] + dx * 600, label_pt[1] + dy * 600]])
    inter = poly.exterior.intersection(ray)
    pts = []
    if inter.geom_type == "Point":
        pts = [(inter.x, inter.y)]
    elif inter.geom_type == "MultiPoint":
        pts = [(g.x, g.y) for g in inter.geoms]
    elif hasattr(inter, "geoms"):
        for g in inter.geoms:
            if hasattr(g, "x"):
                pts.append((g.x, g.y))
    if not pts:
        return fallback
    # Choose the farthest intersection along the outward ray (outer window wall, not inner wall)
    best = max(pts, key=lambda p: (p[0] - label_pt[0]) * dx + (p[1] - label_pt[1]) * dy)
    return [round(best[0]), round(best[1])]


def render_qa_overlay(img_path: Path, units: dict[str, dict], out_path: Path) -> None:
    im = Image.open(img_path).convert("RGBA")
    overlay = Image.new("RGBA", im.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    palette = [
        (16, 185, 129, 75),
        (59, 130, 246, 75),
        (245, 158, 11, 75),
        (236, 72, 153, 75),
        (139, 92, 246, 75),
    ]
    for idx, (k, u) in enumerate(sorted(units.items(), key=lambda kv: int(kv[0]))):
        pts = [tuple(p) for p in u["points"]]
        col = palette[idx % len(palette)]
        draw.polygon(pts, fill=col, outline=(15, 23, 42, 220), width=3)
        lx, ly = u["labelPoint"]
        draw.ellipse((lx - 8, ly - 8, lx + 8, ly + 8), fill=(220, 38, 38, 230))
        if "windowPoint" in u:
            wx, wy = u["windowPoint"]
            draw.line((lx, ly, wx, wy), fill=(29, 78, 216, 240), width=4)
            draw.ellipse((wx - 6, wy - 6, wx + 6, wy + 6), fill=(29, 78, 216, 255))
    combined = Image.alpha_composite(im, overlay).convert("RGB")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    combined.save(out_path)


def process_estate(slug: str, qa_dir: Path | None) -> None:
    fp_path = DATA_ESTATES / slug / "floorplan_coords.json"
    units_path = DATA_ESTATES / slug / "units.json"
    fp_data = json.loads(fp_path.read_text(encoding="utf-8"))
    units_data = json.loads(units_path.read_text(encoding="utf-8"))

    # Map (block, floor_or_typical, unit_num) -> areaSqft
    area_lookup: dict[tuple[str, int], float] = {}
    for row in units_data["units"]:
        area_lookup[(row["block"], row["unit"])] = row["areaSqft"]

    for block, cfg in fp_data["blocks"].items():
        block_areas = {u: a for (b, u), a in area_lookup.items() if b == block}

        def apply_to_sheet(image_rel: str, unit_dict: dict[str, dict], compass_deg: float) -> None:
            img_path = PUBLIC_DIR / image_rel
            polys = extract_floorplan_polygons(img_path, unit_dict, block_areas)
            for k, u in unit_dict.items():
                poly = polys[k]
                coords = [[round(x), round(y)] for x, y in list(poly.exterior.coords)[:-1]]
                u["points"] = coords
                lx, ly = u["labelPoint"]
                if not poly.contains(Point(lx, ly)):
                    rp = poly.representative_point()
                    u["labelPoint"] = [round(rp.x), round(rp.y)]
                    lx, ly = u["labelPoint"]
                if "windowBearing" in u:
                    local_ang = math.radians((u["windowBearing"] + compass_deg) % 360)
                    dx, dy = math.sin(local_ang), -math.cos(local_ang)
                    u["windowPoint"] = ray_window_point(poly, [lx, ly], dx, dy, u.get("windowPoint", [lx, ly]))

        apply_to_sheet(cfg["image"], cfg["units"], cfg["compassAngle"])
        for variant in cfg.get("floorVariants", []):
            if variant.get("units"):
                apply_to_sheet(
                    variant["image"],
                    variant["units"],
                    variant.get("compassAngle", cfg["compassAngle"]),
                )

        if qa_dir is not None and block in ("1A", "1B", "2A"):
            render_qa_overlay(
                PUBLIC_DIR / cfg["image"],
                cfg["units"],
                qa_dir / f"{slug}-{block}.png",
            )
        print(f"[{slug}] {block}: extracted {len(cfg['units'])} typical + {len(cfg.get('floorVariants', []))} variant sheets")

    fp_path.write_text(json.dumps(fp_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--qa-dir", type=Path, default=None)
    args = parser.parse_args()
    for slug in ("hemma-sky", "hemma-sapphire"):
        process_estate(slug, args.qa_dir)


if __name__ == "__main__":
    main()
