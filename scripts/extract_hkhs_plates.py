"""Extract and align official HKHS Sales Brochure plates (layout, location, legend).

Reads cached PDFs (.cache/HemmaSky.pdf, .cache/HemmaSapphire.pdf) — downloading them
from official HKHS sites if missing — and aligns them against cached OSM road/building
geometries + src/estateTransforms.json so that:
  - public/floorplans/{slug}/layout.png    matches sceneCentres.json (north=0, scale=3.0)
  - public/floorplans/{slug}/location.png  is a North-up square matching `site` & `width`
  - public/floorplans/{slug}/legend.png    contains the clean Location Plan Notation box

Prints exact `mapProjection.ts` parameters (site, width, page, clip) and `EstatePlan`
layout page numbers, and optionally renders QA verification overlays via `--qa-dir`.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.request import Request, urlopen

import numpy as np
import pymupdf as fitz
from PIL import Image, ImageDraw
from shapely.geometry import Polygon

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / ".cache"
OUT_FLOORPLANS = ROOT / "public" / "floorplans"
CENTRES = json.loads((ROOT / "src" / "sceneCentres.json").read_text(encoding="utf-8"))
TRANSFORMS = json.loads((ROOT / "src" / "estateTransforms.json").read_text(encoding="utf-8"))

LAYOUT_W = 2381
LAYOUT_H = 1684
LAYOUT_PT_W = 1190.55
LAYOUT_PT_H = 841.89
LAYOUT_SCALE = 3.0  # matches mapProjection.ts for HKHS estates

BROCHURE_SPECS = {
    "hemma-sky": {
        "pdf": "HemmaSky.pdf",
        "url": "https://hemmasky.hkhs.com/api/uploads/Updates/Hemma%20Sky%20Sales%20Brochure.pdf",
        "referer": "https://hemmasky.hkhs.com/",
        "osm_buildings": "hkhs-sky.osm",
        "osm_wide": "hkhs-sky-wide.osm",
        "building_ways": ["1337657193", "1337657192"],
        "layout_page": 25,
        # Excludes top header ("LAYOUT PLAN...") and bottom completion/scale footer
        "layout_crop_pt": (52.0, 125.0, 1130.0, 665.0),
        "layout_init_ang_deg": 46.1,  # PDF N arrow points (-11.15, -10.74) -> +46.1 deg clockwise brings North UP
        "layout_init_ppm_pt": 5.103,  # 20M = 102.06pt
        # Four rough block centers in PDF pt coordinates for initial placement
        "layout_init_pts_pdf": {
            "1A": (765.0, 315.0),
            "1B": (555.0, 535.0),
            "2A": (378.0, 518.0),
            "2B": (222.0, 318.0),
        },
        "location_page": 16,
        # Square crop centered on exact PDF map frame (85.3, 122.2, 555.8, 590.3) -> 470.5 x 470.5 pt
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
        "layout_page": 28,
        "layout_crop_pt": (46.0, 106.0, 1146.0, 728.0),
        "layout_init_ang_deg": -90.0,  # PDF N arrow points right (+x) -> -90 deg clockwise brings North UP
        "layout_init_ppm_pt": 4.056,  # 15m = 60.84pt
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
        # Square crop centered vertically on the red dashed site within frame (71.3, 108.2, 539.1, 664.9)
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


def block_centres_m(slug: str) -> dict[str, tuple[float, float]]:
    tr = TRANSFORMS[slug]
    out: dict[str, tuple[float, float]] = {}
    for blk, tb in tr["blocks"].items():
        pts_m = [((x - 595.275) / LAYOUT_SCALE, (420.945 - y) / LAYOUT_SCALE) for x, y in tb["labels"]]
        out[blk] = (float(np.mean([p[0] for p in pts_m])), float(np.mean([p[1] for p in pts_m])))
    return out


def fit_similarity_init(
    pdf_pts: dict[str, tuple[float, float]],
    world_pts: dict[str, tuple[float, float]],
) -> tuple[float, float, float, float]:
    """Fit similarity transform mapping pdf (x, -y) -> world (east_m, north_m)."""
    keys = sorted(set(pdf_pts) & set(world_pts))
    src = np.array([[pdf_pts[k][0], -pdf_pts[k][1]] for k in keys], dtype=np.float64)
    dst = np.array([[world_pts[k][0], world_pts[k][1]] for k in keys], dtype=np.float64)
    src_m = src.mean(axis=0)
    dst_m = dst.mean(axis=0)
    ds = src - src_m
    dt = dst - dst_m
    num_a = np.sum(ds[:, 0] * dt[:, 0] + ds[:, 1] * dt[:, 1])
    num_b = np.sum(ds[:, 0] * dt[:, 1] - ds[:, 1] * dt[:, 0])
    den = np.sum(ds[:, 0] ** 2 + ds[:, 1] ** 2)
    a, b = num_a / den, num_b / den
    scale = math.hypot(a, b)
    ang_ccw = math.degrees(math.atan2(b, a))
    # PDF coords: u_x = x, u_y = -y -> east = scale*(cos*dx - sin*dy), ...
    # Map center pdf(0,0) -> (cx0, cy0) world
    e0 = dst_m[0] - (a * src_m[0] - b * src_m[1])
    n0 = dst_m[1] - (b * src_m[0] + a * src_m[1])
    return 1.0 / scale, -ang_ccw, float(e0), float(n0)


def extract_and_align_layout(slug: str, spec: dict, doc: fitz.Document, qa_dir: Path | None) -> list[list[float]]:
    page = doc[spec["layout_page"] - 1]
    crop = spec["layout_crop_pt"]
    clip_rect = fitz.Rect(*crop)

    # Render PDF crop at high res (4x pt) for crisp final output, and 2x for fast matching
    hi_scale = 4.0
    pix_hi = page.get_pixmap(matrix=fitz.Matrix(hi_scale, hi_scale), clip=clip_rect, alpha=False)
    im_hi = Image.frombytes("RGB", [pix_hi.width, pix_hi.height], pix_hi.samples)

    # Crop-local pixels -> PDF points: x_pdf = crop[0] + px_crop / match_zoom
    # Build matching grid in world metres around site centre (side = 260m at 2.0 px/m => 520x520)
    _, osm_ways = load_osm_metric(spec["osm_buildings"], slug)
    target_set = set(spec["building_ways"])
    bld_polys = [Polygon(pts) for _, pts, wid in osm_ways if wid in target_set and len(pts) >= 4]
    fp_data = json.loads((ROOT / "public" / "data" / "estates" / slug / "floorplan_coords.json").read_text(encoding="utf-8"))

    # Render OSM building outlines + unit boundary outlines at 2.0 px/m on a 520x520 target grid (-130..+130 m)
    m_size = 520
    m_ppm = 2.0
    ref_im = Image.new("L", (m_size, m_size), 0)
    ref_dr = ImageDraw.Draw(ref_im)

    def m_to_ref(x_m: float, y_m: float) -> tuple[float, float]:
        return (m_size / 2.0 + x_m * m_ppm, m_size / 2.0 - y_m * m_ppm)

    for bp in bld_polys:
        ref_dr.polygon([m_to_ref(x, y) for x, y in bp.exterior.coords], outline=255, width=3)
    for blk, tb in TRANSFORMS[slug]["blocks"].items():
        a, b, c, d = tb["matrix"]
        for u in fp_data["blocks"][blk]["units"].values():
            pts_ref = []
            for px_u, py_u in u["points"]:
                lx = a * px_u - b * py_u + c
                ly = b * px_u + a * py_u + d
                xm = (lx - 595.275) / LAYOUT_SCALE
                ym = (420.945 - ly) / LAYOUT_SCALE
                pts_ref.append(m_to_ref(xm, ym))
            ref_dr.polygon(pts_ref, outline=180, width=2)

    ref_arr = np.array(ref_im, dtype=np.float32) / 255.0

    # Downsample im_hi to 2x pt (1/2 of hi_scale = 2.0 px/pt) for fast edge matching
    im_2x = im_hi.resize((im_hi.width // 2, im_hi.height // 2), Image.Resampling.BILINEAR)
    arr_2x = np.array(im_2x, dtype=np.uint8)
    ink_2x = ((arr_2x.min(axis=2) < 155) & ((arr_2x.max(axis=2).astype(int) - arr_2x.min(axis=2).astype(int)) < 40))
    ink_2x = binary_dilate(ink_2x, 1).astype(np.uint8) * 255
    ink_pil = Image.fromarray(ink_2x, mode="L")

    # Initial transform from block centers, then clamp/guide by known North arrow & scale bar
    ppm_fit, ang_fit, e_pdf0, n_pdf0 = fit_similarity_init(spec["layout_init_pts_pdf"], block_centres_m(slug))
    ang_cw0 = spec["layout_init_ang_deg"]
    # If fitted rotation agrees within 25 deg with PDF N arrow, refine; otherwise trust N arrow + recompute translation
    if abs(((ang_fit - ang_cw0 + 180) % 360) - 180) > 20:
        ang_fit = ang_cw0
    ppm_pt0 = spec["layout_init_ppm_pt"]
    # Map center of crop -> approximate world coordinate using best tower correspondences
    centres_m = block_centres_m(slug)
    keys = sorted(set(spec["layout_init_pts_pdf"]) & set(centres_m))
    rad0 = math.radians(ang_fit)
    c0, s0 = math.cos(rad0), math.sin(rad0)
    shifts = []
    cx_crop_pt = 0.5 * (crop[0] + crop[2])
    cy_crop_pt = 0.5 * (crop[1] + crop[3])
    for k in keys:
        px, py = spec["layout_init_pts_pdf"][k]
        dx_m = (px - cx_crop_pt) / ppm_pt0
        dy_m = -(py - cy_crop_pt) / ppm_pt0
        rot_e = dx_m * c0 + dy_m * s0
        rot_n = -dx_m * s0 + dy_m * c0
        shifts.append((centres_m[k][0] - rot_e, centres_m[k][1] - rot_n))
    ce0 = float(np.mean([p[0] for p in shifts]))
    cn0 = float(np.mean([p[1] for p in shifts]))

    def eval_layout(ang_cw: float, ppm_pt: float, ce: float, cn: float) -> float:
        # Build PIL affine inverse matrix mapping ref grid pixel (rx, ry) -> ink_pil pixel (ix, iy)
        # World metre at (rx, ry): xm = (rx - m_size/2)/m_ppm, ym = (m_size/2 - ry)/m_ppm
        # Rotate clockwise by -ang_cw around (ce, cn) back to PDF frame:
        rad = math.radians(ang_cw)
        ca, sa = math.cos(rad), math.sin(rad)
        sc = (ppm_pt * 2.0) / m_ppm  # 2x crop px per ref px
        # pdf_pt wrt crop center: dx_pt = ppm_pt*(ca*(xm-ce) - sa*(ym-cn)), dy_up = ppm_pt*(sa*(xm-ce) + ca*(ym-cn))
        # Crop pixel (2x): ix = (cx_crop_pt - crop[0])*2 + dx_pt*2, iy = (cy_crop_pt - crop[1])*2 - dy_up*2
        # Substitute xm = (rx - H)/m_ppm, ym = (H - ry)/m_ppm where H = m_size/2:
        half_m = (m_size / 2.0) / m_ppm
        cx2 = (cx_crop_pt - crop[0]) * 2.0
        cy2 = (cy_crop_pt - crop[1]) * 2.0
        # dx_m = ((rx)/m_ppm - half_m - ce), dy_m = (half_m - ry/m_ppm - cn)
        # ix = sc*(ca*rx + sa*ry) + ix0
        a_m = sc * ca
        b_m = sc * sa
        d_m = sc * sa
        e_m = -sc * ca  # wait: dy_up -> -iy so signs flip; derive explicitly:
        # Verify by two derivatives:
        # d(ix)/d(rx) = +(ppm_pt*2/m_ppm)*ca
        # d(ix)/d(ry) = -(ppm_pt*2/m_ppm)*(-sa) = +(ppm_pt*2/m_ppm)*sa
        # d(iy)/d(rx) = -(ppm_pt*2/m_ppm)*sa
        # d(iy)/d(ry) = -(ppm_pt*2/m_ppm)*ca*(-1) = +(ppm_pt*2/m_ppm)*ca
        px0_m = -half_m - ce
        py0_m = half_m - cn
        c_m = cx2 + (ppm_pt * 2.0) * (ca * px0_m - sa * py0_m)
        f_m = cy2 - (ppm_pt * 2.0) * (sa * px0_m + ca * py0_m)
        warped = ink_pil.transform(
            (m_size, m_size),
            Image.Transform.AFFINE,
            (a_m, b_m, c_m, -d_m, ca * sc, f_m),
            resample=Image.Resampling.BILINEAR,
            fillcolor=0,
        )
        w_arr = np.array(warped, dtype=np.float32) / 255.0
        return float(np.sum(ref_arr * w_arr))

    # Coarse grid search over translation & angle
    best_sc = -1e9
    best_prm = [ang_fit, ppm_pt0, ce0, cn0]
    for da in (-2.0, -1.0, 0.0, 1.0, 2.0):
        for ds in (0.985, 1.0, 1.015):
            for de in (-6.0, -3.0, 0.0, 3.0, 6.0):
                for dn in (-6.0, -3.0, 0.0, 3.0, 6.0):
                    p = [ang_fit + da, ppm_pt0 * ds, ce0 + de, cn0 + dn]
                    v = eval_layout(*p)
                    if v > best_sc:
                        best_sc = v
                        best_prm = p

    # Fine coordinate descent
    cur = best_prm
    bv = best_sc
    for step in ([1.0, 0.04, 1.5, 1.5], [0.3, 0.015, 0.4, 0.4], [0.1, 0.005, 0.15, 0.15]):
        improved = True
        while improved:
            improved = False
            for i in range(4):
                for sgn in (-1.0, 1.0):
                    cand = cur.copy()
                    cand[i] += sgn * step[i]
                    if i == 1 and not (ppm_pt0 * 0.90 <= cand[1] <= ppm_pt0 * 1.10):
                        continue
                    v = eval_layout(*cand)
                    if v > bv + 1e-3:
                        bv = v
                        cur = cand
                        improved = True

    ang_cw, ppm_pt, ce, cn = cur
    print(f"[{slug}] Layout fit: ang={ang_cw:.2f}°, scale={ppm_pt:.3f} pt/m (init {ppm_pt0:.3f}), crop_centre=({ce:.2f}m, {cn:.2f}m), score={bv:.1f}")

    # Warp im_hi onto final 2381 x 1684 layout.png
    # For layout pixel (lx, ly): xm = (lx*(1190.55/2381) - 595.275)/3.0, ym = (420.945 - ly*(841.89/1684))/3.0
    m_per_lpx_x = (LAYOUT_PT_W / LAYOUT_W) / LAYOUT_SCALE
    m_per_lpx_y = (LAYOUT_PT_H / LAYOUT_H) / LAYOUT_SCALE
    xm_l0 = (-595.275) / LAYOUT_SCALE
    ym_l0 = 420.945 / LAYOUT_SCALE

    rad = math.radians(ang_cw)
    ca, sa = math.cos(rad), math.sin(rad)
    sc_x = ppm_pt * hi_scale * m_per_lpx_x
    sc_y = ppm_pt * hi_scale * m_per_lpx_y
    cx_hi = (cx_crop_pt - crop[0]) * hi_scale
    cy_hi = (cy_crop_pt - crop[1]) * hi_scale
    px0 = xm_l0 - ce
    py0 = ym_l0 - cn
    mat = (
        sc_x * ca,
        sc_y * sa,
        cx_hi + ppm_pt * hi_scale * (ca * px0 - sa * py0),
        -sc_x * sa,
        sc_y * ca,
        cy_hi - ppm_pt * hi_scale * (sa * px0 + ca * py0),
    )
    layout_im = im_hi.transform(
        (LAYOUT_W, LAYOUT_H),
        Image.Transform.AFFINE,
        mat,
        resample=Image.Resampling.BICUBIC,
        fillcolor=(255, 255, 255),
    )
    out_path = OUT_FLOORPLANS / slug / "layout.png"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    layout_im.save(out_path, optimize=True)

    # Forward-map the 4 corners of im_hi -> layout.png percentage clip polygon
    a_fwd = mat[0]; b_fwd = mat[1]; c_fwd = mat[2]
    d_fwd = mat[3]; e_fwd = mat[4]; f_fwd = mat[5]
    det = a_fwd * e_fwd - b_fwd * d_fwd
    clip_pct = []
    for ix, iy in ((0, 0), (im_hi.width, 0), (im_hi.width, im_hi.height), (0, im_hi.height)):
        u = ix - c_fwd; v = iy - f_fwd
        lx = (e_fwd * u - b_fwd * v) / det
        ly = (-d_fwd * u + a_fwd * v) / det
        clip_pct.append([round(max(0.0, min(100.0, lx / LAYOUT_W * 100.0)), 1), round(max(0.0, min(100.0, ly / LAYOUT_H * 100.0)), 1)])

    if qa_dir is not None:
        qa = layout_im.convert("RGBA")
        ov = Image.new("RGBA", qa.size, (0, 0, 0, 0))
        dr = ImageDraw.Draw(ov)

        def m_to_lpx(xm: float, ym: float) -> tuple[float, float]:
            return ((595.275 + LAYOUT_SCALE * xm) * (LAYOUT_W / LAYOUT_PT_W), (420.945 - LAYOUT_SCALE * ym) * (LAYOUT_H / LAYOUT_PT_H))

        for bp in bld_polys:
            dr.polygon([m_to_lpx(x, y) for x, y in bp.exterior.coords], outline=(220, 38, 38, 240), width=4)
        for blk, tb in TRANSFORMS[slug]["blocks"].items():
            a, b, c, d = tb["matrix"]
            for u in fp_data["blocks"][blk]["units"].values():
                pts_px = [
                    ((a * px_u - b * py_u + c) * (LAYOUT_W / LAYOUT_PT_W), (b * px_u + a * py_u + d) * (LAYOUT_H / LAYOUT_PT_H))
                    for px_u, py_u in u["points"]
                ]
                dr.polygon(pts_px, fill=(16, 185, 129, 70), outline=(15, 23, 42, 220), width=2)
        Image.alpha_composite(qa, ov).convert("RGB").save(qa_dir / f"qa-layout-{slug}.png")

    return clip_pct


def extract_and_align_location(slug: str, spec: dict, doc: fitz.Document, qa_dir: Path | None) -> tuple[list[float], float]:
    page = doc[spec["location_page"] - 1]

    # Save clean legend.png
    leg_pix = page.get_pixmap(matrix=fitz.Matrix(3.0, 3.0), clip=fitz.Rect(*spec["legend_crop_pt"]), alpha=False)
    leg_im = Image.frombytes("RGB", [leg_pix.width, leg_pix.height], leg_pix.samples)
    leg_path = OUT_FLOORPLANS / slug / "legend.png"
    leg_im.save(leg_path, optimize=True)

    # Render square location.png (~1500x1500 px)
    loc_rect = fitz.Rect(*spec["location_crop_pt"])
    zoom = 1500.0 / loc_rect.width
    loc_pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=loc_rect, alpha=False)
    # Force exact square size
    loc_im = Image.frombytes("RGB", [loc_pix.width, loc_pix.height], loc_pix.samples).resize((1500, 1500), Image.Resampling.LANCZOS)
    loc_path = OUT_FLOORPLANS / slug / "location.png"
    loc_im.save(loc_path, optimize=True)

    # Rasterize dark linework of location.png at matching size 750x750
    m_size = 750
    arr = np.array(loc_im.resize((m_size, m_size), Image.Resampling.BILINEAR), dtype=np.uint8)
    # Non-white grey/black road & building lines (exclude bright red dashed border by checking low saturation)
    dark = (arr.max(axis=2) < 175) & ((arr.max(axis=2).astype(int) - arr.min(axis=2).astype(int)) < 45)
    dark_arr = binary_dilate(dark, 1).astype(np.float32)

    # Load wide OSM roads & buildings in metric coords relative to CENTRES[slug]
    _, osm_ways = load_osm_metric(spec["osm_wide"], slug)
    init_w = spec["location_init_width_m"]

    # Approximate site centre offset in location.png from red dashed development boundary pixels
    red_mask = (arr[:, :, 0].astype(int) - arr[:, :, 2].astype(int) > 65) & (arr[:, :, 0] > 140)
    rys, rxs = np.where(red_mask)
    if len(rxs) > 20:
        rx_frac = float(np.mean(rxs)) / m_size - 0.5  # >0 means site is east of image centre -> img centre is west
        ry_frac = float(np.mean(rys)) / m_size - 0.5  # >0 means site is south of image centre -> img centre is north
        ce0 = -rx_frac * init_w
        cn0 = ry_frac * init_w
    else:
        ce0, cn0 = 0.0, 0.0

    # Include OSM highways & building outlines inside ±600m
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
        ref_arr = np.array(ref, dtype=np.float32) / 255.0
        return float(np.sum(ref_arr * dark_arr))

    # Coarse search ±40m, width ±25m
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

    # Fine coordinate descent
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
    print(f"[{slug}] Location fit: site=[{site_lat}, {site_lng}], width={width_round}m (init {init_w}m), offset=({ce:.1f}m, {cn:.1f}m), score={bv:.1f}")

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

    results = {}
    for slug, spec in BROCHURE_SPECS.items():
        pdf_path = ensure_pdf(spec)
        doc = fitz.open(pdf_path)
        clip_pct = extract_and_align_layout(slug, spec, doc, args.qa_dir)
        site, width_m = extract_and_align_location(slug, spec, doc, args.qa_dir)
        clip_str = ",".join(f"{x}% {y}%" for x, y in clip_pct)
        results[slug] = {
            "locationPage": spec["location_page"],
            "layoutPage": spec["layout_page"],
            "site": site,
            "width": width_m,
            "clip": clip_str,
        }
    print("\n=== mapProjection.ts / EstatePlan.tsx summary ===")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
