"""Fit exact HKHS tower floorplan transforms to OpenStreetMap building footprints.

Updates:
  - public/data/estates/hemma-{sky,sapphire}/floorplan_coords.json (compassAngle, windowBearing, windowDir, positionDir, orientation)
  - public/data/estates/hemma-sapphire/routes.json (nearby roads from OSM if reachable)
  - src/estateTransforms.json (hemma-sky, hemma-sapphire)
"""

from __future__ import annotations

import argparse
import json
import math
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from shapely import make_valid
from shapely.affinity import rotate as shp_rotate, scale as shp_scale, translate as shp_translate
from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / ".cache"
DATA_ESTATES = ROOT / "public" / "data" / "estates"
CENTRES = json.loads((ROOT / "src" / "sceneCentres.json").read_text(encoding="utf-8"))

COMPASS_8 = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"]
LAYOUT_SCALE = 3.0  # matches mapProjection.ts scale for HKHS estates

OSM_SPECS = {
    "hemma-sky": {
        "cache": "hkhs-sky.osm",
        "bbox": "114.1940,22.3270,114.1965,22.3290",
        "towers": [
            ("1337657193", "1A", "1B", (+1.0, -0.2), 17.0, 17.0),
            ("1337657192", "2A", "2B", (0.0, -1.0), 110.0, 110.0),
        ],
    },
    "hemma-sapphire": {
        "cache": "hkhs-sapphire.osm",
        "bbox": "114.2314,22.3260,114.2336,22.3286",
        "towers": [
            # rel_ab_dir is rough (wingA - wingB) vector in (east, north) metres from brochure layout
            ("1595237577", "1A", "1B", (-0.8, -0.6), 188.0, 8.0),
            ("1595237578", "2A", "2B", (+0.3, -0.95), 4.0, 38.0),
            ("1595237579", "3A", "3B", (+0.1, -1.0), 8.0, 352.0),
            ("1595237581", "4A", "4B", (-0.7, +0.7), 305.0, 344.0),
            ("1595237580", "5A", "5B", (-0.2, -1.0), 344.0, 58.0),
        ],
    },
}


def fetch_osm_xml(cache_name: str, bbox: str) -> ET.Element:
    CACHE_DIR.mkdir(exist_ok=True)
    path = CACHE_DIR / cache_name
    if not path.exists():
        url = f"https://api.openstreetmap.org/api/0.6/map?bbox={bbox}"
        req = urllib.request.Request(url, headers={"User-Agent": "hos2025-align/1.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            path.write_bytes(resp.read())
    return ET.fromstring(path.read_bytes())


def extract_osm_polygons(root: ET.Element, slug: str) -> dict[str, Polygon]:
    lat0, lng0 = CENTRES[slug]
    nodes = {
        n.get("id"): (
            (float(n.get("lon")) - lng0) * 102930.0,
            (float(n.get("lat")) - lat0) * 110750.0,
        )
        for n in root.findall("node")
    }
    polys: dict[str, Polygon] = {}
    for w in root.findall("way"):
        wid = w.get("id")
        pts = [nodes[nd.get("ref")] for nd in w.findall("nd") if nd.get("ref") in nodes]
        if len(pts) >= 4:
            p = Polygon(pts)
            if not p.is_valid:
                p = p.buffer(0)
            if isinstance(p, MultiPolygon):
                p = max(p.geoms, key=lambda g: g.area)
            polys[wid] = p
    return polys


def wing_footprint_local(cfg: dict, px_per_m: float) -> tuple[Polygon, Polygon, tuple[float, float], float, float]:
    w, h = cfg["width"], cfg["height"]
    polys = [make_valid(Polygon(u["points"])) for u in cfg["units"].values() if len(u["points"]) >= 3]
    # Convert to local metres centred at (0, 0) with north_cw = 0 (x = east, y = north = -(py - H/2))
    m_polys = [
        shp_translate(
            shp_scale(p, xfact=1.0 / px_per_m, yfact=-1.0 / px_per_m, origin=(0, 0)),
            xoff=-w / (2.0 * px_per_m),
            yoff=h / (2.0 * px_per_m),
        )
        for p in polys
    ]
    u_union = make_valid(unary_union(m_polys).simplify(0.4, preserve_topology=True))
    # Zero net expansion (+2.2m then -2.2m) bridges internal corridor/lift voids while matching OSM footprint scale
    merged = make_valid(u_union.buffer(2.2, join_style=2).buffer(-2.2, join_style=2))
    if isinstance(merged, MultiPolygon):
        merged = max(merged.geoms, key=lambda g: g.area)
    fp = make_valid(Polygon(merged.exterior).simplify(0.4, preserve_topology=True))
    c = fp.centroid
    return (
        shp_translate(fp, -c.x, -c.y),
        shp_translate(u_union, -c.x, -c.y),
        (c.x, c.y),
        w,
        h,
    )


def place_wing(fp: Polygon, north_cw: float, scale_adj: float, cx: float, cy: float) -> Polygon:
    # north_cw rotates clockwise around origin in (east, north)
    p = shp_scale(fp, xfact=scale_adj, yfact=scale_adj, origin=(0, 0))
    p = shp_rotate(p, -north_cw, origin=(0, 0), use_radians=False)
    return shp_translate(p, xoff=cx, yoff=cy)


def fit_single_wing_candidates(
    fp: Polygon,
    osm_poly: Polygon,
    anchor_x: float,
    anchor_y: float,
    other_end_x: float,
    other_end_y: float,
) -> list[tuple[float, float, float, float, float]]:
    """Coarse search for (angle, scale_adj, cx, cy) inside one half of the OSM tower."""
    candidates = []
    minx, miny, maxx, maxy = osm_poly.bounds
    angles = list(range(0, 360, 5))
    xs = np.linspace(minx + 4, maxx - 4, 11)
    ys = np.linspace(miny + 4, maxy - 4, 11)
    for ang in angles:
        rot_fp = shp_rotate(fp, -ang, origin=(0, 0), use_radians=False)
        for cx in xs:
            for cy in ys:
                d_self = math.hypot(cx - anchor_x, cy - anchor_y)
                d_other = math.hypot(cx - other_end_x, cy - other_end_y)
                if d_self > d_other * 1.20:
                    continue
                placed = shp_translate(rot_fp, xoff=float(cx), yoff=float(cy))
                inter = placed.intersection(osm_poly).area
                if inter < placed.area * 0.65:
                    continue
                outside = placed.area - inter
                score = inter - 2.5 * outside
                candidates.append((score, float(ang), 1.0, float(cx), float(cy)))
    candidates.sort(reverse=True, key=lambda item: item[0])
    # Deduplicate nearby peaks
    kept = []
    for item in candidates:
        if all(
            abs((item[1] - k[1] + 180) % 360 - 180) > 12 or math.hypot(item[3] - k[3], item[4] - k[4]) > 5
            for k in kept
        ):
            kept.append(item)
            if len(kept) >= 14:
                break
    return kept


def refine_pair(
    fp_a: Polygon,
    fp_b: Polygon,
    osm_poly: Polygon,
    cand_a: tuple[float, float, float, float, float],
    cand_b: tuple[float, float, float, float, float],
) -> tuple[float, list[float], list[float]]:
    _, ang_a, s_a, cx_a, cy_a = cand_a
    _, ang_b, s_b, cx_b, cy_b = cand_b
    # Tie scale together initially since both wings are at the same brochure scale
    s_shared = 0.5 * (s_a + s_b)

    def eval_pair(params: list[float]) -> float:
        aa, sa, xa, ya, ab, sb, xb, yb = params
        pa = place_wing(fp_a, aa, sa, xa, ya)
        pb = place_wing(fp_b, ab, sb, xb, yb)
        union_ab = pa.union(pb)
        inter_osm = union_ab.intersection(osm_poly).area
        union_all = union_ab.area + osm_poly.area - inter_osm
        iou = inter_osm / max(union_all, 1.0)
        overlap_ab = pa.intersection(pb).area / max(min(pa.area, pb.area), 1.0)
        outside = (union_ab.area - inter_osm) / max(union_ab.area, 1.0)
        return iou - 1.5 * overlap_ab - 1.2 * outside

    cur = [ang_a, s_shared, cx_a, cy_a, ang_b, s_shared, cx_b, cy_b]
    best_val = eval_pair(cur)
    steps = [
        [6.0, 0.04, 3.0, 3.0, 6.0, 0.04, 3.0, 3.0],
        [2.0, 0.02, 1.0, 1.0, 2.0, 0.02, 1.0, 1.0],
        [0.5, 0.006, 0.3, 0.3, 0.5, 0.006, 0.3, 0.3],
    ]
    for step_vec in steps:
        improved = True
        while improved:
            improved = False
            for i in range(len(cur)):
                for sign in (-1.0, 1.0):
                    cand = cur.copy()
                    cand[i] += sign * step_vec[i]
                    if i in (1, 5) and not (0.95 <= cand[i] <= 1.05):
                        continue
                    v = eval_pair(cand)
                    if v > best_val + 1e-5:
                        best_val = v
                        cur = cand
                        improved = True
    return best_val, cur[:4], cur[4:]


def update_unit_orientations(
    unit_dict: dict[str, dict],
    old_compass: float,
    new_compass: float,
) -> None:
    pts = [u["labelPoint"] for u in unit_dict.values()]
    cx = sum(p[0] for p in pts) / max(len(pts), 1)
    cy = sum(p[1] for p in pts) / max(len(pts), 1)
    delta = new_compass - old_compass
    for u in unit_dict.values():
        lx, ly = u["labelPoint"]
        if "windowBearing" in u:
            bearing = round((u["windowBearing"] - delta) % 360, 1)
            u["windowBearing"] = bearing
            win_dir = f"{COMPASS_8[round(bearing / 45.0) % 8]} 約{round(bearing) % 360}°"
            pos_local = math.degrees(math.atan2(lx - cx, -(ly - cy)))
            pos_dir = COMPASS_8[round(((pos_local - new_compass) % 360) / 45.0) % 8]
            u["windowDir"] = win_dir
            u["positionDir"] = pos_dir
            u["orientation"] = f"窗向{win_dir} · 大廈{pos_dir}面"


def try_fetch_sapphire_routes() -> None:
    lat0, lng0 = CENTRES["hemma-sapphire"]
    path = CACHE_DIR / "hkhs-sapphire-roads.osm"
    routes: dict[str, list] = {}
    roads = {"安達臣道", "安秀道", "安禧街", "寶琳路", "清水灣道", "順安道", "秀茂坪道", "利安道"}
    try:
        if not path.exists():
            url = "https://api.openstreetmap.org/api/0.6/map?bbox=114.225,22.320,114.240,22.334"
            req = urllib.request.Request(url, headers={"User-Agent": "hos2025-align/1.0"})
            with urllib.request.urlopen(req, timeout=20) as resp:
                path.write_bytes(resp.read())
        root = ET.fromstring(path.read_bytes())
        nodes = {
            n.get("id"): ((float(n.get("lon")) - lng0) * 102930.0, (float(n.get("lat")) - lat0) * 110750.0)
            for n in root.findall("node")
        }
        for way in root.findall("way"):
            tags = {t.get("k"): t.get("v") for t in way.findall("tag")}
            if tags.get("tunnel") or tags.get("construction"):
                continue
            label = tags.get("name:zh") or tags.get("name", "").split(" ")[0]
            if not tags.get("highway") or label not in roads:
                continue
            pts = [nodes[nd.get("ref")] for nd in way.findall("nd") if nd.get("ref") in nodes]
            if len(pts) < 2:
                continue
            part = LineString(pts).intersection(Point(0, 0).buffer(1700)).simplify(0.4)
            for piece in getattr(part, "geoms", [part]):
                if piece.length >= 1:
                    routes.setdefault(label, []).append([[round(x, 1), round(y, 1)] for x, y in piece.coords])
        print("hemma-sapphire routes:", {k: len(v) for k, v in routes.items()})
    except Exception as exc:
        print(f"[WARN] Sapphire routes skipped ({exc})")
    (DATA_ESTATES / "hemma-sapphire" / "routes.json").write_text(
        json.dumps(routes, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )


def render_alignment_qa(
    slug: str,
    osm_polys: list[Polygon],
    fitted_unit_polys: list[tuple[str, Polygon]],
    out_path: Path,
) -> None:
    all_geom = unary_union(osm_polys + [p for _, p in fitted_unit_polys])
    minx, miny, maxx, maxy = all_geom.bounds
    pad = 15.0
    span = max(maxx - minx + 2 * pad, maxy - miny + 2 * pad)
    size = 900
    scale = size / span
    cx0 = (minx + maxx) / 2.0
    cy0 = (miny + maxy) / 2.0

    def to_px(pt: tuple[float, float]) -> tuple[float, float]:
        return (size / 2.0 + (pt[0] - cx0) * scale, size / 2.0 - (pt[1] - cy0) * scale)

    im = Image.new("RGB", (size, size), (248, 250, 252))
    draw = ImageDraw.Draw(im, "RGBA")
    for op in osm_polys:
        draw.polygon([to_px(p) for p in op.exterior.coords], fill=(226, 232, 240, 200), outline=(15, 23, 42, 255), width=3)
    colors = [(16, 185, 129, 130), (59, 130, 246, 130), (245, 158, 11, 130), (236, 72, 153, 130), (139, 92, 246, 130)]
    block_idx = {}
    for blk, up in fitted_unit_polys:
        idx = block_idx.setdefault(blk, len(block_idx))
        draw.polygon([to_px(p) for p in up.exterior.coords], fill=colors[idx % len(colors)], outline=(30, 41, 59, 220), width=1)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    im.save(out_path)


def align_estate(slug: str, qa_dir: Path | None) -> dict:
    spec = OSM_SPECS[slug]
    osm_root = fetch_osm_xml(spec["cache"], spec["bbox"])
    osm_polys = extract_osm_polygons(osm_root, slug)

    fp_path = DATA_ESTATES / slug / "floorplan_coords.json"
    units_path = DATA_ESTATES / slug / "units.json"
    fp_data = json.loads(fp_path.read_text(encoding="utf-8"))
    units_data = json.loads(units_path.read_text(encoding="utf-8"))

    areas_by_block: dict[str, dict[int, float]] = {}
    for u in units_data["units"]:
        areas_by_block.setdefault(u["block"], {})[u["unit"]] = u["areaSqft"]

    transform_blocks: dict[str, dict] = {}
    qa_osm_polys: list[Polygon] = []
    qa_unit_polys: list[tuple[str, Polygon]] = []

    for wid, blk_a, blk_b, (rx, ry), ang_a_guess, ang_b_guess in spec["towers"]:
        osm_poly = make_valid(osm_polys[wid])
        qa_osm_polys.append(osm_poly)
        c_osm = osm_poly.centroid
        # Project two opposite anchor points along rel_ab_dir inside OSM tower bbox
        r_norm = math.hypot(rx, ry) or 1.0
        ux, uy = rx / r_norm, ry / r_norm
        span_r = 0.22 * math.hypot(osm_poly.bounds[2] - osm_poly.bounds[0], osm_poly.bounds[3] - osm_poly.bounds[1])
        ax, ay = c_osm.x + ux * span_r, c_osm.y + uy * span_r
        bx, by = c_osm.x - ux * span_r, c_osm.y - uy * span_r

        cfg_a = fp_data["blocks"][blk_a]
        cfg_b = fp_data["blocks"][blk_b]

        def est_px_per_m(cfg: dict, areas: dict[int, float]) -> float:
            vals = []
            for k, u in cfg["units"].items():
                sqft = areas.get(int(k))
                if sqft:
                    vals.append(math.sqrt(Polygon(u["points"]).area / (sqft / 10.7639)))
            return float(np.median(vals))

        ppm_a = est_px_per_m(cfg_a, areas_by_block[blk_a])
        ppm_b = est_px_per_m(cfg_b, areas_by_block[blk_b])
        fp_a, ua_c, coff_a, wa, ha = wing_footprint_local(cfg_a, ppm_a)
        fp_b, ub_c, coff_b, wb, hb = wing_footprint_local(cfg_b, ppm_b)

        cands_a = fit_single_wing_candidates(fp_a, osm_poly, ax, ay, bx, by)
        cands_b = fit_single_wing_candidates(fp_b, osm_poly, bx, by, ax, ay)
        if not cands_a or not cands_b:
            raise RuntimeError(f"Failed coarse OSM fit for {slug} {blk_a}/{blk_b}")

        def ev_fast(params: list[float]) -> float:
            aa, sa, xa, ya, ab, sb, xb, yb = params
            pa = place_wing(fp_a, aa, sa, xa, ya)
            pb = place_wing(fp_b, ab, sb, xb, yb)
            uab = pa.union(pb)
            io = uab.intersection(osm_poly).area
            iou = io / max(uab.area + osm_poly.area - io, 1.0)
            ov = pa.intersection(pb).area / max(min(pa.area, pb.area), 1.0)
            out = (uab.area - io) / max(uab.area, 1.0)
            return iou - 1.5 * ov - 1.2 * out

        pair_init = []
        for ca in cands_a:
            for cb in cands_b:
                if math.hypot(ca[3] - cb[3], ca[4] - cb[4]) < 12.0:
                    continue
                prm = [ca[1], 1.0, ca[3], ca[4], cb[1], 1.0, cb[3], cb[4]]
                pair_init.append((ev_fast(prm), prm))
        pair_init.sort(reverse=True, key=lambda x: x[0])

        best_score = -1e9
        best_res = None
        for _, init_prm in pair_init[:8]:
            cur = init_prm.copy()
            bv = ev_fast(cur)
            for sv in (
                [6.0, 0.03, 2.5, 2.5] * 2,
                [2.0, 0.015, 0.8, 0.8] * 2,
                [0.5, 0.005, 0.25, 0.25] * 2,
            ):
                imp = True
                while imp:
                    imp = False
                    for i in range(8):
                        for sgn in (-1.0, 1.0):
                            cnd = cur.copy()
                            cnd[i] += sgn * sv[i]
                            if i in (1, 5) and not (0.94 <= cnd[i] <= 1.06):
                                continue
                            v = ev_fast(cnd)
                            if v > bv + 1e-5:
                                bv = v
                                cur = cnd
                                imp = True
            aa, sa, xa, ya, ab, sb, xb, yb = cur
            u_a = place_wing(ua_c, aa, sa, xa, ya)
            u_b = place_wing(ub_c, ab, sb, xb, yb)
            u_out = (
                (u_a.area - u_a.intersection(osm_poly).area)
                + (u_b.area - u_b.intersection(osm_poly).area)
            ) / max(u_a.area + u_b.area, 1.0)
            tot = bv - 0.8 * u_out
            if tot > best_score:
                best_score = tot
                best_res = (cur[:4], cur[4:])
        assert best_res is not None
        (ang_a, s_a, xc_a, yc_a), (ang_b, s_b, xc_b, yc_b) = best_res
        final_ppm_a = ppm_a / s_a
        final_ppm_b = ppm_b / s_b

        def to_sheet_center(ang: float, s_adj: float, xc: float, yc: float, coff: tuple[float, float]) -> tuple[float, float]:
            rad = math.radians(ang)
            ca_r, sa_r = math.cos(-rad), math.sin(-rad)
            ox, oy = coff[0] * s_adj, coff[1] * s_adj
            return xc - (ox * ca_r - oy * sa_r), yc - (ox * sa_r + oy * ca_r)

        cx_a, cy_a = to_sheet_center(ang_a, s_a, xc_a, yc_a, coff_a)
        cx_b, cy_b = to_sheet_center(ang_b, s_b, xc_b, yc_b, coff_b)

        placed_a = place_wing(fp_a, ang_a, s_a, xc_a, yc_a)
        placed_b = place_wing(fp_b, ang_b, s_b, xc_b, yc_b)
        union_ab = placed_a.union(placed_b)
        iou = union_ab.intersection(osm_poly).area / union_ab.union(osm_poly).area
        print(
            f"[{slug}] Tower {blk_a}/{blk_b}: IoU={iou:.3f} | "
            f"{blk_a}: ang={ang_a % 360:.1f}° ppm={final_ppm_a:.1f} c=({cx_a:.1f},{cy_a:.1f}) | "
            f"{blk_b}: ang={ang_b % 360:.1f}° ppm={final_ppm_b:.1f} c=({cx_b:.1f},{cy_b:.1f})"
        )

        for blk, cfg, ang, final_ppm, cx_m, cy_m in (
            (blk_a, cfg_a, ang_a, final_ppm_a, cx_a, cy_a),
            (blk_b, cfg_b, ang_b, final_ppm_b, cx_b, cy_b),
        ):
            new_compass = round((-ang) % 360, 1)
            old_compass = cfg["compassAngle"]
            cfg["compassAngle"] = new_compass
            update_unit_orientations(cfg["units"], old_compass, new_compass)
            for v in cfg.get("floorVariants", []):
                v_old = v.get("compassAngle", old_compass)
                v["compassAngle"] = new_compass
                if v.get("units"):
                    update_unit_orientations(v["units"], v_old, new_compass)

            w, h = cfg["width"], cfg["height"]
            s_m_per_px = 1.0 / final_ppm
            t = math.radians(ang)
            a = LAYOUT_SCALE * s_m_per_px * math.cos(t)
            b = LAYOUT_SCALE * s_m_per_px * math.sin(t)
            c = (595.275 + LAYOUT_SCALE * cx_m) - (a * (w / 2.0) - b * (h / 2.0))
            d = (420.945 - LAYOUT_SCALE * cy_m) - (b * (w / 2.0) + a * (h / 2.0))

            unit_ids = sorted(int(k) for k in cfg["units"].keys())
            labels = []
            for uid in unit_ids:
                px, py = cfg["units"][str(uid)]["labelPoint"]
                labels.append([round(a * px - b * py + c, 2), round(b * px + a * py + d, 2)])
                # Record fitted polygon in metres for QA plot
                pts_m = [
                    ((595.275 - (a * u - b * v + c)) * (-1.0 / LAYOUT_SCALE), (420.945 - (b * u + a * v + d)) / LAYOUT_SCALE)
                    for u, v in cfg["units"][str(uid)]["points"]
                ]
                qa_unit_polys.append((blk, Polygon(pts_m)))

            transform_blocks[blk] = {
                "matrix": [round(a, 6), round(b, 6), round(c, 6), round(d, 6)],
                "unitIds": unit_ids,
                "labels": labels,
            }

    fp_path.write_text(json.dumps(fp_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if qa_dir is not None:
        render_alignment_qa(slug, qa_osm_polys, qa_unit_polys, qa_dir / f"osm-align-{slug}.png")

    return {"north": 0, "blocks": transform_blocks}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--qa-dir", type=Path, default=None)
    args = parser.parse_args()

    transforms_path = ROOT / "src" / "estateTransforms.json"
    transforms = json.loads(transforms_path.read_text(encoding="utf-8"))
    for slug in ("hemma-sky", "hemma-sapphire"):
        transforms[slug] = align_estate(slug, args.qa_dir)
    transforms_path.write_text(json.dumps(transforms, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    try_fetch_sapphire_routes()


if __name__ == "__main__":
    main()
