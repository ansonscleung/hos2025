"""Refresh HKHS 2026 (Hemma Sky & Hemma Sapphire) register status independently.

Keeps previous data on fetch/parse errors so HOS 2025 sync is never blocked.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import quote, urljoin, urlparse
from urllib.request import Request, urlopen

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "public" / "data"
ESTATES_DIR = DATA_DIR / "estates"
INDEX_PATH = DATA_DIR / "hkhs-estates.json"

HKHS_SITES = [
    ("hemma-sky", "https://hemmasky.hkhs.com/", "graphql"),
    ("hemma-sapphire", "https://hemmasapphire.hkhs.com/", "html"),
]


def http_read(url: str, body: dict | None = None) -> bytes:
    req = Request(
        url,
        data=json.dumps(body).encode("utf-8") if body is not None else None,
        headers={
            "User-Agent": "Mozilla/5.0",
            "Accept-Language": "tc",
            "Content-Type": "application/json",
        },
    )
    with urlopen(req, timeout=25) as response:
        return response.read()


def discover_register_url(root_url: str, mode: str) -> str | None:
    if mode == "graphql":
        payload = {
            "query": "query($filters:mixed){listUpdatesE(filters:$filters){data{date file title}}}",
            "variables": {"filters": {"type": "register of transactions"}},
        }
        entries = json.loads(http_read(root_url + "api/", payload))["data"]["listUpdatesE"]["data"]
        if not entries:
            return None
        file_path = max(entries, key=lambda x: x["date"])["file"]
    else:
        html = http_read(root_url + "tc/index.php?page=register").decode("utf-8", "ignore")
        matches = re.findall(r'href="([^"]*register/[^"]+\.pdf)"', html, re.I)
        if not matches:
            return None
        file_path = matches[0]

    url = urljoin(root_url, quote(file_path, safe=":/%"))
    if urlparse(url).hostname != urlparse(root_url).hostname or not url.startswith("https://"):
        raise ValueError(f"Unexpected register host: {url}")
    return url


def parse_register_pdf(pdf_bytes: bytes, units_by_reg_key: dict[str, dict]) -> tuple[datetime, dict[str, dict]]:
    records: dict[str, dict] = {}
    with pymupdf.open(stream=pdf_bytes, filetype="pdf") as doc:
        text = "\n".join(page.get_text() for page in doc)
        stamp = re.search(r"(\d\d:\d\d)\s+(\d\d-\d\d-\d{4})", text)
        if not stamp:
            raise ValueError("Missing register timestamp")
        updated = datetime.strptime(stamp.group(0).replace("\n", " "), "%H:%M %d-%m-%Y")

        for page in doc:
            words = page.get_text("words")
            for x, y, _, _, price, *_ in words:
                if not re.fullmatch(r"\$[\d,]+", price):
                    continue
                row = sorted((a, v) for a, b, _, _, v, *_ in words if abs(b - y) < 5)
                if any(a > 190 and re.fullmatch(r"\d\d-\d\d-\d{4}", v) for a, v in row):
                    raise ValueError("Review cancellation or revision before publishing")
                dates = [v for _, v in row if re.fullmatch(r"\d\d-\d\d-\d{4}", v)]
                address = "".join(v for a, v in row if 200 < a < x and v.isalnum())
                match = re.fullmatch(r"(\d[AB])(\d+[A-Z])", address)
                if not match:
                    raise ValueError(f"Unrecognized address in register: {address}")
                reg_key = f"{match.group(1)}-{match.group(2)}"
                unit = units_by_reg_key.get(reg_key)
                if not unit:
                    raise ValueError(f"Unknown unit in register: {reg_key}")
                expected_price = int(price[1:].replace(",", ""))
                if unit["price"] != expected_price or len(dates) not in (1, 2):
                    raise ValueError(f"Price or date mismatch for {reg_key}")
                iso_date = datetime.strptime(dates[-1], "%d-%m-%Y").strftime("%Y-%m-%d")
                records[unit["id"]] = {
                    "date": iso_date,
                    "status": "sold" if len(dates) == 2 else "selected",
                    "price": unit["price"],
                    "page": page.number + 1,
                }

        if not records or len(records) != text.count("$"):
            raise ValueError("Unmatched rows or duplicate contracts in register")
    return updated, records


def compute_revision(folder: Path) -> str:
    digest = hashlib.sha256()
    for name in ("status.json", "transactions.json"):
        path = folder / name
        if path.exists():
            digest.update(path.read_bytes())
    return digest.hexdigest()[:20]


def refresh_estate(slug: str, root_url: str, mode: str) -> dict | None:
    folder = ESTATES_DIR / slug
    units_data = json.loads((folder / "units.json").read_text(encoding="utf-8"))
    old_status = json.loads((folder / "status.json").read_text(encoding="utf-8"))
    old_tx = json.loads((folder / "transactions.json").read_text(encoding="utf-8"))

    units_by_reg = {f"{u['block']}-{u['floor']}{u['unitLabel']}": u for u in units_data["units"]}
    url = discover_register_url(root_url, mode)
    if not url:
        if old_tx.get("units"):
            raise ValueError("Register URL disappeared while previous transactions existed")
        return {
            "salesStarted": False,
            "status": old_status,
        }

    updated, parsed_records = parse_register_pdf(http_read(url), units_by_reg)
    updated_iso = updated.strftime("%Y-%m-%dT%H:%M:00+08:00")
    if old_tx.get("units") and updated_iso < old_status["lastUpdatedIso"]:
        raise ValueError("Register timestamp regressed")
    if set(old_tx.get("units", {}).keys()) - set(parsed_records.keys()):
        raise ValueError("Register lost previously recorded units")

    updated_text = f"{updated.year}年{updated.month}月{updated.day}日 {updated:%H:%M}"
    fetched_at = datetime.now().strftime("%Y-%m-%dT%H:%M:%S+08:00")

    block_stats: dict[str, dict] = {
        block: {
            "selected": 0,
            "available": 0,
            "sold": 0,
            "total": meta["totalUnits"],
            "sourceUrl": url,
            "lastUpdatedIso": updated_iso,
        }
        for block, meta in units_data["blocks"].items()
    }
    status_units: dict[str, str] = {}
    tx_units: dict[str, list[dict]] = {}

    for u in units_data["units"]:
        rec = parsed_records.get(u["id"])
        st = rec["status"] if rec else "available"
        status_units[u["id"]] = st
        block_stats[u["block"]][st] += 1
        if rec:
            tx_units[u["id"]] = [
                {
                    "date": rec["date"],
                    "price": rec["price"],
                    "page": rec["page"],
                }
            ]

    new_status = {
        "slug": slug,
        "estate": units_data["estate"],
        "scheme": units_data["scheme"],
        "lastUpdatedText": updated_text,
        "lastUpdatedIso": updated_iso,
        "fetchedAtIso": fetched_at,
        "totalUnits": units_data["totalUnits"],
        "totalSelected": sum(s["selected"] for s in block_stats.values()),
        "totalAvailable": sum(s["available"] for s in block_stats.values()),
        "totalSold": sum(s["sold"] for s in block_stats.values()),
        "quotas": {},
        "blocks": block_stats,
        "units": status_units,
    }
    new_tx = {"sourceUrl": url, "units": tx_units}

    def status_without_fetched(d: dict) -> dict:
        return {k: v for k, v in d.items() if k != "fetchedAtIso"}

    if status_without_fetched(new_status) != status_without_fetched(old_status):
        (folder / "status.json").write_text(
            json.dumps(new_status, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
    if new_tx != old_tx:
        (folder / "transactions.json").write_text(
            json.dumps(new_tx, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
    print(f"[{slug}] {updated_text} | register rows: {len(tx_units)}")
    return {"salesStarted": True, "status": new_status}


def run_with_retry(label: str, operation):
    for attempt in range(2):
        try:
            result = operation()
            msg = f"{label}: checked"
            break
        except Exception as exc:
            msg = f"{label}: keeping previous data ({exc})"
            print(f"::warning::{msg}")
            result = None
            if attempt == 0:
                time.sleep(4)
    if summary := os.getenv("GITHUB_STEP_SUMMARY"):
        with open(summary, "a", encoding="utf-8") as fh:
            print(f"- {msg}", file=fh)
    return result


def main() -> None:
    master = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
    by_slug = {e["slug"]: e for e in master["estates"]}

    for slug, root_url, mode in HKHS_SITES:
        res = run_with_retry(f"HKHS {slug}", lambda: refresh_estate(slug, root_url, mode))
        entry = by_slug[slug]
        folder = ESTATES_DIR / slug
        if res is not None:
            st = res["status"]
            entry["registerFailed"] = False
            entry["statusFailed"] = False
            entry["salesStarted"] = res["salesStarted"]
            entry["totalUnits"] = st["totalUnits"]
            entry["totalAvailable"] = st["totalAvailable"]
            entry["totalSold"] = st["totalSold"]
            entry["totalSelected"] = st["totalSelected"]
            entry["lastUpdatedText"] = st["lastUpdatedText"]
            entry["lastUpdatedIso"] = st["lastUpdatedIso"]
            entry["revision"] = compute_revision(folder)
        else:
            entry["registerFailed"] = True

    entries = [by_slug[slug] for slug, _, _ in HKHS_SITES]
    latest = max(entries, key=lambda e: e["lastUpdatedIso"])
    master["lastUpdatedText"] = latest["lastUpdatedText"]
    master["lastUpdatedIso"] = latest["lastUpdatedIso"]
    master["totalUnits"] = sum(e["totalUnits"] for e in entries)
    master["totalAvailable"] = sum(e["totalAvailable"] for e in entries)
    master["totalSold"] = sum(e["totalSold"] for e in entries)
    master["totalSelected"] = sum(e["totalSelected"] for e in entries)

    new_master_text = json.dumps(master, ensure_ascii=False, indent=2) + "\n"
    if not INDEX_PATH.exists() or INDEX_PATH.read_text(encoding="utf-8") != new_master_text:
        INDEX_PATH.write_text(new_master_text, encoding="utf-8")


if __name__ == "__main__":
    main()
