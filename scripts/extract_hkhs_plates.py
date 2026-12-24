"""Brochure-First HKHS 2026 alignment & brochure plate extractor.

Aligns HKHS 2026 identically to HOS 2025:
  1. Extracts North-up square `location.png` & `legend.png` aligned to wide OSM roads.
  2. Renders native un-rotated A3 `layout.png` (`3095x2189`) from the official PDF.
  3. Fits one rigid global similarity transform `(north, scale, layoutLat, layoutLng)` by
     matching the Layout Plan's vector statutory red lot boundary onto `location.png`'s
     red lot boundary (scale within <0.2% of printed brochure scale bars).
  4. Fits each individual tower/wing `[a, b, c, d]` directly onto the Layout Plan's
     pure straight-line non-text CAD building walls, using exact y-down affine geometry
     and hard sibling non-overlap enforcement (`ov < 0.01`).
  5. Writes `src/estateTransforms.json`, updates `floorplan_coords.json` orientations,
     and renders `qa-brochure-fit-*.png` + `qa-3layer-*.png` when `--qa-dir` is given.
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
from shapely.affinity import affine_transform, scale as shp_scale, translate as shp_translate
from shapely.geometry import MultiPolygon, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / ".cache"
OUT_FLOORPLANS = ROOT / "public" / "floorplans"
DATA_ESTATES = ROOT / "public" / "data" / "estates"
CENTRES = json.loads((ROOT / "src" / "sceneCentres.json").read_text(encoding="utf-8"))
TRANSFORMS_PATH = ROOT / "src" / "estateTransforms.json"

LAYOUT_OUT_W = 3095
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
        "layout_art_pt": (100.0, 175.0, 1085.0, 650.0),
        "layout_clip": "8% 18%,92% 18%,92% 76%,8% 76%",
        "layout_init_ang_deg": 43.74,
        "layout_init_ppm_pt": 5.103,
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
        "layout_art_pt": (85.0, 135.0, 1085.0, 715.0),
        "layout_clip": "5% 16%,94% 16%,94% 85%,5% 85%",
        "layout_init_ang_deg": -92.37,
        "layout_init_ppm_pt": 4.056,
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


def transform_pdf_geom(geom: Polygon, ang_deg: float, s_rel: float, tx: float, ty: float) -> Polygon:
    """Apply exact JS y-down matrix [a, -b, b, a, tx, ty] to Shapely geometry."""
    rad = math.radians(ang_deg)
    ca = math.cos(rad) * s_rel
    sa = math.sin(rad) * s_rel
    return affine_transform(geom, [ca, -sa, sa, ca, tx, ty])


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
    v_m = -sa * de - ca * dn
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


def extract_and_align_location(slug: str, spec: dict, doc: fitz.Document, qa_dir: Path | None) -> tuple[list[float], float]:
    page = doc[spec["location_page"] - 1]

    leg_pix = page.get_pixmap(matrix=fitz.Matrix(3.0, 3.0), clip=fitz.Rect(*spec["legend_crop_pt"]), alpha=False)
    leg_im = Image.frombytes("RGB", [leg_pix.width, leg_pix.height], leg_pix.samples)
    (OUT_FLOORPLANS / slug).mkdir(parents=True, exist_ok=True)
    leg_im.save(OUT_FLOORPLANS / slug / "legend.png", optimize=True)

    loc_rect = fitz.Rect(*spec["location_crop_pt"])
    zoom = 1500.0 / loc_rect.width
    loc_pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=loc_rect, alpha=False)
    loc_im = Image.frombytes("RGB", [loc_pix.width, loc_pix.height], loc_pix.samples).resize((1500, 1500), Image.Resampling.LANCZOS)
    loc_im.save(OUT_FLOORPLANS / slug / "location.png", optimize=True)

    m_size = 750
    arr = np.array(loc_im.resize((m_size, m_size), Image.Resampling.BILINEAR), dtype=np.float32)
    g = arr.mean(axis=2)
    gx = np.abs(np.diff(g, axis=1, prepend=g[:, :1]))
    gy = np.abs(np.diff(g, axis=0, prepend=g[:1, :]))
    red_mask = (arr[:, :, 0] - arr[:, :, 2] > 50.0) & (arr[:, :, 0] > 140.0)
    edge = ((gx + gy) > 10.0) & (~binary_dilate(red_mask, 2))
    e1 = binary_dilate(edge, 1)
    e3 = binary_dilate(e1, 2)
    edge_score = (1.0 * edge + 0.5 * e1 + 0.15 * e3).astype(np.float32)
    white_score = (arr.min(axis=2) > 244.0).astype(np.float32)

    _, osm_ways = load_osm_metric(spec["osm_wide"], slug)
    init_w = spec["location_init_width_m"]
    site_ways = set(spec["building_ways"])

    rys, rxs = np.where(red_mask)
    if len(rxs) > 20:
        ce0 = -(float(np.mean(rxs)) / m_size - 0.5) * init_w
        cn0 = (float(np.mean(rys)) / m_size - 0.5) * init_w
    else:
        ce0, cn0 = 0.0, 0.0

    major_highways = {"primary", "secondary", "tertiary", "residential", "unclassified", "trunk"}
    bld_pts = [
        pts for tags, pts, wid in osm_ways
        if tags.get("building") and wid not in site_ways and abs(pts[0][0]) < 500 and abs(pts[0][1]) < 500
    ]
    road_pts = [
        pts for tags, pts, _ in osm_ways
        if tags.get("highway") in major_highways and not tags.get("tunnel") and abs(pts[0][0]) < 500 and abs(pts[0][1]) < 500
    ]

    b_samp: list[tuple[float, float]] = []
    for pts in bld_pts:
        for i in range(len(pts) - 1):
            x0, y0 = pts[i]
            x1, y1 = pts[i + 1]
            steps = max(1, int(math.hypot(x1 - x0, y1 - y0) / 3.0))
            for k in range(steps):
                t = k / steps
                b_samp.append((x0 + t * (x1 - x0), y0 + t * (y1 - y0)))
    b_arr = np.array(b_samp, dtype=np.float64)

    r_samp: list[tuple[float, float]] = []
    for pts in road_pts:
        for i in range(len(pts) - 1):
            x0, y0 = pts[i]
            x1, y1 = pts[i + 1]
            steps = max(1, int(math.hypot(x1 - x0, y1 - y0) / 4.0))
            for k in range(steps):
                t = k / steps
                r_samp.append((x0 + t * (x1 - x0), y0 + t * (y1 - y0)))
    r_arr = np.array(r_samp, dtype=np.float64)

    def eval_loc(ce: float, cn: float, width_m: float) -> float:
        sc = m_size / width_m
        bx = np.rint(m_size / 2.0 + (b_arr[:, 0] - ce) * sc).astype(np.int32)
        by = np.rint(m_size / 2.0 - (b_arr[:, 1] - cn) * sc).astype(np.int32)
        vb = (bx >= 0) & (bx < m_size) & (by >= 0) & (by < m_size)
        b_sc = float(edge_score[by[vb], bx[vb]].mean()) if vb.any() else 0.0
        rx = np.rint(m_size / 2.0 + (r_arr[:, 0] - ce) * sc).astype(np.int32)
        ry = np.rint(m_size / 2.0 - (r_arr[:, 1] - cn) * sc).astype(np.int32)
        vr = (rx >= 0) & (rx < m_size) & (ry >= 0) & (ry < m_size)
        r_sc = float(white_score[ry[vr], rx[vr]].mean()) if vr.any() else 0.0
        return b_sc + 0.25 * r_sc

    best_sc = -1e9
    best_prm = [ce0, cn0, init_w]
    for dw in np.arange(-16.0, 17.0, 4.0):
        for de in range(-36, 37, 4):
            for dn in range(-36, 37, 4):
                p = [ce0 + de, cn0 + dn, init_w + float(dw)]
                v = eval_loc(*p)
                if v > best_sc:
                    best_sc = v
                    best_prm = p

    cur = best_prm
    bv = best_sc
    for step in ([2.0, 2.0, 3.0], [0.6, 0.6, 1.0], [0.2, 0.2, 0.3]):
        improved = True
        while improved:
            improved = False
            for i in range(3):
                for sgn in (-1.0, 1.0):
                    cand = cur.copy()
                    cand[i] += sgn * step[i]
                    if i == 2 and not (init_w * 0.95 <= cand[2] <= init_w * 1.05):
                        continue
                    v = eval_loc(*cand)
                    if v > bv + 1e-5:
                        bv = v
                        cur = cand
                        improved = True

    ce, cn, width_m = cur
    lat0, lng0 = CENTRES[slug]
    site_lat = round(lat0 + cn / 110750.0, 6)
    site_lng = round(lng0 + ce / 102930.0, 6)
    width_round = round(width_m, 1)
    print(f"[{slug}] Location fit: site=[{site_lat}, {site_lng}], width={width_round}m (bar {init_w}m), score={bv:.3f}")

    if qa_dir is not None:
        qa = loc_im.convert("RGBA")
        ov = Image.new("RGBA", qa.size, (0, 0, 0, 0))
        dr = ImageDraw.Draw(ov)
        sc = loc_im.width / width_round

        def to_lpx(xm: float, ym: float) -> tuple[float, float]:
            return (loc_im.width / 2.0 + (xm - ce) * sc, loc_im.height / 2.0 - (ym - cn) * sc)

        for pts in road_pts:
            dr.line([to_lpx(x, y) for x, y in pts], fill=(37, 99, 235, 220), width=3)
        for pts in bld_pts:
            dr.polygon([to_lpx(x, y) for x, y in pts], outline=(16, 185, 129, 230), width=2)
        for tags, pts, wid in osm_ways:
            if wid in site_ways:
                dr.polygon([to_lpx(x, y) for x, y in pts], outline=(220, 38, 38, 255), width=3)
        Image.alpha_composite(qa, ov).convert("RGB").crop((250, 250, 1250, 1250)).save(qa_dir / f"qa-location-{slug}.png")

    return [site_lat, site_lng], width_round


def fit_global_layout_by_red_boundary(
    slug: str,
    spec: dict,
    page: fitz.Page,
    loc_site: list[float],
    loc_w: float,
) -> tuple[float, float, float, float]:
    """Fit rigid (ang_cw, ppm_pt, page_ce, page_cn) locking Layout red boundary onto Location red boundary."""
    loc_im = Image.open(OUT_FLOORPLANS / slug / "location.png").convert("RGB")
    la = np.array(loc_im, dtype=np.int16)
    red_loc = (la[:, :, 0] - la[:, :, 2] > 65) & (la[:, :, 0] > 140)

    m_size = 600
    m_span = 360.0
    m_ppm = m_size / m_span
    lat0, lng0 = CENTRES[slug]
    loc_ce = (loc_site[1] - lng0) * 102930.0
    loc_cn = (loc_site[0] - lat0) * 110750.0

    loc_red_pil = Image.fromarray(binary_dilate(red_loc, 2).astype(np.uint8) * 255, mode="L")
    sc_l = (1500.0 / loc_w) / m_ppm
    lx0 = 750.0 + (-m_span / 2.0 - loc_ce) * (1500.0 / loc_w)
    ly0 = 750.0 - (m_span / 2.0 - loc_cn) * (1500.0 / loc_w)
    ref_red = np.array(
        loc_red_pil.transform((m_size, m_size), Image.Transform.AFFINE, (sc_l, 0, lx0, 0, sc_l, ly0), resample=Image.Resampling.BILINEAR),
        dtype=np.float32,
    ) / 255.0
    ref_bin = ref_red > 0.2
    ref_red_soft = (
        1.0 * ref_bin.astype(np.float32)
        + 0.5 * binary_dilate(ref_bin, 2).astype(np.float32)
        + 0.15 * binary_dilate(ref_bin, 4).astype(np.float32)
    )

    # Render Layout Plan vector red boundary strokes (excluding bottom legend symbol)
    lay_red_im = Image.new("L", (2382, 1684), 0)
    dr = ImageDraw.Draw(lay_red_im)
    for d in page.get_drawings():
        col, fill = d.get("color"), d.get("fill")
        is_red = (col and col[0] > 0.7 and col[2] < 0.3) or (fill and fill[0] > 0.7 and fill[2] < 0.3)
        if not is_red or d["rect"].y0 > 685:
            continue
        for it in d["items"]:
            if it[0] == "l":
                dr.line([(it[1].x * 2, it[1].y * 2), (it[2].x * 2, it[2].y * 2)], fill=255, width=4)
            elif it[0] == "re":
                rr = it[1]
                dr.rectangle([rr.x0 * 2, rr.y0 * 2, rr.x1 * 2, rr.y1 * 2], fill=255)
            elif it[0] == "qu":
                q = it[1]
                dr.polygon([(q.ul.x * 2, q.ul.y * 2), (q.ur.x * 2, q.ur.y * 2), (q.lr.x * 2, q.lr.y * 2), (q.ll.x * 2, q.ll.y * 2)], fill=255)

    ry, rx = np.where(ref_bin)
    ref_e = (rx.mean() - m_size / 2.0) / m_ppm
    ref_n = (m_size / 2.0 - ry.mean()) / m_ppm
    ly_p, lx_p = np.where(np.array(lay_red_im) > 128)
    init_ang = spec["layout_init_ang_deg"]
    init_ppm = spec["layout_init_ppm_pt"]
    u0 = (lx_p.mean() / 2.0 - 595.275) / init_ppm
    v0 = (ly_p.mean() / 2.0 - 420.945) / init_ppm
    rad0 = math.radians(init_ang)
    ca0, sa0 = math.cos(rad0), math.sin(rad0)
    ce0 = ref_e - (u0 * ca0 - v0 * sa0)
    cn0 = ref_n + (u0 * sa0 + v0 * ca0)

    def ev(ang: float, ppm: float, ce: float, cn: float) -> float:
        rad = math.radians(ang)
        ca, sa = math.cos(rad), math.sin(rad)
        sc = (ppm * 2.0) / m_ppm
        px0 = -m_span / 2.0 - ce
        py0 = m_span / 2.0 - cn
        uu = ca * px0 - sa * py0
        vv = -sa * px0 - ca * py0
        mat = (sc * ca, sc * sa, (595.275 + ppm * uu) * 2.0, -sc * sa, sc * ca, (420.945 + ppm * vv) * 2.0)
        w = np.array(lay_red_im.transform((m_size, m_size), Image.Transform.AFFINE, mat, resample=Image.Resampling.BILINEAR), dtype=np.float32) / 255.0
        return float(np.sum(ref_red_soft * w)) / max(float(w.sum()) ** 0.5, 1.0)

    best = (-1e9, [init_ang, init_ppm, ce0, cn0])
    for da in np.arange(-4.0, 4.1, 0.8):
        for ds in (0.99, 1.0, 1.01):
            for de in range(-12, 13, 3):
                for dn in range(-12, 13, 3):
                    p = [init_ang + float(da), init_ppm * ds, ce0 + de, cn0 + dn]
                    v = ev(*p)
                    if v > best[0]:
                        best = (v, p)

    cur = best[1]
    bv = best[0]
    for sv in ([0.5, 0.03, 1.0, 1.0], [0.15, 0.01, 0.3, 0.3], [0.05, 0.003, 0.1, 0.1]):
        imp = True
        while imp:
            imp = False
            for i in range(4):
                for sgn in (-1.0, 1.0):
                    c = cur.copy()
                    c[i] += sgn * sv[i]
                    if i == 1 and not (init_ppm * 0.985 <= c[1] <= init_ppm * 1.015):
                        continue
                    v = ev(*c)
                    if v > bv + 1e-4:
                        bv = v
                        cur = c
                        imp = True

    return tuple(float(v) for v in cur)


def build_pure_cad_wall_map(page: fitz.Page, art_rect: tuple[float, float, float, float], zoom: float) -> np.ndarray:
    """Render straight non-text, non-red, non-curved CAD wall segments onto a zoom x A3 score grid."""
    w_px = round(LAYOUT_PT_W * zoom)
    h_px = round(LAYOUT_PT_H * zoom)
    im = Image.new("L", (w_px, h_px), 0)
    dr = ImageDraw.Draw(im)
    x0, y0, x1, y1 = art_rect
    for d in page.get_drawings():
        col, fill = d.get("color"), d.get("fill")
        if fill is not None or col is None:
            continue
        if col[0] > 0.6 and col[2] < 0.3:
            continue
        items = d["items"]
        if any(it[0] == "c" for it in items):
            continue
        r = d["rect"]
        if r.x1 < x0 or r.x0 > x1 or r.y1 < y0 or r.y0 > y1:
            continue
        for it in items:
            if it[0] == "l":
                p1, p2 = it[1], it[2]
                seg_len = math.hypot(p2.x - p1.x, p2.y - p1.y)
                if 1.5 <= seg_len <= 32.0:
                    dr.line([(p1.x * zoom, p1.y * zoom), (p2.x * zoom, p2.y * zoom)], fill=255, width=2)

    wall0 = np.array(im, dtype=np.uint8) > 128
    wall1 = binary_dilate(wall0, 1)
    wall3 = binary_dilate(wall1, 2)
    wall6 = binary_dilate(wall3, 3)
    return (
        1.0 * wall0.astype(np.float32)
        + 0.65 * wall1.astype(np.float32)
        + 0.25 * wall3.astype(np.float32)
        + 0.08 * wall6.astype(np.float32)
    )


def align_wings_brochure_first(
    slug: str,
    spec: dict,
    doc: fitz.Document,
    transforms: dict,
    loc_site: list[float],
    loc_w: float,
    qa_dir: Path | None,
) -> dict:
    page = doc[spec["layout_page"] - 1]

    # 1. Render native un-rotated 3095x2189 layout.png
    pix_out = page.get_pixmap(matrix=fitz.Matrix(LAYOUT_OUT_W / LAYOUT_PT_W, LAYOUT_OUT_H / LAYOUT_PT_H), alpha=False)
    layout_im = Image.frombytes("RGB", [pix_out.width, pix_out.height], pix_out.samples)
    if layout_im.size != (LAYOUT_OUT_W, LAYOUT_OUT_H):
        layout_im = layout_im.resize((LAYOUT_OUT_W, LAYOUT_OUT_H), Image.Resampling.LANCZOS)
    layout_im.save(OUT_FLOORPLANS / slug / "layout.png", optimize=True)

    # 2. Rigidly align native Layout Plan onto Location Plan via red boundary
    ang_cw, ppm_pt, page_ce, page_cn = fit_global_layout_by_red_boundary(slug, spec, page, loc_site, loc_w)
    lat0, lng0 = CENTRES[slug]
    layout_north = round(-ang_cw, 2)
    layout_scale = round(ppm_pt, 3)
    layout_lat = round(lat0 + page_cn / 110750.0, 6)
    layout_lng = round(lng0 + page_ce / 102930.0, 6)
    print(f"[{slug}] Red-boundary global fit: north={layout_north}°, scale={layout_scale} pt/m (bar {spec['layout_init_ppm_pt']}), layoutCentre=[{layout_lat}, {layout_lng}]")

    # 3. Pure straight-line CAD wall map (zero text glyphs, zero curved planters, zero long callouts)
    cad_zoom = 3.0
    wall_score_map = build_pure_cad_wall_map(page, spec["layout_art_pt"], cad_zoom)
    mh, mw = wall_score_map.shape

    # 4. Prepare each wing's outer structural facade sample points & initial seed pose
    fp_path = DATA_ESTATES / slug / "floorplan_coords.json"
    units_path = DATA_ESTATES / slug / "units.json"
    fp_data = json.loads(fp_path.read_text(encoding="utf-8"))
    units_data = json.loads(units_path.read_text(encoding="utf-8"))
    areas_by_block: dict[str, dict[int, float]] = {}
    for u in units_data["units"]:
        areas_by_block.setdefault(u["block"], {})[u["unit"]] = u["areaSqft"]

    old_blocks = transforms[slug]["blocks"]
    is_old_world = abs(transforms[slug]["north"]) < 1e-3

    def prepare_wing(blk: str) -> tuple[Polygon, np.ndarray, float, float, float, float, float, float]:
        cfg = fp_data["blocks"][blk]
        w, h = float(cfg["width"]), float(cfg["height"])
        vals = [
            math.sqrt(Polygon(u["points"]).area / (areas_by_block[blk][int(k)] / 10.7639))
            for k, u in cfg["units"].items()
            if int(k) in areas_by_block[blk]
        ]
        fp_ppm = float(np.median(vals))
        s_expected = ppm_pt / fp_ppm

        polys_local = [
            shp_translate(shp_scale(make_valid(Polygon(u["points"])), s_expected, s_expected, origin=(0, 0)), -w * 0.5 * s_expected, -h * 0.5 * s_expected)
            for u in cfg["units"].values()
        ]
        u_union = make_valid(unary_union(polys_local).simplify(0.25, preserve_topology=True))
        fp = make_valid(u_union.buffer(2.2 * ppm_pt, join_style=2).buffer(-2.2 * ppm_pt, join_style=2))
        if isinstance(fp, MultiPolygon):
            fp = max(fp.geoms, key=lambda g: g.area)
        fp = make_valid(Polygon(fp.exterior).simplify(0.25, preserve_topology=True))

        # Sample points along outer structural facade (fp.exterior) + outer facade portions of unit walls
        sample_pts: list[tuple[float, float]] = []
        ext = fp.exterior
        n_ext = max(240, int(ext.length / 0.5))
        for i in range(n_ext):
            pt = ext.interpolate(i / n_ext, normalized=True)
            sample_pts.append((pt.x, pt.y))
        for line in getattr(u_union.boundary, "geoms", [u_union.boundary]):
            n_l = max(6, int(line.length / 1.0))
            for i in range(n_l):
                pt = line.interpolate(i / n_l, normalized=True)
                if pt.distance(ext) <= 1.2 * ppm_pt:
                    sample_pts.append((pt.x, pt.y))

        a_old, b_old, c_old, d_old = old_blocks[blk]["matrix"]
        x_old = a_old * (w / 2.0) - b_old * (h / 2.0) + c_old
        y_old = b_old * (w / 2.0) + a_old * (h / 2.0) + d_old
        ang_m = math.degrees(math.atan2(b_old, a_old))
        if is_old_world:
            e_old = (x_old - 595.275) / 3.0
            n_old = (420.945 - y_old) / 3.0
            tx0, ty0 = world_to_pdf_pt(e_old, n_old, ang_cw, ppm_pt, page_ce, page_cn)
            ang_pdf0 = (ang_m - ang_cw + 180.0) % 360.0 - 180.0
        else:
            tx0, ty0 = x_old, y_old
            ang_pdf0 = (ang_m + 180.0) % 360.0 - 180.0
        return fp, np.array(sample_pts, dtype=np.float64), s_expected, ang_pdf0, tx0, ty0, w, h

    wing_cache = {blk: prepare_wing(blk) for pair in spec["towers"] for blk in pair}

    def single_peaks(blk: str) -> list[tuple[float, float, float, float, float]]:
        fp_g, pts_arr, _, ang0, tx0, ty0, _, _ = wing_cache[blk]
        cands = []
        dxs = np.arange(-32, 33, 3, dtype=np.float64)
        dys = np.arange(-32, 33, 3, dtype=np.float64)
        grid_dx, grid_dy = np.meshgrid(dxs, dys, indexing="ij")
        flat_dx = grid_dx.ravel()[:, None]
        flat_dy = grid_dy.ravel()[:, None]
        for da in np.arange(-4.5, 4.6, 0.75):
            ang = ang0 + float(da)
            rad = math.radians(ang)
            ca, sa = math.cos(rad), math.sin(rad)
            for sr in (0.98, 1.0, 1.02):
                rx = tx0 + sr * (ca * pts_arr[:, 0] - sa * pts_arr[:, 1])
                ry = ty0 + sr * (sa * pts_arr[:, 0] + ca * pts_arr[:, 1])
                ix = np.clip(np.rint((rx[None, :] + flat_dx) * cad_zoom).astype(np.int32), 0, mw - 1)
                iy = np.clip(np.rint((ry[None, :] + flat_dy) * cad_zoom).astype(np.int32), 0, mh - 1)
                scores = wall_score_map[iy, ix].mean(axis=1)
                top_idx = int(np.argmax(scores))
                cands.append((float(scores[top_idx]), ang, sr, float(tx0 + flat_dx[top_idx, 0]), float(ty0 + flat_dy[top_idx, 0])))
                # Also collect any strong distinct second-best positions
                order = np.argsort(-scores)
                kept_local = [top_idx]
                for idx in order[1:]:
                    if float(scores[idx]) < float(scores[top_idx]) * 0.80:
                        break
                    if all(math.hypot(flat_dx[idx, 0] - flat_dx[k, 0], flat_dy[idx, 0] - flat_dy[k, 0]) > 10.0 for k in kept_local):
                        kept_local.append(int(idx))
                        cands.append((float(scores[idx]), ang, sr, float(tx0 + flat_dx[idx, 0]), float(ty0 + flat_dy[idx, 0])))
                        if len(kept_local) >= 4:
                            break
        cands.sort(reverse=True, key=lambda x: x[0])
        peaks: list[tuple[float, float, float, float, float]] = []
        for it in cands:
            if all(abs(it[1] - k[1]) > 1.5 or math.hypot(it[3] - k[3], it[4] - k[4]) > 8.0 for k in peaks):
                peaks.append(it)
                if len(peaks) >= 8:
                    break
        return peaks

    def wall_mean(pts_arr: np.ndarray, ang: float, sr: float, tx: float, ty: float) -> float:
        rad = math.radians(ang)
        ca, sa = math.cos(rad), math.sin(rad)
        xs = tx + sr * (ca * pts_arr[:, 0] - sa * pts_arr[:, 1])
        ys = ty + sr * (sa * pts_arr[:, 0] + ca * pts_arr[:, 1])
        ix = np.clip(np.rint(xs * cad_zoom).astype(np.int32), 0, mw - 1)
        iy = np.clip(np.rint(ys * cad_zoom).astype(np.int32), 0, mh - 1)
        return float(wall_score_map[iy, ix].mean())

    wing_pose: dict[str, list[float]] = {}
    placed_fp_pdf: dict[str, Polygon] = {}

    for blk_a, blk_b in spec["towers"]:
        peaks_a = single_peaks(blk_a)
        peaks_b = single_peaks(blk_b)
        fp_a, pts_a, _, ang0_a, _, _, _, _ = wing_cache[blk_a]
        fp_b, pts_b, _, ang0_b, _, _, _, _ = wing_cache[blk_b]

        best_pair_sc = -1e9
        best_a = list(peaks_a[0][1:])
        best_b = list(peaks_b[0][1:])
        for pa in peaks_a:
            ga = transform_pdf_geom(fp_a, pa[1], pa[2], pa[3], pa[4])
            for pb in peaks_b:
                gb = transform_pdf_geom(fp_b, pb[1], pb[2], pb[3], pb[4])
                ov = ga.intersection(gb).area / max(min(ga.area, gb.area), 1.0)
                sc = pa[0] + pb[0] - 8.0 * ov
                if sc > best_pair_sc:
                    best_pair_sc = sc
                    best_a = list(pa[1:])
                    best_b = list(pb[1:])

        wing_pose[blk_a] = best_a
        wing_pose[blk_b] = best_b
        placed_fp_pdf[blk_a] = transform_pdf_geom(fp_a, *best_a)
        placed_fp_pdf[blk_b] = transform_pdf_geom(fp_b, *best_b)

        # Three coordinated sibling fine-descent passes
        for _ in range(3):
            for blk, sib in ((blk_a, blk_b), (blk_b, blk_a)):
                fp_g, pts_arr, _, ang0, _, _, _, _ = wing_cache[blk]
                sib_fp = placed_fp_pdf[sib]
                cur = wing_pose[blk].copy()

                def eval_cur(p: list[float]) -> float:
                    gm = transform_pdf_geom(fp_g, *p)
                    ov = gm.intersection(sib_fp).area / max(min(gm.area, sib_fp.area), 1.0)
                    return wall_mean(pts_arr, *p) - 8.0 * ov

                bv = eval_cur(cur)
                for step in ([0.5, 0.01, 1.2, 1.2], [0.15, 0.003, 0.3, 0.3]):
                    imp = True
                    while imp:
                        imp = False
                        for i in range(4):
                            for sgn in (-1.0, 1.0):
                                cand = cur.copy()
                                cand[i] += sgn * step[i]
                                if i == 1 and not (0.96 <= cand[1] <= 1.04):
                                    continue
                                if i == 0 and abs(cand[0] - ang0) > 6.5:
                                    continue
                                v = eval_cur(cand)
                                if v > bv + 1e-4:
                                    bv = v
                                    cur = cand
                                    imp = True
                wing_pose[blk] = cur
                placed_fp_pdf[blk] = transform_pdf_geom(fp_g, *cur)

        ov_final = placed_fp_pdf[blk_a].intersection(placed_fp_pdf[blk_b]).area / max(min(placed_fp_pdf[blk_a].area, placed_fp_pdf[blk_b].area), 1.0)
        print(f"  [{slug}] Tower {blk_a}/{blk_b}: sibling overlap={ov_final:.4f}")
        assert ov_final < 0.01, f"{slug} {blk_a}/{blk_b} still overlaps ({ov_final:.3f})"

    # 5. Export transforms & updated compassAngle/windowBearing
    new_blocks: dict[str, dict] = {}
    for blk, cfg in fp_data["blocks"].items():
        ang_pdf, s_rel, tx_pt, ty_pt = wing_pose[blk]
        fp_g, pts_arr, s_exp, _, _, _, w, h = wing_cache[blk]
        s_pt_per_px = s_exp * s_rel
        rad_p = math.radians(ang_pdf)
        a = s_pt_per_px * math.cos(rad_p)
        b = s_pt_per_px * math.sin(rad_p)
        c = tx_pt - (a * (w / 2.0) - b * (h / 2.0))
        d = ty_pt - (b * (w / 2.0) + a * (h / 2.0))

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
        labels = [[round(a * cfg["units"][str(uid)]["labelPoint"][0] - b * cfg["units"][str(uid)]["labelPoint"][1] + c, 2),
                   round(b * cfg["units"][str(uid)]["labelPoint"][0] + a * cfg["units"][str(uid)]["labelPoint"][1] + d, 2)]
                  for uid in unit_ids]

        new_blocks[blk] = {
            "matrix": [round(a, 6), round(b, 6), round(c, 6), round(d, 6)],
            "unitIds": unit_ids,
            "labels": labels,
        }
        sc_w = wall_mean(pts_arr, ang_pdf, s_rel, tx_pt, ty_pt)
        print(f"  [{slug}] {blk}: pdf_ang={ang_pdf:.2f}° s_rel={s_rel:.3f} center=({tx_pt:.1f},{ty_pt:.1f}) pt | compass={new_compass}° | wall={sc_w:.3f}")

    transforms[slug] = {"north": layout_north, "blocks": new_blocks}
    fp_path.write_text(json.dumps(fp_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 6. QA plots
    if qa_dir is not None:
        # QA A: Brochure Fit on native un-rotated layout.png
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
                    ((a * ux - b * uy + c) * (LAYOUT_OUT_W / LAYOUT_PT_W), (b * ux + a * uy + d) * (LAYOUT_OUT_H / LAYOUT_PT_H))
                    for ux, uy in u["points"]
                ]
                all_pts_x.extend(p[0] for p in pts_px)
                all_pts_y.extend(p[1] for p in pts_px)
                dr_a.polygon(pts_px, fill=col, outline=(220, 38, 38, 220), width=2)
        comp_a = Image.alpha_composite(qa_a, ov_a).convert("RGB")
        pad = 160
        comp_a.crop((
            max(0, int(min(all_pts_x) - pad)),
            max(0, int(min(all_pts_y) - pad)),
            min(LAYOUT_OUT_W, int(max(all_pts_x) + pad)),
            min(LAYOUT_OUT_H, int(max(all_pts_y) + pad)),
        )).save(qa_dir / f"qa-brochure-fit-{slug}.png")

        # QA B: All 3 maps together (location.png + OSM blue roads + semi-transparent rotated layout.png + unit polygons)
        loc_bg = Image.open(OUT_FLOORPLANS / slug / "location.png").convert("RGBA")
        q_size = 1100
        q_span = loc_w * 0.72  # zoomed onto the site & adjacent roads
        q_ppm = q_size / q_span
        loc_ce = (loc_site[1] - lng0) * 102930.0
        loc_cn = (loc_site[0] - lat0) * 110750.0
        # Warp location.png onto 1100x1100 metric grid around CENTRES[slug]
        sc_loc = (1500.0 / loc_w) / q_ppm
        lx0 = 750.0 + (-q_span / 2.0 - loc_ce) * (1500.0 / loc_w)
        ly0 = 750.0 - (q_span / 2.0 - loc_cn) * (1500.0 / loc_w)
        base_loc = loc_bg.transform((q_size, q_size), Image.Transform.AFFINE, (sc_loc, 0, lx0, 0, sc_loc, ly0), resample=Image.Resampling.BILINEAR)

        # Warp rotated layout.png onto the same metric grid and blend at 50% opacity
        rad = math.radians(-layout_north)
        ca, sa = math.cos(rad), math.sin(rad)
        px_per_pt_out = LAYOUT_OUT_W / LAYOUT_PT_W
        py_per_pt_out = LAYOUT_OUT_H / LAYOUT_PT_H
        sc_x = (layout_scale * px_per_pt_out) / q_ppm
        sc_y = (layout_scale * py_per_pt_out) / q_ppm
        px0 = -q_span / 2.0 - page_ce
        py0 = q_span / 2.0 - page_cn
        u0 = ca * px0 - sa * py0
        v0 = -sa * px0 - ca * py0
        mat_lay = (sc_x * ca, sc_x * sa, (595.275 + layout_scale * u0) * px_per_pt_out, -sc_y * sa, sc_y * ca, (420.945 + layout_scale * v0) * py_per_pt_out)
        lay_rgba = layout_im.convert("RGBA")
        # Make white background transparent so location.png shows cleanly underneath!
        la_np = np.array(lay_rgba)
        la_np[la_np[:, :, :3].min(axis=2) > 240, 3] = 0
        # Clip outside layout_art_pt header/footer
        ax0, ay0, ax1, ay1 = spec["layout_art_pt"]
        lay_rgba = Image.fromarray(la_np, mode="RGBA")
        la_np = np.array(lay_rgba)
        la_np[: int(ay0 * py_per_pt_out), :, 3] = 0
        la_np[int(ay1 * py_per_pt_out) :, :, 3] = 0
        lay_warped = Image.fromarray(la_np, mode="RGBA").transform((q_size, q_size), Image.Transform.AFFINE, mat_lay, resample=Image.Resampling.BILINEAR, fillcolor=(0, 0, 0, 0))
        comp_b = Image.alpha_composite(base_loc, lay_warped)

        ov_b = Image.new("RGBA", (q_size, q_size), (0, 0, 0, 0))
        dr_b = ImageDraw.Draw(ov_b)

        def m_to_q(xm: float, ym: float) -> tuple[float, float]:
            return (q_size / 2.0 + xm * q_ppm, q_size / 2.0 - ym * q_ppm)

        _, osm_ways = load_osm_metric(spec["osm_wide"], slug)
        for tags, pts, wid in osm_ways:
            if tags.get("highway") and not tags.get("tunnel"):
                dr_b.line([m_to_q(x, y) for x, y in pts], fill=(37, 99, 235, 160), width=2)
        for b_idx, (blk, tb) in enumerate(new_blocks.items()):
            a, b, c, d = tb["matrix"]
            for u in fp_data["blocks"][blk]["units"].values():
                pts_q = [
                    m_to_q(*pdf_pt_to_world(a * ux - b * uy + c, b * ux + a * uy + d, -layout_north, layout_scale, page_ce, page_cn))
                    for ux, uy in u["points"]
                ]
                dr_b.polygon(pts_q, fill=(16, 185, 129, 95), outline=(15, 23, 42, 220), width=1)
        Image.alpha_composite(comp_b, ov_b).convert("RGB").save(qa_dir / f"qa-3layer-{slug}.png")

    return {
        "locationPage": spec["location_page"],
        "layoutPage": spec["layout_page"],
        "layoutCentre": [layout_lat, layout_lng],
        "layoutScale": layout_scale,
        "layoutNorth": layout_north,
        "clip": spec["layout_clip"],
        "site": loc_site,
        "width": loc_w,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--qa-dir", type=Path, default=None)
    args = parser.parse_args()

    transforms = json.loads(TRANSFORMS_PATH.read_text(encoding="utf-8"))
    results = {}
    for slug, spec in BROCHURE_SPECS.items():
        pdf_path = ensure_pdf(spec)
        doc = fitz.open(pdf_path)
        loc_site, loc_w = extract_and_align_location(slug, spec, doc, args.qa_dir)
        results[slug] = align_wings_brochure_first(slug, spec, doc, transforms, loc_site, loc_w, args.qa_dir)

    TRANSFORMS_PATH.write_text(json.dumps(transforms, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("\n=== mapProjection.ts summary ===")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
