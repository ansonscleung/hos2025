"""Build native HOS-compatible data bundles for HKHS 2026 estates (Hemma Sky and Hemma Sapphire).

Reads the parsed HKHS price list records, floorplan label coordinates, and register snapshots
from `origin/feat/hkhs-2026` (or a local directory via `--source-dir`) and writes:
  - public/data/estates/hemma-sky/{units,status,transactions,floorplan_coords}.json
  - public/data/estates/hemma-sapphire/{units,status,transactions,floorplan_coords}.json
  - public/data/hkhs-estates.json
  - updates src/estateTransforms.json with `hemma-sky` and `hemma-sapphire`
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import subprocess
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "public" / "data"
ESTATES_DIR = DATA_DIR / "estates"

SQFT_PER_SQM = 10.7639
COMPASS_8 = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"]

# Layout coordinates traced from Hemma Sky (p.25) and Hemma Sapphire (p.28) site plans:
# [x_px, y_px, north_arrow_cw_deg, max_floor]
SKY_LAYOUTS = [
    ("1A", 548, 311, 17, 40, 127, 129, None, 0),
    ("1B", 449, 414, 17, 40, 131, 133, None, 0),
    ("2A", 189, 246, -110, 40, 135, 137, None, 0),
    ("2B", 271, 337, -110, 40, 139, 141, None, 0),
]

SAPPHIRE_LAYOUTS = [
    ("1A", 222, 330, 188, 21, 30, 32, 35, 18),
    ("1B", 293, 354, 8, 21, 37, 39, 42, 19),
    ("2A", 180, 264, 4, 15, 44, 46, None, 0),
    ("2B", 262, 245, 38, 15, 48, 50, None, 0),
    ("3A", 389, 206, 8, 15, 52, 54, 56, 14),
    ("3B", 478, 201, -8, 15, 58, 60, 62, 14),
    ("4A", 625, 279, -55, 15, 64, 66, None, 0),
    ("4B", 712, 337, -16, 15, 68, 70, None, 0),
    ("5A", 526, 364, -16, 21, 72, 74, None, 0),
    ("5B", 626, 378, 58, 21, 76, 78, None, 0),
]

SKY_WINDOW_UP = ["ACEGJL", "JL", "DFHK", "HKM"]
SAPPHIRE_WINDOW_UP = [
    "EFGHCD",
    "ABHJ",
    "ABF",
    "DEF",
    "BCDE",
    "CDEF",
    "ABCH",
    "EFGH",
    "ABGH",
    "CD",
]


def window_local_angle(idx: int, letter: str, is_sky: bool) -> float:
    up = SKY_WINDOW_UP if is_sky else SAPPHIRE_WINDOW_UP
    angle = 0.0 if letter in up[idx] else 180.0
    if is_sky:
        if idx in (1, 3):
            if letter in "ACE":
                angle = 66.0 if idx == 1 else 114.0
            elif letter in "BDFG":
                angle = 246.0 if idx == 1 else 294.0
        elif idx == 2 and letter == "B":
            angle = 90.0
    else:
        if idx == 0:
            if letter in "AB":
                angle = 180.0
            elif letter in "JK":
                angle = 270.0
            elif letter in "FG":
                angle = 45.0
            else:
                angle = 0.0
        elif (idx == 1 and letter == "G") or (idx == 7 and letter in "CD"):
            angle = 90.0
        elif (
            (idx == 2 and letter == "C")
            or (idx == 8 and letter == "C")
            or (idx == 9 and letter in "EF")
        ):
            angle = 270.0
    return angle


def load_source_json(source_dir: Path | None, git_ref: str, rel_path: str):
    if source_dir is not None:
        return json.loads((source_dir / rel_path).read_text(encoding="utf-8"))
    raw = subprocess.check_output(["git", "show", f"{git_ref}:{rel_path}"], cwd=ROOT)
    return json.loads(raw.decode("utf-8"))


def to_iso_date(ddmmyyyy: str) -> str:
    return datetime.strptime(ddmmyyyy, "%d-%m-%Y").strftime("%Y-%m-%d")


def compass_dir(bearing: float) -> str:
    return COMPASS_8[round(bearing / 45.0) % 8]


def enrich_floor_units(
    raw_units: dict,
    block_idx: int,
    north_cw: float,
    is_sky: bool,
    width: int,
    height: int,
) -> dict[str, dict]:
    points_list = [u["labelPoint"] for u in raw_units.values()]
    cx = sum(p[0] for p in points_list) / max(len(points_list), 1)
    cy = sum(p[1] for p in points_list) / max(len(points_list), 1)

    enriched: dict[str, dict] = {}
    for num_str, u in sorted(raw_units.items(), key=lambda kv: int(kv[0])):
        num = int(num_str)
        letter = chr(64 + num)
        lx, ly = u["labelPoint"]
        local_win = window_local_angle(block_idx, letter, is_sky)
        win_rad = math.radians(local_win)
        wx = max(8, min(width - 8, round(lx + 28 * math.sin(win_rad))))
        wy = max(8, min(height - 8, round(ly - 28 * math.cos(win_rad))))
        bearing = round((local_win - north_cw) % 360, 1)

        pos_local = math.degrees(math.atan2(lx - cx, -(ly - cy)))
        pos_bearing = (pos_local - north_cw) % 360
        pos_dir = compass_dir(pos_bearing)
        win_dir = f"{compass_dir(bearing)} 約{round(bearing) % 360}°"

        enriched[num_str] = {
            "points": u["points"],
            "labelPoint": [lx, ly],
            "positionDir": pos_dir,
            "windowDir": win_dir,
            "windowPoint": [wx, wy],
            "windowBearing": bearing,
            "orientation": f"窗向{win_dir} · 大廈{pos_dir}面",
            "viewNote": "",
        }
    return enriched


def compute_revision(folder: Path) -> str:
    digest = hashlib.sha256()
    for name in ("status.json", "transactions.json"):
        p = folder / name
        if p.exists():
            digest.update(p.read_bytes())
    return digest.hexdigest()[:20]


def build_estate(
    *,
    slug: str,
    name: str,
    name_en: str,
    district: str,
    address: str,
    page_url: str,
    price_list_url: str,
    sales_brochure_url: str,
    price_lists: list[dict],
    layouts: list[tuple],
    is_sky: bool,
    site_north: float,
    site_scale: float,
    fp_scale: float,
    site_origin: tuple[float, float],
    hkhs_rows: list,
    plan_data: dict,
    register_data: dict,
) -> tuple[dict, dict]:
    folder = ESTATES_DIR / slug
    folder.mkdir(parents=True, exist_ok=True)

    prefix = "sky" if is_sky else "sapphire"
    estate_rows = [r for r in hkhs_rows if r[0].startswith(prefix)]
    blocks_order = [row[0] for row in layouts]

    blocks_meta: dict[str, dict] = {}
    unit_records: list[dict] = []
    for block in blocks_order:
        b_rows = [r for r in estate_rows if r[1] == block]
        floors = sorted({r[2] for r in b_rows}, reverse=True)
        unit_nums = sorted({ord(r[3]) - 64 for r in b_rows})
        blocks_meta[block] = {
            "totalUnits": len(b_rows),
            "floors": floors,
            "unitNumbers": unit_nums,
        }
        for source, blk, floor, letter, area_sqft, price, page in b_rows:
            area_sqm = round(area_sqft / SQFT_PER_SQM, 1)
            pl_no = int(source[-1])
            unit_records.append(
                {
                    "id": f"{blk}-{floor}-{letter}",
                    "block": blk,
                    "floor": floor,
                    "unit": ord(letter) - 64,
                    "unitLabel": letter,
                    "areaSqm": area_sqm,
                    "areaSqft": area_sqft,
                    "price": price,
                    "pricePerSqm": round(price / area_sqm),
                    "pricePerSqft": round(price / area_sqft),
                    "priceListNo": pl_no,
                    "priceListPage": page,
                }
            )

    unit_records.sort(key=lambda u: (blocks_order.index(u["block"]), -u["floor"], u["unit"]))

    latest_pl = price_lists[0]
    units_payload = {
        "slug": slug,
        "estate": name,
        "estateEn": name_en,
        "district": district,
        "address": address,
        "scheme": "房協資助出售房屋 2026",
        "priceListNo": latest_pl["no"],
        "priceListDate": latest_pl["date"],
        "sourceUrl": price_list_url,
        "totalUnits": len(unit_records),
        "blocks": blocks_meta,
        "units": unit_records,
    }
    (folder / "units.json").write_text(
        json.dumps(units_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    # Register & status
    reg_records = register_data.get("records", {})
    reg_url = register_data.get("url")
    updated_raw = register_data.get("updated") or ""
    if updated_raw:
        dt = datetime.fromisoformat(updated_raw)
        updated_iso = dt.strftime("%Y-%m-%dT%H:%M:00+08:00")
        updated_text = f"{dt.year}年{dt.month}月{dt.day}日 {dt:%H:%M}"
    else:
        updated_iso = f"{latest_pl['date']}T14:00:00+08:00"
        dt = datetime.fromisoformat(latest_pl["date"])
        updated_text = f"{dt.year}年{dt.month}月{dt.day}日 價單"

    status_units: dict[str, str] = {}
    tx_units: dict[str, list[dict]] = {}
    block_stats: dict[str, dict] = {
        b: {
            "selected": 0,
            "available": 0,
            "sold": 0,
            "total": blocks_meta[b]["totalUnits"],
            "sourceUrl": reg_url or price_list_url,
            "lastUpdatedIso": updated_iso,
        }
        for b in blocks_order
    }

    for u in unit_records:
        reg_key = f"{u['block']}-{u['floor']}{u['unitLabel']}"
        rec = reg_records.get(reg_key)
        if rec and rec.get("status") == 1:
            st = "sold"
        elif rec and rec.get("status") == 2:
            st = "selected"
        else:
            st = "available"
        status_units[u["id"]] = st
        block_stats[u["block"]][st] += 1
        if rec:
            tx_units[u["id"]] = [
                {
                    "date": to_iso_date(rec["date"]),
                    "price": u["price"],
                    "page": rec["page"],
                }
            ]

    fetched_at = datetime.now().strftime("%Y-%m-%dT%H:%M:%S+08:00")
    total_avail = sum(s["available"] for s in block_stats.values())
    total_sold = sum(s["sold"] for s in block_stats.values())
    total_selected = sum(s["selected"] for s in block_stats.values())

    status_payload = {
        "slug": slug,
        "estate": name,
        "scheme": "房協資助出售房屋 2026",
        "lastUpdatedText": updated_text,
        "lastUpdatedIso": updated_iso,
        "fetchedAtIso": fetched_at,
        "totalUnits": len(unit_records),
        "totalSelected": total_selected,
        "totalAvailable": total_avail,
        "totalSold": total_sold,
        "quotas": {},
        "blocks": block_stats,
        "units": status_units,
    }
    (folder / "status.json").write_text(
        json.dumps(status_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    tx_payload = {"sourceUrl": reg_url or "", "units": tx_units}
    (folder / "transactions.json").write_text(
        json.dumps(tx_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    # Floorplan coordinates & estate layout transforms
    fp_blocks: dict[str, dict] = {}
    transform_blocks: dict[str, dict] = {}
    ox, oy = site_origin

    for idx, (block, lx, ly, north_raw, max_floor, p_1f, p_typ, p_top, top_min) in enumerate(layouts):
        north_cw = north_raw % 360
        typ_plan = plan_data[str(p_typ)]
        typ_units = enrich_floor_units(
            typ_plan["units"], idx, north_cw, is_sky, typ_plan["width"], typ_plan["height"]
        )

        # Build floor variants (1/F and optional upper setback floors)
        variants = []
        p1_plan = plan_data[str(p_1f)]
        p1_units = enrich_floor_units(
            p1_plan["units"], idx, north_cw, is_sky, p1_plan["width"], p1_plan["height"]
        )
        typical_keys = set(typ_units.keys())
        p1_removed = sorted(int(k) for k in typical_keys - set(p1_units.keys()))
        variants.append(
            {
                "minFloor": 1,
                "maxFloor": 1,
                "kind": "podium",
                "label": "1樓",
                "image": f"floorplans/{slug}/{p_1f}.webp",
                "removedUnits": p1_removed,
                "width": p1_plan["width"],
                "height": p1_plan["height"],
                "compassAngle": north_cw,
                "units": p1_units,
            }
        )

        if p_top is not None:
            top_plan = plan_data[str(p_top)]
            top_units = enrich_floor_units(
                top_plan["units"], idx, north_cw, is_sky, top_plan["width"], top_plan["height"]
            )
            top_removed = sorted(int(k) for k in typical_keys - set(top_units.keys()))
            variants.append(
                {
                    "minFloor": top_min,
                    "maxFloor": max_floor,
                    "kind": "roof",
                    "label": f"{top_min}–{max_floor}樓",
                    "image": f"floorplans/{slug}/{p_top}.webp",
                    "removedUnits": top_removed,
                    "width": top_plan["width"],
                    "height": top_plan["height"],
                    "compassAngle": north_cw,
                    "units": top_units,
                }
            )

        fp_blocks[block] = {
            "image": f"floorplans/{slug}/{p_typ}.webp",
            "width": typ_plan["width"],
            "height": typ_plan["height"],
            "compassAngle": north_cw,
            "units": typ_units,
            "floorVariants": variants,
        }

        # Map block floorplan into the 1190.55 x 841.89 layout coordinate space centred at (595.275, 420.945).
        cx_layout = 595.275 + (lx - ox)
        cy_layout = 420.945 + (ly - oy)
        theta = math.radians(site_north - north_raw)
        scale_ratio = site_scale / fp_scale
        a = scale_ratio * math.cos(theta)
        b = scale_ratio * math.sin(theta)
        w2 = typ_plan["width"] / 2.0
        h2 = typ_plan["height"] / 2.0
        c = cx_layout - (a * w2 - b * h2)
        d = cy_layout - (b * w2 + a * h2)

        unit_ids = sorted(int(k) for k in typ_units.keys())
        labels = []
        for uid in unit_ids:
            px, py = typ_units[str(uid)]["labelPoint"]
            labels.append([round(a * px - b * py + c, 2), round(b * px + a * py + d, 2)])

        transform_blocks[block] = {
            "matrix": [round(a, 6), round(b, 6), round(c, 6), round(d, 6)],
            "unitIds": unit_ids,
            "labels": labels,
        }

    coords_payload = {
        "isPlaceholder": False,
        "note": f"已從 {name} 官方售樓說明書擷取各座標準層及特色層平面圖與單位座標。",
        "blocks": fp_blocks,
    }
    (folder / "floorplan_coords.json").write_text(
        json.dumps(coords_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    index_entry = {
        "revision": compute_revision(folder),
        "registerFailed": False,
        "statusFailed": False,
        "slug": slug,
        "schemeId": "hkhs2026",
        "name": name,
        "nameEn": name_en,
        "district": district,
        "address": address,
        "pageUrl": page_url,
        "priceListUrl": price_list_url,
        "salesBrochureUrl": sales_brochure_url,
        "blocks": blocks_order,
        "blockStyle": "tower",
        "flatStyle": "letter",
        "salesMode": "register",
        "salesStarted": bool(reg_url),
        "priceLists": price_lists,
        "totalUnits": len(unit_records),
        "totalAvailable": total_avail,
        "totalSold": total_sold,
        "totalSelected": total_selected,
        "lastUpdatedText": updated_text,
        "lastUpdatedIso": updated_iso,
    }
    transform_entry = {"north": site_north, "blocks": transform_blocks}
    return index_entry, transform_entry


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path, help="Optional local folder containing hkhs.json, planData.json, sky.json, sapphire.json")
    parser.add_argument("--git-ref", default="origin/feat/hkhs-2026", help="Git ref to read source HKHS data from")
    args = parser.parse_args()

    hkhs_rows = load_source_json(args.source_dir, args.git_ref, "src/hkhs.json")
    plan_data = load_source_json(args.source_dir, args.git_ref, "src/planData.json")
    sky_reg = load_source_json(args.source_dir, args.git_ref, "public/data/hkhs/sky.json")
    sapphire_reg = load_source_json(args.source_dir, args.git_ref, "public/data/hkhs/sapphire.json")

    sky_entry, sky_tf = build_estate(
        slug="hemma-sky",
        name="翱然",
        name_en="Hemma Sky",
        district="啟德",
        address="沐禮街3號",
        page_url="https://hemmasky.hkhs.com/",
        price_list_url="https://hemmasky.hkhs.com/api/uploads/Updates/Hemma%20Sky_Price%20List%20No.1.pdf",
        sales_brochure_url="https://hemmasky.hkhs.com/api/uploads/Updates/Hemma%20Sky%20Sales%20Brochure.pdf",
        price_lists=[
            {
                "no": 1,
                "date": "2026-12-17",
                "url": "https://hemmasky.hkhs.com/api/uploads/Updates/Hemma%20Sky_Price%20List%20No.1.pdf",
            }
        ],
        layouts=SKY_LAYOUTS,
        is_sky=True,
        site_north=-41,
        site_scale=3.8,
        fp_scale=20.0,
        site_origin=(450.0, 310.0),
        hkhs_rows=hkhs_rows,
        plan_data=plan_data,
        register_data=sky_reg,
    )

    sapphire_entry, sapphire_tf = build_estate(
        slug="hemma-sapphire",
        name="灝然",
        name_en="Hemma Sapphire",
        district="觀塘（北部）",
        address="安禧街21號",
        page_url="https://hemmasapphire.hkhs.com/tc/",
        price_list_url="https://hemmasapphire.hkhs.com/download/pricelist/Hemma%20Sapphire_PL2.pdf",
        sales_brochure_url="https://hemmasapphire.hkhs.com/download/brochure/Hemma%20Sapphire_SB_20261211.pdf",
        price_lists=[
            {
                "no": 2,
                "date": "2026-12-17",
                "url": "https://hemmasapphire.hkhs.com/download/pricelist/Hemma%20Sapphire_PL2.pdf",
            },
            {
                "no": 1,
                "date": "2026-08-20",
                "url": "https://hemmasapphire.hkhs.com/download/pricelist/Hemma%20Sapphire_PL1.pdf",
            },
        ],
        layouts=SAPPHIRE_LAYOUTS,
        is_sky=False,
        site_north=90,
        site_scale=3.55,
        fp_scale=25.0,
        site_origin=(450.0, 300.0),
        hkhs_rows=hkhs_rows,
        plan_data=plan_data,
        register_data=sapphire_reg,
    )

    entries = [sky_entry, sapphire_entry]
    latest = max(entries, key=lambda e: e["lastUpdatedIso"])
    master = {
        "scheme": "房協資助出售房屋 2026",
        "schemeEn": "HKHS 2026",
        "lastUpdatedText": latest["lastUpdatedText"],
        "lastUpdatedIso": latest["lastUpdatedIso"],
        "totalUnits": sum(e["totalUnits"] for e in entries),
        "totalAvailable": sum(e["totalAvailable"] for e in entries),
        "totalSold": sum(e["totalSold"] for e in entries),
        "totalSelected": sum(e["totalSelected"] for e in entries),
        "estates": entries,
    }
    (DATA_DIR / "hkhs-estates.json").write_text(
        json.dumps(master, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    transforms_path = ROOT / "src" / "estateTransforms.json"
    transforms = json.loads(transforms_path.read_text(encoding="utf-8"))
    transforms["hemma-sky"] = sky_tf
    transforms["hemma-sapphire"] = sapphire_tf
    transforms_path.write_text(
        json.dumps(transforms, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    for e in entries:
        print(
            f"[{e['slug']}] {e['totalUnits']} units | "
            f"avail {e['totalAvailable']} | selected {e['totalSelected']} | sold {e['totalSold']}"
        )


if __name__ == "__main__":
    main()
