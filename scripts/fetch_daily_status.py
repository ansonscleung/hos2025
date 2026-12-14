#!/usr/bin/env python3
"""Fetch daily HOS 2025 sales status text PDFs for all estates and update JSON outputs."""

from __future__ import annotations

import argparse
import os
import time
import io
import hashlib
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urljoin

import pdfplumber
import requests
from bs4 import BeautifulSoup
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from transactions import parse_register
from estates import ESTATES, get_estate

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "public" / "data"
DATA_ESTATES_DIR = DATA_DIR / "estates"

HKT = timezone(timedelta(hours=8))
UPDATED_RE = re.compile(
    r"最後更新日期:\s*(\d{4})年(\d{1,2})月(\d{1,2})日\s*(\d{1,2})時(\d{1,2})分"
)
REMAINING_RE = re.compile(r"剩餘單位數目:\s*(\d+)")
UNIT_RE = re.compile(r"([G\d]+)\s*樓\s*單\s*位\s*(\d+)")


def build_session() -> requests.Session:
    session = requests.Session()
    retry = Retry(
        total=3,
        backoff_factor=1.5,
        status_forcelist=[429, 500, 502, 503, 504],
        allowed_methods=["GET"],
    )
    adapter = HTTPAdapter(max_retries=retry)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    session.headers.update(
        {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            )
        }
    )
    return session


def find_hos2025_status_pdfs(
    html: str, base_url: str, estate_name: str, expected_blocks: list[str]
) -> dict[str, str]:
    """Extract ONLY HOS 2025 (never SSEWFC) text-only PDF URLs for each block."""
    soup = BeautifulSoup(html, "html.parser")
    target_table = None
    for table in soup.find_all("table", class_="court-status-table"):
        caption = table.find("caption")
        if not caption:
            continue
        cap_text = caption.get_text(" ", strip=True)
        if (
            estate_name in cap_text
            and "出售居者有其屋計劃單位" in cap_text
            and "2025" in cap_text
            and "特設銷售計劃" not in cap_text
            and "宏福苑" not in cap_text
        ):
            target_table = table
            break

    if target_table is None:
        raise RuntimeError(
            f"Could not locate HOS 2025 court-status-table for {estate_name} at {base_url}"
        )

    urls: dict[str, str] = {}
    for row in target_table.find_all("tr"):
        th = row.find("th") or row.find("td")
        if not th:
            continue
        row_label = th.get_text(strip=True)
        block_match = re.search(r"([A-F])座", row_label)
        if not block_match:
            continue
        block = block_match.group(1)
        for anchor in row.find_all("a", href=True):
            link_text = anchor.get_text(" ", strip=True)
            if "純文字" in link_text:
                resolved = urljoin(base_url, anchor["href"])
                if "/ssewfc/" in resolved or "/hos2025/" not in resolved:
                    raise ValueError(f"Rejected non-HOS2025 PDF URL: {resolved}")
                if not resolved.endswith("-text.pdf"):
                    raise ValueError(f"Expected text-only PDF URL, got: {resolved}")
                urls[block] = resolved

    if set(urls.keys()) != set(expected_blocks):
        raise RuntimeError(
            f"[{estate_name}] Expected blocks {expected_blocks}, found {sorted(urls.keys())}"
        )
    return urls


def parse_status_pdf(pdf_bytes: bytes, estate_name: str, expected_block: str) -> dict:
    """Parse Chinese section of an HKHA status text PDF (including sold-out blocks)."""
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        full_text = "\n".join((page.extract_text() or "") for page in pdf.pages)

    # Slice strictly before the English duplicate section so counts are never doubled.
    zh_section = full_text.split("Sale of Home Ownership Scheme Flats 2025")[0]

    if "出售居者有其屋計劃單位 2025" not in zh_section:
        raise ValueError(f"[{estate_name} {expected_block}] Missing HOS 2025 header")
    if f"{estate_name} {expected_block}座" not in zh_section:
        raise ValueError(f"[{estate_name} {expected_block}] Header mismatch")

    m_updated = UPDATED_RE.search(zh_section)
    if not m_updated:
        raise ValueError(f"[{estate_name} {expected_block}] Missing update timestamp")
    year, month, day, hour, minute = map(int, m_updated.groups())
    dt = datetime(year, month, day, hour, minute, tzinfo=HKT)
    last_updated_text = f"{year:04d}年{month:02d}月{day:02d}日 {hour:02d}:{minute:02d}"
    last_updated_iso = dt.isoformat()

    m_rem = REMAINING_RE.search(zh_section)
    if not m_rem:
        raise ValueError(f"[{estate_name} {expected_block}] Missing remaining count")
    reported_remaining = int(m_rem.group(1))

    # Extract quotas up to whichever section marker comes first
    quotas: dict[str, int] = {}
    quota_header = "以下為申請類別的尚餘配額/可選單位數目:"
    if quota_header in zh_section:
        after_quota = zh_section.split(quota_header, 1)[1]
        for marker in ("以下為未售單位:", "以下為已選單位:", "以下為已售單位:"):
            if marker in after_quota:
                after_quota = after_quota.split(marker, 1)[0]
        for line in after_quota.splitlines():
            line = line.strip()
            if ":" in line:
                label, val_raw = line.split(":", 1)
                val_m = re.search(r"(\d+)", val_raw)
                if val_m:
                    quotas[label.strip()] = int(val_m.group(1))

    sections = re.split(r"以下為(未售|已選|已售)單位[:：]", zh_section)
    groups = dict(zip(sections[1::2], sections[2::2]))

    def to_id(floor_raw: str, unit_raw: str) -> str:
        fl = 0 if floor_raw == "G" else int(floor_raw)
        return f"{expected_block}-{fl}-{int(unit_raw)}"

    def ids(label):
        return [to_id(f, u) for f, u in UNIT_RE.findall(groups.get(label, ""))]

    available_ids, selected_ids, sold_ids = ids("未售"), ids("已選"), ids("已售")
    if len(available_ids) != reported_remaining:
        raise ValueError(
            f"[{estate_name} {expected_block}] Available count mismatch: "
            f"parsed {len(available_ids)} vs header {reported_remaining}"
        )

    combined = available_ids + selected_ids + sold_ids
    if len(set(combined)) != len(combined):
        raise ValueError(f"[{estate_name} {expected_block}] Duplicate unit")

    return {
        "lastUpdatedText": last_updated_text,
        "lastUpdatedIso": last_updated_iso,
        "reportedRemaining": reported_remaining,
        "quotas": quotas,
        "availableIds": available_ids,
        "soldIds": sold_ids,
        "selectedIds": selected_ids,
    }


def semantic_status_snapshot(payload: dict) -> dict:
    return {
        "lastUpdatedIso": payload.get("lastUpdatedIso"),
        "quotas": payload.get("quotas"),
        "blocks": payload.get("blocks"),
        "units": payload.get("units"),
    }


def write_if_changed(path: Path, new_payload: dict, semantic_fn) -> bool:
    if path.exists():
        existing = json.loads(path.read_text(encoding="utf-8"))
        if semantic_fn(existing) == semantic_fn(new_payload):
            return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(new_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return True


def fetch_estate_status(session: requests.Session, estate: dict) -> dict:
    slug = estate["slug"]
    page_resp = session.get(estate["pageUrl"], timeout=30)
    page_resp.raise_for_status()
    page_resp.encoding = page_resp.apparent_encoding or "utf-8"

    pdf_urls = find_hos2025_status_pdfs(
        page_resp.text, estate["pageUrl"], estate["name"], estate["blocks"]
    )

    parsed_blocks: dict[str, dict] = {}
    units_status: dict[str, str] = {}
    merged_quotas: dict[str, int] = {}

    for block in estate["blocks"]:
        pdf_resp = session.get(pdf_urls[block], timeout=45)
        pdf_resp.raise_for_status()
        info = parse_status_pdf(pdf_resp.content, estate["name"], block)
        parsed_blocks[block] = info
        merged_quotas.update(info["quotas"])
        for uid in info["availableIds"]:
            units_status[uid] = "available"
        for uid in info["selectedIds"]:
            units_status[uid] = "selected"
        for uid in info["soldIds"]:
            units_status[uid] = "sold"

    units_path = DATA_ESTATES_DIR / slug / "units.json"
    if not units_path.exists():
        raise FileNotFoundError(units_path)
    units_data = json.loads(units_path.read_text(encoding="utf-8"))
    known_ids = {u["id"] for u in units_data.get("units", [])}
    status_ids = set(units_status.keys())
    missing = known_ids - status_ids
    extra = status_ids - known_ids
    if missing or extra:
        raise ValueError(
            f"[{slug}] Mismatch vs units.json: missing={sorted(missing)[:10]}, extra={sorted(extra)[:10]}"
        )

    latest_block = max(
        estate["blocks"], key=lambda b: parsed_blocks[b]["lastUpdatedIso"]
    )
    latest_iso = parsed_blocks[latest_block]["lastUpdatedIso"]
    latest_text = parsed_blocks[latest_block]["lastUpdatedText"]

    blocks_summary = {}
    for block in estate["blocks"]:
        avail_n = len(parsed_blocks[block]["availableIds"])
        sold_n = len(parsed_blocks[block]["soldIds"])
        selected_n = len(parsed_blocks[block]["selectedIds"])
        blocks_summary[block] = {
            "selected": selected_n,
            "available": avail_n,
            "sold": sold_n,
            "total": avail_n + sold_n + selected_n,
            "sourceUrl": pdf_urls[block],
            "lastUpdatedIso": parsed_blocks[block]["lastUpdatedIso"],
        }

    total_avail = sum(b["available"] for b in blocks_summary.values())
    total_sold = sum(b["sold"] for b in blocks_summary.values())
    sorted_units_status = {k: units_status[k] for k in sorted(units_status.keys())}

    new_payload = {
        "slug": slug,
        "estate": estate["name"],
        "scheme": "出售居者有其屋計劃單位 2025",
        "lastUpdatedText": latest_text,
        "lastUpdatedIso": latest_iso,
        "fetchedAtIso": datetime.now(HKT).replace(microsecond=0).isoformat(),
        "totalUnits": len(known_ids),
        "totalSelected": len(known_ids) - total_avail - total_sold,
        "totalAvailable": total_avail,
        "totalSold": total_sold,
        "quotas": merged_quotas,
        "blocks": blocks_summary,
        "units": sorted_units_status,
    }

    status_path = DATA_ESTATES_DIR / slug / "status.json"
    if status_path.exists():
        previous = json.loads(status_path.read_text(encoding="utf-8"))
        history = previous.get("history", {})
        for block, summary in blocks_summary.items():
            if summary["lastUpdatedIso"] < previous["blocks"][block]["lastUpdatedIso"]:
                raise ValueError(f"{block}: older snapshot")
        for uid, state in sorted_units_status.items():
            if previous["units"].get(uid) != state:
                stamp = blocks_summary[uid.split("-")[0]]["lastUpdatedIso"]
                history.setdefault(uid, []).append({"status": state, "asOf": stamp})
        if history:
            new_payload["history"] = history
    changed = write_if_changed(status_path, new_payload, semantic_status_snapshot)
    action = "Updated" if changed else "Unchanged"
    print(f"[{slug}] {action} {status_path}: {latest_text} | Available {total_avail}/{len(known_ids)}")
    return new_payload


def update_register(session, estate):
    slug = estate["slug"]
    url = ("https://www.housingauthority.gov.hk/hos/common/pdf/transactions/"
           f"transactions-{slug.replace('-', '')}.pdf")
    response = session.get(url, timeout=45)
    response.raise_for_status()
    folder = DATA_ESTATES_DIR / slug
    status = json.loads((folder / "status.json").read_text(encoding="utf-8"))
    records = parse_register(response.content, estate["name"], status["units"])
    path = folder / "transactions.json"
    if path.exists():
        old = json.loads(path.read_text(encoding="utf-8"))["units"]
        if any(len(records.get(uid, [])) < len(rows) for uid, rows in old.items()):
            raise ValueError("Register lost previous transactions")
    write_if_changed(path, {"sourceUrl": url, "units": records}, lambda data: data)
    print(f"[{slug}] {len(records)} units matched to register")
    return True


def revision(folder):
    digest = hashlib.sha256()
    for name in ("status.json", "transactions.json"):
        path = folder / name
        if path.exists():
            digest.update(path.read_text(encoding="utf-8").encode())
    return digest.hexdigest()[:20]


def refresh(label, operation):
    for attempt in range(2):
        try:
            result = operation()
            message = f"{label}: checked"
            break
        except Exception as exc:
            message = f"{label}: keeping previous data ({exc})"
            print(f"::warning::{message}")
            result = None
            if not attempt:
                time.sleep(4)
    if summary := os.getenv("GITHUB_STEP_SUMMARY"):
        with open(summary, "a", encoding="utf-8") as out:
            print(f"- {message}", file=out)
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--estate", help="Single estate slug (default: all 5 estates)")
    args = parser.parse_args()

    session = build_session()
    targets = [get_estate(args.estate)] if args.estate else ESTATES

    register_failed = {}
    statuses_by_slug: dict[str, dict] = {}
    for estate in targets:
        slug = estate["slug"]
        result = refresh(slug, lambda: fetch_estate_status(session, estate))
        register_failed[slug] = not refresh(slug + " register", lambda: update_register(session, estate))
        if result:
            statuses_by_slug[slug] = result

    # Rebuild master estates.json whenever running all estates (or load existing for single)
    previous = json.loads((DATA_DIR / "estates.json").read_text(encoding="utf-8"))
    old = {e["slug"]: e for e in previous["estates"]}
    index_entries = []
    for estate in ESTATES:
        slug = estate["slug"]
        if slug in statuses_by_slug:
            st = statuses_by_slug[slug]
        else:
            existing_status_path = DATA_ESTATES_DIR / slug / "status.json"
            st = json.loads(existing_status_path.read_text(encoding="utf-8"))
        index_entries.append(
            {
                "revision": revision(DATA_ESTATES_DIR / slug),
                "registerFailed": register_failed.get(slug, old[slug].get("registerFailed", False)),
                "statusFailed": slug not in statuses_by_slug if estate in targets else old[slug].get("statusFailed", False),
                "slug": slug,
                "name": estate["name"],
                "nameEn": estate["nameEn"],
                "district": estate["district"],
                "address": estate["address"],
                "pageUrl": estate["pageUrl"],
                "priceListUrl": estate["priceListUrl"],
                "salesBrochureUrl": estate["salesBrochureUrl"],
                "blocks": estate["blocks"],
                "totalUnits": st["totalUnits"],
                "totalAvailable": st["totalAvailable"],
                "totalSold": st["totalSold"],
                "totalSelected": st.get("totalSelected", 0),
                "lastUpdatedText": st["lastUpdatedText"],
                "lastUpdatedIso": st["lastUpdatedIso"],
            }
        )

    latest_entry = max(index_entries, key=lambda e: e["lastUpdatedIso"])
    master_payload = {
        "scheme": "出售居者有其屋計劃單位 2025",
        "lastUpdatedText": latest_entry["lastUpdatedText"],
        "lastUpdatedIso": latest_entry["lastUpdatedIso"],
        "totalUnits": sum(e["totalUnits"] for e in index_entries),
        "totalAvailable": sum(e["totalAvailable"] for e in index_entries),
        "totalSold": sum(e["totalSold"] for e in index_entries),
        "totalSelected": sum(e["totalSelected"] for e in index_entries),
        "estates": index_entries,
    }

    master_path = DATA_DIR / "estates.json"
    master_changed = write_if_changed(master_path, master_payload, lambda d: d)
    print(
        f"[master] {'Updated' if master_changed else 'Unchanged'} {master_path} | "
        f"Total Available {master_payload['totalAvailable']}/{master_payload['totalUnits']}"
    )


if __name__ == "__main__":
    main()
