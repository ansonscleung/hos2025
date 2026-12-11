#!/usr/bin/env python3
"""Parse HKHA HOS 2025 Price List PDFs into public/data/estates/<slug>/units.json."""

from __future__ import annotations

import argparse
import io
import json
import re
from collections import defaultdict
from pathlib import Path

import pdfplumber
import requests

from estates import ESTATES, get_estate

ROOT = Path(__file__).resolve().parent.parent
DATA_ESTATES_DIR = ROOT / "public" / "data" / "estates"

ROW_RE = re.compile(
    r"^([G\d]+)\s+(\d+)\s+([\d.]+)\s+\((\d+)\)\s+([\d,]+)\s+([\d,]+)\s+\(([\d,]+)\)"
)
TOTAL_FLATS_RE = re.compile(
    r"Number of Flats for Sale[\s\S]*?\n\s*([\d,]+)\s*\n",
    re.IGNORECASE,
)
DATE_RE = re.compile(r"(\d{1,2})-(\d{1,2})-(\d{4})")
PRICE_LIST_NO_RE = re.compile(r"Price List No\.\s*(\d+)")


def detect_block(lines: list[str]) -> str | None:
    """Detect Block A..F from rotated or standard HKHA price list headers."""
    valid_blocks = {"A", "B", "C", "D", "E", "F"}
    for idx, line in enumerate(lines):
        if line in valid_blocks and idx + 1 < len(lines) and "kcolB" in lines[idx + 1]:
            return line
        m = re.search(r"\bBlock\s+([A-F])\b", line)
        if m:
            return m.group(1)
        m_zh = re.match(r"^([A-F])座$", line)
        if m_zh:
            return m_zh.group(1)
    return None


def resolve_pdf_source(estate: dict, pdf_dir: Path | None) -> str | Path:
    if pdf_dir is not None:
        candidates = [pdf_dir / f"price_{estate['slug']}.pdf"]
        if estate["slug"] == "ying-fai":
            candidates.append(pdf_dir / "price_list.pdf")
        for candidate in candidates:
            if candidate.exists():
                return candidate
    return estate["priceListUrl"]


def parse_price_list(estate: dict, pdf_source: str | Path) -> dict:
    """Download (if URL) or open local price list PDF and return structured units payload."""
    if str(pdf_source).startswith(("http://", "https://")):
        resp = requests.get(
            str(pdf_source),
            headers={"User-Agent": "Mozilla/5.0 (compatible; HOS2025Tracker/1.0)"},
            timeout=90,
        )
        resp.raise_for_status()
        pdf_file: io.BytesIO | Path = io.BytesIO(resp.content)
    else:
        pdf_file = Path(pdf_source)

    units: list[dict] = []
    seen_ids: set[str] = set()
    cur_block: str | None = None
    expected_total: int | None = None
    price_list_no = 1
    price_list_date = ""

    with pdfplumber.open(pdf_file) as pdf:
        for page_idx, page in enumerate(pdf.pages):
            text = page.extract_text() or ""
            lines = [ln.strip() for ln in text.splitlines() if ln.strip()]

            if page_idx == 0:
                m_total = TOTAL_FLATS_RE.search(text)
                if m_total:
                    expected_total = int(m_total.group(1).replace(",", ""))
                m_no = PRICE_LIST_NO_RE.search(text)
                if m_no:
                    price_list_no = int(m_no.group(1))
            elif page_idx == 1:
                m_date = DATE_RE.search(text)
                if m_date:
                    day, month, year = map(int, m_date.groups())
                    price_list_date = f"{year:04d}-{month:02d}-{day:02d}"

            detected = detect_block(lines)
            if detected:
                cur_block = detected

            for line in lines:
                m = ROW_RE.match(line)
                if not m:
                    continue
                if cur_block not in estate["blocks"]:
                    raise ValueError(
                        f"[{estate['slug']}] Unexpected block {cur_block!r} on page {page_idx + 1}: {line}"
                    )
                floor_raw, unit_raw, sqm_raw, sqft_raw, price_raw, ppsqm_raw, ppsqft_raw = (
                    m.groups()
                )
                floor = 0 if floor_raw == "G" else int(floor_raw)
                unit_num = int(unit_raw)
                unit_id = f"{cur_block}-{floor}-{unit_num}"
                if unit_id in seen_ids:
                    raise ValueError(f"[{estate['slug']}] Duplicate unit ID: {unit_id}")
                seen_ids.add(unit_id)

                units.append(
                    {
                        "id": unit_id,
                        "block": cur_block,
                        "floor": floor,
                        "unit": unit_num,
                        "areaSqm": float(sqm_raw),
                        "areaSqft": int(sqft_raw),
                        "price": int(price_raw.replace(",", "")),
                        "pricePerSqm": int(ppsqm_raw.replace(",", "")),
                        "pricePerSqft": int(ppsqft_raw.replace(",", "")),
                    }
                )

    if expected_total is None:
        raise ValueError(f"[{estate['slug']}] Could not detect expected total on cover page")
    if len(units) != expected_total:
        raise ValueError(
            f"[{estate['slug']}] Parsed {len(units)} units, expected {expected_total}"
        )

    units.sort(key=lambda u: (u["block"], -u["floor"], u["unit"]))

    blocks_meta: dict[str, dict] = {}
    by_block: dict[str, list[dict]] = defaultdict(list)
    for u in units:
        by_block[u["block"]].append(u)

    if set(by_block.keys()) != set(estate["blocks"]):
        raise ValueError(
            f"[{estate['slug']}] Parsed blocks {sorted(by_block.keys())} != expected {estate['blocks']}"
        )

    for block_name in estate["blocks"]:
        b_units = by_block[block_name]
        blocks_meta[block_name] = {
            "totalUnits": len(b_units),
            "floors": sorted({u["floor"] for u in b_units}, reverse=True),
            "unitNumbers": sorted({u["unit"] for u in b_units}),
        }

    return {
        "slug": estate["slug"],
        "estate": estate["name"],
        "estateEn": estate["nameEn"],
        "district": estate["district"],
        "address": estate["address"],
        "scheme": "出售居者有其屋計劃單位 2025",
        "priceListNo": price_list_no,
        "priceListDate": price_list_date,
        "sourceUrl": estate["priceListUrl"],
        "totalUnits": len(units),
        "blocks": blocks_meta,
        "units": units,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--estate", help="Single estate slug (default: all estates)")
    parser.add_argument(
        "--pdf-dir",
        type=Path,
        default=None,
        help="Optional directory with cached price_<slug>.pdf files",
    )
    args = parser.parse_args()

    targets = [get_estate(args.estate)] if args.estate else ESTATES
    for estate in targets:
        pdf_source = resolve_pdf_source(estate, args.pdf_dir)
        payload = parse_price_list(estate, pdf_source)
        out_path = DATA_ESTATES_DIR / estate["slug"] / "units.json"
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        block_counts = ", ".join(
            f"{b}: {payload['blocks'][b]['totalUnits']}" for b in estate["blocks"]
        )
        print(f"[{estate['slug']}] Wrote {payload['totalUnits']} units ({block_counts}) -> {out_path}")


if __name__ == "__main__":
    main()
