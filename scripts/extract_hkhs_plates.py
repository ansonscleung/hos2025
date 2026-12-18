"""Brochure-First HKHS 2026 alignment & brochure plate extractor.

Matches the HOS 2025 architecture (`src/estateTransforms.json` + `src/mapProjection.ts`):
  1. Renders native, un-rotated A3 brochure Layout Plans -> `public/floorplans/{slug}/layout.png`
  2. Fits one rigid global similarity transform `(north, scale, layoutLat, layoutLng)`
     aligning each Brochure Layout Plan page against OSM roads + site tower footprints
  3. Fits every individual tower/wing floorplan `[a, b, c, d]` directly onto the
     native Brochure Layout Plan's CAD building walls (< 0.5m brochure accuracy!) and
     updates `src/estateTransforms.json` + `floorplan_coords.json` orientations
  4. Extracts North-up square `location.png` and `legend.png` from official PDFs
  5. Writes QA overlays to `--qa-dir` for both brochure fit and rigid OSM projection
"""

from __future__ import annotations

import argparse
import json
import math
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.request import Request, urlopen

import numpy as np
import pymupdf as fitz
from PIL import Image, ImageDraw
from shapely import make_valid
from shapely.affinity import rotate as shp_rotate, scale as shp_scale, translate as shp_translate
from shapely.geometry import MultiPolygon, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / ".cache"
OUT_FLOORPLANS = ROOT / "public" / "floorplans"
DATA_ESTATES = ROOT / "public" / "data" / "estates"
CENTRES = json.loads((ROOT / "src" / "sceneCentres.json").read_text(encoding="utf-8"))
TRANSFORMS_PATH = ROOT / "src" / "estateTransforms.json"

LAYOUT_OUT_W = 3095  # matches HOS 3096x2189 resolution at exact 1190.55:841.89 aspect
LAYOUT_OUT_H = 2189
LAYOUT_PT_W = 1190.55
LAYOUT_PT_H = 841.89
COMPASS_8 = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"]

BROCHURE_SPECS = {
    "hemma-sky": {
        "pdf": "HemmaSky.pdf",
        "url": "https://hemmasky.hkhs.com/api/uploads/Updates/Hemma%20Sky%20Sales%20Brochure.pdf",
        "referer": "https://hemmasky.hkhs.com/",
        "osm_buildings": "hkhs-sky.osm",
        "osm_wide": "hkhs-sky-wide.osm",
        "building_ways": ["1337657193", "1337657192"],
        "towers": [("1A", "1B"), ("2A", "2B")],
        "layout_page": 25,
        # Site artwork bounds in native A3 pt (excludes header/footer text outside site)
        "layout_art_pt": (52.0, 145.0, 1130.0, 665.0),
        # Dense polygon clip around the rotated site plan inside native A3 sheet (% of 1190.55x841.89)
        "layout_clip": "9% 21%,91% 21%,91% 78%,9% 78%",
        "layout_init_ang_deg": 43.74,  # clockwise deg to rotate native PDF North arrow straight UP
        "layout_init_ppm_pt": 5.103,   # brochure scale bar 20M = 102.06pt
        "layout_init_pts_pdf": {
            "1A": (765.0, 315.0),
            "1B": (555.0, 535.0),
            "2A": (378.0, 518.0),
            "2B": (222.0, 318.0),
        },
        "location_page": 16,
        "location_crop_pt": (85.3, 121.0, 555.8, 591.5),
        "location_init_width_m": 678.5,
        "legend_crop_pt": (598.0, 186.0, 1106.0, 476.0),
    },
    "hemma-sapphire": {
        "pdf": "HemmaSapphire.pdf",
        "url": "https://hemmasapphire.hkhs.com/download/brochure/Hemma%20Sapphire_SB_20261211.pdf",
        "referer": "https://hemmasapphire.hkhs.com/tc/index.php?page=brochure",
        "osm_buildings": "hkhs-sapphire.osm",
        "osm_wide": "hkhs-sapphire-roads.osm",
        "building_ways": ["1595237577", "1595237578", "1595237579", "1595237580", "1595237581"],
        "towers": [("1A", "1B"), ("2A", "2B"), ("3A", "3B"), ("4A", "4B"), ("5A", "5B")],
        "layout_page": 28,
        "layout_art_pt": (46.0, 125.0, 1146.0, 720.0),
        "layout_clip": "6% 15%,95% 15%,95% 85%,6% 85%",
        "layout_init_ang_deg": -92.37,
        "layout_init_ppm_pt": 4.056,   # brochure scale bar 15m = 60.84pt
        "layout_init_pts_pdf": {
            "1A": (298.4, 432.0),
            "1B": (389.0, 468.5),
            "2A": (241.0, 352.7),
            "2B": (331.9, 316.4),
            "3A": (514.5, 266.5),
            "3B": (641.0, 265.0),
            "4A": (836.9, 372.9),
            "4B": (955.6, 451.9),
            "5A": (706.2, 476.9),
            "5B": (845.7, 468.3),
        },
        "location_page": 20,
        "location_crop_pt": (71.3, 148.0, 539.1, 615.8),
        "location_init_width_m": 625.1,
        "legend_crop_pt": (595.0, 100.0, 1002.0, 418.0),
    },
}


def ensure_pdf(spec: dict) -> Path:
    CACHE_DIR.mkdir(exist_ok=True)
    path = CACHE_DIR / spec["pdf"]
    if not path.exists() or path.stat().st_size < 1_000_000:
        req = Request(
            spec["url"],
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                "Referer": spec["referer"],
            },
        )
        with urlopen(req, timeout=120) as resp:
            path.write_bytes(resp.read())
    return path


def load_osm_metric(osm_name: str, slug: str) -> tuple[dict[str, tuple[float, float]], list[tuple[dict, list[tuple[float, float]], str]]]:
    lat0, lng0 = CENTRES[slug]
    root = ET.fromstring((CACHE_DIR / osm_name).read_bytes())
    nodes = {
        n.get("id"): (
            (float(n.get("lon")) - lng0) * 102930.0,
            (float(n.get("lat")) - lat0) * 110750.0,
        )
        for n in root.findall("node")
    }
    ways = []
    for w in root.findall("way"):
        tags = {t.get("k"): t.get("v") for t in w.findall("tag")}
        pts = [nodes[nd.get("ref")] for nd in w.findall("nd") if nd.get("ref") in nodes]
        if len(pts) >= 2:
            ways.append((tags, pts, w.get("id") or ""))
    return nodes, ways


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


def world_to_pdf_pt(
    east_m: float,
    north_m: float,
    ang_cw: float,
    ppm_pt: float,
    page_ce: float,
    page_cn: float,
) -> tuple[float, float]:
    """Invert mapProjection formula: world (east_m, north_m) relative to CENTRES[slug] -> A3 PDF pt."""
    rad = math.radians(ang_cw)
    ca, sa = math.cos(rad), math.sin(rad)
    de = east_m - page_ce
    dn = north_m - page_cn
    u_m = ca * de - sa * dn
    v_m = -sa * de - ca * dn  # +v points south in SVG before rotation
    return (595.275 + u_m * ppm_pt, 420.945 + v_m * ppm_pt)


def pdf_pt_to_world(
    px_pt: float,
    py_pt: float,
    ang_cw: float,
    ppm_pt: float,
    page_ce: float,
    page_cn: float,
) -> tuple[float, float]:
    """Exact forward mapProjection formula with rotation = -north = ang_cw."""
    rad = math.radians(ang_cw)
    ca, sa = math.cos(rad), math.sin(rad)
    u = (px_pt - 595.275) / ppm_pt
    v = (py_pt - 420.945) / ppm_pt
    east_m = page_ce + (u * ca - v * sa)
    north_m = page_cn - (u * sa + v * ca)
    return (east_m, north_m)


def fit_global_layout_to_osm(
    slug: str,
    spec: dict,
    page: fitz.Page,
    transforms: dict,
) -> tuple[float, float, float, float]:
    """Fit rigid (ang_cw, ppm_pt, page_ce_m, page_cn_m) mapping full A3 Layout PDF to OSM."""
    pix2 = page.get_pixmap(matrix=fitz.Matrix(2.0, 2.0), alpha=False)
    arr2 = np.array(Image.frombytes("RGB", [pix2.width, pix2.height], pix2.samples), dtype=np.uint8)
    # Mask out headers/footers outside layout_art_pt
    ax0, ay0, ax1, ay1 = [int(round(v * 2.0)) for v in spec["layout_art_pt"]]
    ink2 = (arr2.min(axis=2) < 155) & ((arr2.max(axis=2).astype(int) - arr2.min(axis=2).astype(int)) < 40)
    mask_art = np.zeros_like(ink2)
    mask_art[max(0, ay0):min(ink2.shape[0], ay1), max(0, ax0):min(ink2.shape[1], ax1)] = True
    ink_pil = Image.fromarray((binary_dilate(ink2 & mask_art, 1)).astype(np.uint8) * 255, mode="L")

    # Build OSM target edge image covering all site towers (-150..+150m at 2 px/m -> 600x600)
    _, osm_ways = load_osm_metric(spec["osm_wide"], slug)
    target_set = set(spec["building_ways"])
    m_size = 600
    m_ppm = 2.0
    ref_im = Image.new("L", (m_size, m_size), 0)
    dr = ImageDraw.Draw(ref_im)

    def m_to_ref(xm: float, ym: float) -> tuple[float, float]:
        return (m_size / 2.0 + xm * m_ppm, m_size / 2.0 - ym * m_ppm)

    for tags, pts, wid in osm_ways:
        if wid in target_set:
            dr.polygon([m_to_ref(x, y) for x, y in pts], outline=255, width=3)
        elif tags.get("highway") and not tags.get("tunnel"):
            dr.line([m_to_ref(x, y) for x, y in pts], fill=80, width=2)
    ref_arr = np.array(ref_im, dtype=np.float32) / 255.0

    tr_old = transforms[slug]
    # Initial page center using transforms block labels + PDF tower labels
    ang0 = spec["layout_init_ang_deg"]
    ppm0 = spec["layout_init_ppm_pt"]
    rad0 = math.radians(ang0)
    ca0, sa0 = math.cos(rad0), math.sin(rad0)
    shifts = []
    if abs(tr_old["north"]) < 1e-3:
        for blk, (px_pdf, py_pdf) in spec["layout_init_pts_pdf"].items():
            pts_m = [((x - 595.275) / 3.0, (420.945 - y) / 3.0) for x, y in tr_old["blocks"][blk]["labels"]]
            bm_e = float(np.mean([p[0] for p in pts_m]))
            bm_n = float(np.mean([p[1] for p in pts_m]))
            u = (px_pdf - 595.275) / ppm0
            v = (py_pdf - 420.945) / ppm0
            shifts.append((bm_e - (u * ca0 - v * sa0), bm_n + (u * sa0 + v * ca0)))
        ce0 = float(np.mean([s[0] for s in shifts]))
        cn0 = float(np.mean([s[1] for s in shifts]))
    else:
        bld_all = [pt for _, pts, wid in osm_ways if wid in target_set for pt in pts]
        osm_e = float(np.mean([p[0] for p in bld_all]))
        osm_n = float(np.mean([p[1] for p in bld_all]))
        px_mean = float(np.mean([p[0] for p in spec["layout_init_pts_pdf"].values()]))
        py_mean = float(np.mean([p[1] for p in spec["layout_init_pts_pdf"].values()]))
        u = (px_mean - 595.275) / ppm0
        v = (py_mean - 420.945) / ppm0
        ce0 = osm_e - (u * ca0 - v * sa0)
        cn0 = osm_n + (u * sa0 + v * ca0)

    def eval_global(ang_cw: float, ppm_pt: float, ce: float, cn: float) -> float:
        rad = math.radians(ang_cw)
        ca, sa = math.cos(rad), math.sin(rad)
        sc = (ppm_pt * 2.0) / m_ppm
        half_m = (m_size / 2.0) / m_ppm
        # xm(rx) = rx/m_ppm - half_m, ym(ry) = half_m - ry/m_ppm
        # u = ca*(xm - ce) - sa*(ym - cn), v = -sa*(xm - ce) - ca*(ym - cn)
        # ix = 2*(595.275 + ppm_pt*u), iy = 2*(420.945 + ppm_pt*v)
        px0 = -half_m - ce
        py0 = half_m - cn
        u0 = ca * px0 - sa * py0
        v0 = -sa * px0 - ca * py0
        mat = (
            sc * ca,
            sc * sa,
            (595.275 + ppm_pt * u0) * 2.0,
            -sc * sa,
            sc * ca,
            (420.945 + ppm_pt * v0) * 2.0,
        )
        warped = ink_pil.transform((m_size, m_size), Image.Transform.AFFINE, mat, resample=Image.Resampling.BILINEAR, fillcolor=0)
        return float(np.sum(ref_arr * (np.array(warped, dtype=np.float32) / 255.0)))

    best_sc = -1e9
    best_p = [ang0, ppm0, ce0, cn0]
    for da in (-2.5, -1.2, 0.0, 1.2, 2.5):
        for ds in (0.985, 1.0, 1.015):
            for de in (-6.0, -3.0, 0.0, 3.0, 6.0):
                for dn in (-6.0, -3.0, 0.0, 3.0, 6.0):
                    p = [ang0 + da, ppm0 * ds, ce0 + de, cn0 + dn]
                    v = eval_global(*p)
                    if v > best_sc:
                        best_sc = v
                        best_p = p

    cur = best_p
    bv = best_sc
    for step in ([1.0, 0.05, 1.5, 1.5], [0.25, 0.015, 0.4, 0.4], [0.1, 0.005, 0.15, 0.15]):
        improved = True
        while improved:
            improved = False
            for i in range(4):
                for sgn in (-1.0, 1.0):
                    cand = cur.copy()
                    cand[i] += sgn * step[i]
                    if i == 1 and not (ppm0 * 0.94 <= cand[1] <= ppm0 * 1.06):
                        continue
                    v = eval_global(*cand)
                    if v > bv + 1e-3:
                        bv = v
                        cur = cand
                        improved = True

    return tuple(float(v) for v in cur)  # ang_cw, ppm_pt, page_ce, page_cn


def align_wings_brochure_first(
    slug: str,
    spec: dict,
    doc: fitz.Document,
    transforms: dict,
    qa_dir: Path | None,
) -> dict:
    page = doc[spec["layout_page"] - 1]

    # 1. Save native un-rotated 3095x2189 layout.png
    pix_out = page.get_pixmap(matrix=fitz.Matrix(LAYOUT_OUT_W / LAYOUT_PT_W, LAYOUT_OUT_H / LAYOUT_PT_H), alpha=False)
    layout_im = Image.frombytes("RGB", [pix_out.width, pix_out.height], pix_out.samples)
    if layout_im.size != (LAYOUT_OUT_W, LAYOUT_OUT_H):
        layout_im = layout_im.resize((LAYOUT_OUT_W, LAYOUT_OUT_H), Image.Resampling.LANCZOS)
    out_dir = OUT_FLOORPLANS / slug
    out_dir.mkdir(parents=True, exist_ok=True)
    layout_im.save(out_dir / "layout.png", optimize=True)

    # 2. Global rigid fit of native A3 page onto OSM
    ang_cw, ppm_pt, page_ce, page_cn = fit_global_layout_to_osm(slug, spec, page, transforms)
    lat0, lng0 = CENTRES[slug]
    layout_north = round(-ang_cw, 2)
    layout_scale = round(ppm_pt, 3)
    layout_lat = round(lat0 + page_cn / 110750.0, 6)
    layout_lng = round(lng0 + page_ce / 102930.0, 6)
    print(f"[{slug}] Global rigid fit: north={layout_north}°, scale={layout_scale} pt/m, layoutCentre=[{layout_lat}, {layout_lng}]")

    # 3. Prepare 3x CAD wall attraction target map (strictly on dark CAD building walls)
    cad_zoom = 3.0
    pix3 = page.get_pixmap(matrix=fitz.Matrix(cad_zoom, cad_zoom), alpha=False)
    arr3 = np.array(Image.frombytes("RGB", [pix3.width, pix3.height], pix3.samples), dtype=np.uint8)
    # CAD building walls are neutral dark grey/black; mask out bright red dashed development boundary & blue water
    ink3 = (arr3.min(axis=2) < 130) & ((arr3.max(axis=2).astype(int) - arr3.min(axis=2).astype(int)) < 32)
    ax0, ay0, ax1, ay1 = [int(round(v * cad_zoom)) for v in spec["layout_art_pt"]]
    art_mask3 = np.zeros_like(ink3)
    art_mask3[max(0, ay0):min(ink3.shape[0], ay1), max(0, ax0):min(ink3.shape[1], ax1)] = True
    wall0 = ink3 & art_mask3
    wall1 = binary_dilate(wall0, 1)
    wall3 = binary_dilate(wall1, 2)
    wall6 = binary_dilate(wall3, 3)
    wall_score_map = (
        1.0 * wall0.astype(np.float32)
        + 0.7 * wall1.astype(np.float32)
        + 0.35 * wall3.astype(np.float32)
        + 0.12 * wall6.astype(np.float32)
    )
    mh, mw = wall_score_map.shape

    # 4. Fit each wing [a, b, c, d] directly onto CAD building walls in native A3 PDF pt
    fp_path = DATA_ESTATES / slug / "floorplan_coords.json"
    units_path = DATA_ESTATES / slug / "units.json"
    fp_data = json.loads(fp_path.read_text(encoding="utf-8"))
    units_data = json.loads(units_path.read_text(encoding="utf-8"))
    areas_by_block: dict[str, dict[int, float]] = {}
    for u in units_data["units"]:
        areas_by_block.setdefault(u["block"], {})[u["unit"]] = u["areaSqft"]

    old_blocks = transforms[slug]["blocks"]
    new_blocks: dict[str, dict] = {}
    placed_fp_pdf: dict[str, Polygon] = {}

    # Helper to sample perimeter wall points of each wing (outer structural silhouette + unit facade edges)
    def prepare_wing_pdf_geom(blk: str) -> tuple[Polygon, np.ndarray, float, float, float, float, float]:
        cfg = fp_data["blocks"][blk]
        w, h = float(cfg["width"]), float(cfg["height"])
        # Expected pt/px scale from saleable areas and brochure global scale
        vals = [
            math.sqrt(Polygon(u["points"]).area / (areas_by_block[blk][int(k)] / 10.7639))
            for k, u in cfg["units"].items()
            if int(k) in areas_by_block[blk]
        ]
        fp_ppm = float(np.median(vals))
        s_expected = ppm_pt / fp_ppm

        # Convert unit polygons to local wing-centered pt coords (scaled by s_expected)
        polys_local = []
        for u in cfg["units"].values():
            p = make_valid(Polygon(u["points"]))
            p = shp_translate(shp_scale(p, xfact=s_expected, yfact=s_expected, origin=(0, 0)), -w * 0.5 * s_expected, -h * 0.5 * s_expected)
            polys_local.append(p)
        u_union = make_valid(unary_union(polys_local).simplify(0.25, preserve_topology=True))
        # Structural envelope matching solid brochure building outline
        fp = make_valid(u_union.buffer(2.2 * ppm_pt, join_style=2).buffer(-2.2 * ppm_pt, join_style=2))
        if isinstance(fp, MultiPolygon):
            fp = max(fp.geoms, key=lambda g: g.area)
        fp = make_valid(Polygon(fp.exterior).simplify(0.25, preserve_topology=True))

        # Sample points along BOTH fp exterior (outer wall) AND outer edges of unit polygons
        sample_pts: list[tuple[float, float]] = []
        ext = fp.exterior
        n_samp = max(160, int(ext.length / 0.8))
        for i in range(n_samp):
            pt = ext.interpolate(i / n_samp, normalized=True)
            sample_pts.append((pt.x, pt.y))
        # Also sample individual unit perimeter boundary segments for strong lock onto party/balcony walls
        for line in getattr(u_union.boundary, "geoms", [u_union.boundary]):
            n_l = max(6, int(line.length / 1.5))
            for i in range(n_l):
                pt = line.interpolate(i / n_l, normalized=True)
                sample_pts.append((pt.x, pt.y))

        # Deduce initial PDF pose from transforms (handles both initial north=0 OSM fit and idempotent re-runs)
        a_old, b_old, c_old, d_old = old_blocks[blk]["matrix"]
        x_old = a_old * (w / 2.0) - b_old * (h / 2.0) + c_old
        y_old = b_old * (w / 2.0) + a_old * (h / 2.0) + d_old
        ang_m = math.degrees(math.atan2(b_old, a_old))
        if abs(transforms[slug]["north"]) < 1e-3:
            e_old = (x_old - 595.275) / 3.0
            n_old = (420.945 - y_old) / 3.0
            tx0, ty0 = world_to_pdf_pt(e_old, n_old, ang_cw, ppm_pt, page_ce, page_cn)
            ang_pdf0 = (ang_m - ang_cw + 180.0) % 360.0 - 180.0
        else:
            tx0, ty0 = x_old, y_old
            ang_pdf0 = (ang_m + 180.0) % 360.0 - 180.0
        return fp, np.array(sample_pts, dtype=np.float64), s_expected, ang_pdf0, tx0, ty0, w, h

    def sample_score(pts_arr: np.ndarray, fp_geom: Polygon, ang_deg: float, s_rel: float, tx: float, ty: float, sib_fp: Polygon | None) -> float:
        rad = math.radians(ang_deg)
        ca, sa = math.cos(rad), math.sin(rad)
        xs = tx + s_rel * (ca * pts_arr[:, 0] - sa * pts_arr[:, 1])
        ys = ty + s_rel * (sa * pts_arr[:, 0] + ca * pts_arr[:, 1])
        ix = np.clip(np.rint(xs * cad_zoom).astype(np.int32), 0, mw - 1)
        iy = np.clip(np.rint(ys * cad_zoom).astype(np.int32), 0, mh - 1)
        sc = float(wall_score_map[iy, ix].mean())
        if sib_fp is not None:
            p_cur = shp_translate(shp_rotate(shp_scale(fp_geom, s_rel, s_rel, origin=(0, 0)), ang_deg, origin=(0, 0)), tx, ty)
            ov = p_cur.intersection(sib_fp).area / max(min(p_cur.area, sib_fp.area), 1.0)
            sc -= 2.0 * ov
        return sc

    # Process towers wing by wing (A then B with sibling penalty, then 1 refinement pass on A against B!)
    wing_cache = {blk: prepare_wing_pdf_geom(blk) for pair in spec["towers"] for blk in pair}
    wing_pose: dict[str, list[float]] = {}  # blk -> [ang_pdf, s_rel, tx, ty]

    for blk, (fp_g, pts_arr, s_exp, ang0, tx0, ty0, w, h) in wing_cache.items():
        # Local grid around initial inverse-OSM pose (±4.5° step 0.75°, ±22pt step 4pt, s_rel 0.97..1.03)
        best_v = -1e9
        best_pose = [ang0, 1.0, tx0, ty0]
        for da in np.arange(-4.5, 4.6, 0.75):
            for sr in (0.975, 1.0, 1.025):
                for dx in range(-20, 21, 4):
                    for dy in range(-20, 21, 4):
                        v = sample_score(pts_arr, fp_g, ang0 + float(da), sr, tx0 + dx, ty0 + dy, None)
                        if v > best_v:
                            best_v = v
                            best_pose = [ang0 + float(da), sr, tx0 + dx, ty0 + dy]
        wing_pose[blk] = best_pose
        placed_fp_pdf[blk] = shp_translate(shp_rotate(shp_scale(fp_g, best_pose[1], best_pose[1], origin=(0, 0)), best_pose[0], origin=(0, 0)), best_pose[2], best_pose[3])

    # Coordinated sibling-aware fine descent inside each twin tower
    for blk_a, blk_b in spec["towers"]:
        for iters in range(2):
            for blk, sib in ((blk_a, blk_b), (blk_b, blk_a)):
                fp_g, pts_arr, s_exp, ang0, tx0, ty0, w, h = wing_cache[blk]
                sib_fp = placed_fp_pdf[sib]
                cur = wing_pose[blk].copy()
                bv = sample_score(pts_arr, fp_g, *cur, sib_fp)
                for step in ([0.5, 0.015, 1.5, 1.5], [0.15, 0.004, 0.4, 0.4]):
                    improved = True
                    while improved:
                        improved = False
                        for i in range(4):
                            for sgn in (-1.0, 1.0):
                                cand = cur.copy()
                                cand[i] += sgn * step[i]
                                if i == 1 and not (0.94 <= cand[1] <= 1.06):
                                    continue
                                if i == 0 and abs(cand[0] - ang0) > 6.5:
                                    continue
                                v = sample_score(pts_arr, fp_g, *cand, sib_fp)
                                if v > bv + 1e-4:
                                    bv = v
                                    cur = cand
                                    improved = True
                wing_pose[blk] = cur
                placed_fp_pdf[blk] = shp_translate(shp_rotate(shp_scale(fp_g, cur[1], cur[1], origin=(0, 0)), cur[0], origin=(0, 0)), cur[2], cur[3])

    # 5. Export transforms & updated compassAngle/windowBearing
    for blk, cfg in fp_data["blocks"].items():
        ang_pdf, s_rel, tx_pt, ty_pt = wing_pose[blk]
        fp_g, pts_arr, s_exp, ang0, tx0, ty0, w, h = wing_cache[blk]
        s_pt_per_px = s_exp * s_rel
        rad_p = math.radians(ang_pdf)
        a = s_pt_per_px * math.cos(rad_p)
        b = s_pt_per_px * math.sin(rad_p)
        c = tx_pt - (a * (w / 2.0) - b * (h / 2.0))
        d = ty_pt - (b * (w / 2.0) + a * (h / 2.0))

        # World orientation when PDF is rotated by -layout_north = ang_cw
        ang_world = ang_pdf - layout_north
        new_compass = round((-ang_world) % 360.0, 1)
        old_compass = cfg["compassAngle"]
        cfg["compassAngle"] = new_compass
        update_unit_orientations(cfg["units"], old_compass, new_compass)
        for v in cfg.get("floorVariants", []):
            v_old = v.get("compassAngle", old_compass)
            v["compassAngle"] = new_compass
            if v.get("units"):
                update_unit_orientations(v["units"], v_old, new_compass)

        unit_ids = sorted(int(k) for k in cfg["units"].keys())
        labels = []
        for uid in unit_ids:
            px, py = cfg["units"][str(uid)]["labelPoint"]
            labels.append([round(a * px - b * py + c, 2), round(b * px + a * py + d, 2)])

        new_blocks[blk] = {
            "matrix": [round(a, 6), round(b, 6), round(c, 6), round(d, 6)],
            "unitIds": unit_ids,
            "labels": labels,
        }
        sc_final = sample_score(pts_arr, fp_g, ang_pdf, s_rel, tx_pt, ty_pt, None)
        print(f"  [{slug}] {blk}: pdf_ang={ang_pdf:.2f}° s_rel={s_rel:.3f} center=({tx_pt:.1f},{ty_pt:.1f}) pt | compass={new_compass}° | wall_score={sc_final:.3f}")

    transforms[slug] = {"north": layout_north, "blocks": new_blocks}
    fp_path.write_text(json.dumps(fp_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 6. QA plots
    if qa_dir is not None:
        # QA A: Brochure Fit (unit polygons via [a, b, c, d] directly on un-rotated layout.png!)
        qa_a = layout_im.convert("RGBA")
        ov_a = Image.new("RGBA", qa_a.size, (0, 0, 0, 0))
        dr_a = ImageDraw.Draw(ov_a)
        pal = [(16, 185, 129, 75), (59, 130, 246, 75), (245, 158, 11, 75), (236, 72, 153, 75), (139, 92, 246, 75)]
        all_pts_x, all_pts_y = [], []
        for b_idx, (blk, tb) in enumerate(new_blocks.items()):
            a, b, c, d = tb["matrix"]
            col = pal[b_idx % len(pal)]
            for u in fp_data["blocks"][blk]["units"].values():
                pts_px = [
                    ((a * u_x - b * u_y + c) * (LAYOUT_OUT_W / LAYOUT_PT_W), (b * u_x + a * u_y + d) * (LAYOUT_OUT_H / LAYOUT_PT_H))
                    for u_x, u_y in u["points"]
                ]
                all_pts_x.extend(p[0] for p in pts_px)
                all_pts_y.extend(p[1] for p in pts_px)
                dr_a.polygon(pts_px, fill=col, outline=(220, 38, 38, 220), width=2)
        comp_a = Image.alpha_composite(qa_a, ov_a).convert("RGB")
        pad = 160
        crop_box = (
            max(0, int(min(all_pts_x) - pad)),
            max(0, int(min(all_pts_y) - pad)),
            min(LAYOUT_OUT_W, int(max(all_pts_x) + pad)),
            min(LAYOUT_OUT_H, int(max(all_pts_y) + pad)),
        )
        comp_a.crop(crop_box).save(qa_dir / f"qa-brochure-fit-{slug}.png")

        # QA B: Rigid OSM projection (rotated native layout.png + unit polygons projected rigidly over OSM roads & buildings)
        _, osm_ways = load_osm_metric(spec["osm_wide"], slug)
        target_set = set(spec["building_ways"])
        qs = 1000
        q_span = 360.0  # ±180m around CENTRES[slug]
        q_ppm = qs / q_span
        # Render rotated layout_im into world grid via exact inverse mapProjection formula
        rad = math.radians(-layout_north)
        ca, sa = math.cos(rad), math.sin(rad)
        px_per_pt_out = LAYOUT_OUT_W / LAYOUT_PT_W
        py_per_pt_out = LAYOUT_OUT_H / LAYOUT_PT_H
        sc_x = (layout_scale * px_per_pt_out) / q_ppm
        sc_y = (layout_scale * py_per_pt_out) / q_ppm
        half_qm = q_span / 2.0
        px0 = -half_qm - page_ce
        py0 = half_qm - page_cn
        u0 = ca * px0 - sa * py0
        v0 = -sa * px0 - ca * py0
        mat_q = (
            sc_x * ca,
            sc_x * sa,
            (595.275 + layout_scale * u0) * px_per_pt_out,
            -sc_y * sa,
            sc_y * ca,
            (420.945 + layout_scale * v0) * py_per_pt_out,
        )
        bg = layout_im.transform((qs, qs), Image.Transform.AFFINE, mat_q, resample=Image.Resampling.BILINEAR, fillcolor=(248, 250, 252)).convert("RGBA")
        ov_b = Image.new("RGBA", (qs, qs), (0, 0, 0, 0))
        dr_b = ImageDraw.Draw(ov_b)

        def m_to_q(xm: float, ym: float) -> tuple[float, float]:
            return (qs / 2.0 + xm * q_ppm, qs / 2.0 - ym * q_ppm)

        for tags, pts, wid in osm_ways:
            if wid in target_set:
                dr_b.polygon([m_to_q(x, y) for x, y in pts], outline=(220, 38, 38, 240), width=3)
            elif tags.get("highway") and not tags.get("tunnel"):
                dr_b.line([m_to_q(x, y) for x, y in pts], fill=(37, 99, 235, 170), width=2)
        for b_idx, (blk, tb) in enumerate(new_blocks.items()):
            a, b, c, d = tb["matrix"]
            for u in fp_data["blocks"][blk]["units"].values():
                pts_q = []
                for ux, uy in u["points"]:
                    wx, wy = pdf_pt_to_world(a * ux - b * uy + c, b * ux + a * uy + d, -layout_north, layout_scale, page_ce, page_cn)
                    pts_q.append(m_to_q(wx, wy))
                dr_b.polygon(pts_q, fill=(16, 185, 129, 85), outline=(15, 23, 42, 220), width=1)
        Image.alpha_composite(bg, ov_b).convert("RGB").save(qa_dir / f"qa-osm-rigid-{slug}.png")

    return {
        "locationPage": spec["location_page"],
        "layoutPage": spec["layout_page"],
        "layoutCentre": [layout_lat, layout_lng],
        "layoutScale": layout_scale,
        "layoutNorth": layout_north,
        "clip": spec["layout_clip"],
    }


def extract_and_align_location(slug: str, spec: dict, doc: fitz.Document, qa_dir: Path | None) -> tuple[list[float], float]:
    page = doc[spec["location_page"] - 1]

    leg_pix = page.get_pixmap(matrix=fitz.Matrix(3.0, 3.0), clip=fitz.Rect(*spec["legend_crop_pt"]), alpha=False)
    leg_im = Image.frombytes("RGB", [leg_pix.width, leg_pix.height], leg_pix.samples)
    leg_im.save(OUT_FLOORPLANS / slug / "legend.png", optimize=True)

    loc_rect = fitz.Rect(*spec["location_crop_pt"])
    zoom = 1500.0 / loc_rect.width
    loc_pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=loc_rect, alpha=False)
    loc_im = Image.frombytes("RGB", [loc_pix.width, loc_pix.height], loc_pix.samples).resize((1500, 1500), Image.Resampling.LANCZOS)
    loc_im.save(OUT_FLOORPLANS / slug / "location.png", optimize=True)

    m_size = 750
    arr = np.array(loc_im.resize((m_size, m_size), Image.Resampling.BILINEAR), dtype=np.uint8)
    dark = (arr.max(axis=2) < 175) & ((arr.max(axis=2).astype(int) - arr.min(axis=2).astype(int)) < 45)
    dark_arr = binary_dilate(dark, 1).astype(np.float32)

    _, osm_ways = load_osm_metric(spec["osm_wide"], slug)
    init_w = spec["location_init_width_m"]

    red_mask = (arr[:, :, 0].astype(int) - arr[:, :, 2].astype(int) > 65) & (arr[:, :, 0] > 140)
    rys, rxs = np.where(red_mask)
    if len(rxs) > 20:
        ce0 = -(float(np.mean(rxs)) / m_size - 0.5) * init_w
        cn0 = (float(np.mean(rys)) / m_size - 0.5) * init_w
    else:
        ce0, cn0 = 0.0, 0.0

    road_pts = [pts for tags, pts, _ in osm_ways if tags.get("highway") and not tags.get("tunnel")]
    bld_pts = [pts for tags, pts, _ in osm_ways if tags.get("building")]

    def eval_loc(ce: float, cn: float, width_m: float) -> float:
        ref = Image.new("L", (m_size, m_size), 0)
        dr = ImageDraw.Draw(ref)
        sc = m_size / width_m

        def to_px(xm: float, ym: float) -> tuple[float, float]:
            return (m_size / 2.0 + (xm - ce) * sc, m_size / 2.0 - (ym - cn) * sc)

        for pts in road_pts:
            dr.line([to_px(x, y) for x, y in pts], fill=255, width=2)
        for pts in bld_pts:
            dr.polygon([to_px(x, y) for x, y in pts], outline=120, width=1)
        return float(np.sum((np.array(ref, dtype=np.float32) / 255.0) * dark_arr))

    best_sc = -1e9
    best_prm = [ce0, cn0, init_w]
    for dw in (-15.0, -5.0, 0.0, 5.0, 15.0):
        for de in range(-36, 37, 6):
            for dn in range(-36, 37, 6):
                p = [ce0 + de, cn0 + dn, init_w + dw]
                v = eval_loc(*p)
                if v > best_sc:
                    best_sc = v
                    best_prm = p

    cur = best_prm
    bv = best_sc
    for step in ([3.0, 3.0, 4.0], [1.0, 1.0, 1.5], [0.3, 0.3, 0.5]):
        improved = True
        while improved:
            improved = False
            for i in range(3):
                for sgn in (-1.0, 1.0):
                    cand = cur.copy()
                    cand[i] += sgn * step[i]
                    if i == 2 and not (init_w * 0.90 <= cand[2] <= init_w * 1.10):
                        continue
                    v = eval_loc(*cand)
                    if v > bv + 1e-3:
                        bv = v
                        cur = cand
                        improved = True

    ce, cn, width_m = cur
    lat0, lng0 = CENTRES[slug]
    site_lat = round(lat0 + cn / 110750.0, 6)
    site_lng = round(lng0 + ce / 102930.0, 6)
    width_round = round(width_m, 1)
    print(f"[{slug}] Location fit: site=[{site_lat}, {site_lng}], width={width_round}m")

    if qa_dir is not None:
        qa = loc_im.convert("RGBA")
        ov = Image.new("RGBA", qa.size, (0, 0, 0, 0))
        dr = ImageDraw.Draw(ov)
        sc = loc_im.width / width_round
        target_set = set(spec["building_ways"])

        def to_lpx(xm: float, ym: float) -> tuple[float, float]:
            return (loc_im.width / 2.0 + (xm - ce) * sc, loc_im.height / 2.0 - (ym - cn) * sc)

        for pts in road_pts:
            dr.line([to_lpx(x, y) for x, y in pts], fill=(37, 99, 235, 190), width=2)
        for tags, pts, wid in osm_ways:
            if wid in target_set:
                dr.polygon([to_lpx(x, y) for x, y in pts], fill=(16, 185, 129, 100), outline=(220, 38, 38, 255), width=3)
        Image.alpha_composite(qa, ov).convert("RGB").save(qa_dir / f"qa-location-{slug}.png")

    return [site_lat, site_lng], width_round


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--qa-dir", type=Path, default=None)
    args = parser.parse_args()

    transforms = json.loads(TRANSFORMS_PATH.read_text(encoding="utf-8"))
    results = {}
    for slug, spec in BROCHURE_SPECS.items():
        pdf_path = ensure_pdf(spec)
        doc = fitz.open(pdf_path)
        info = align_wings_brochure_first(slug, spec, doc, transforms, args.qa_dir)
        site, width_m = extract_and_align_location(slug, spec, doc, args.qa_dir)
        info["site"] = site
        info["width"] = width_m
        results[slug] = info

    TRANSFORMS_PATH.write_text(json.dumps(transforms, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("\n=== mapProjection.ts summary ===")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
