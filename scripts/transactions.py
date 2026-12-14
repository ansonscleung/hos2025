"""Read HKHA register rows in serial order, independently of sale status."""
from datetime import datetime
import re

import pypdfium2 as pdfium

DATE = r"\d{2}-\d{2}-\d{4}"
ROW = re.compile(
    rf"(\d+)\s+({DATE})\s+(?:({DATE})\s+)?([A-D])\s*座\s*BLOCK\s*\4\s+"
    r"(G|\d+)\s+(\d+)\s+([\d,]+)\.00", re.I
)


def iso(value):
    return datetime.strptime(value, "%d-%m-%Y").date().isoformat()


def parse_register(content, estate, known):
    records = {}
    serial = 0
    with pdfium.PdfDocument(content) as doc:
        for index in range(len(doc)):
            page = doc[index]
            text = page.get_textpage().get_text_bounded()
            page.close()
            if not index and estate not in re.sub(r"\s+", "", text):
                raise ValueError(f"Wrong register: {estate}")
            rows = list(ROW.finditer(text))
            if len(rows) != len(re.findall(r"[\d,]+\.00", text)):
                raise ValueError(f"Unparsed amount on page {index+1}: {text[-250:]}")
            for match in rows:
                number, date, cancelled, block, floor, unit, price = match.groups()
                serial += 1
                if int(number) != serial:
                    raise ValueError(f"Missing serial {serial}")
                key = f"{block.upper()}-{0 if floor == 'G' else int(floor)}-{int(unit)}"
                if key not in known:
                    continue  # registers may include special-scheme units
                entry = dict(date=iso(date), price=int(price.replace(",", "")), page=index+1)
                if cancelled:
                    entry["cancelled"] = iso(cancelled)
                records.setdefault(key, []).append(entry)
    if not records or "Date & Time of Update" not in text:
        raise ValueError("Empty or incomplete register")
    return records
