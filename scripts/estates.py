"""Metadata registry for all 5 new HOS 2025 estates."""

from __future__ import annotations

ESTATES = [
    {
        "slug": "kai-yeung",
        "name": "啟陽苑",
        "nameEn": "Kai Yeung Court",
        "district": "啟德",
        "address": "沐和街8號",
        "pageUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/tc/kai-yeung.html",
        "priceListUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/common/pdf/Price-List-KaiYeung.pdf",
        "salesBrochureUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/common/pdf/Sales-Brochure-KaiYeung.pdf",
        "blocks": ["A", "B"],
    },
    {
        "slug": "wui-hei",
        "name": "匯熙苑",
        "nameEn": "Wui Hei Court",
        "district": "錦田南",
        "address": "錦義路1號",
        "pageUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/tc/wui-hei.html",
        "priceListUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/common/pdf/Price-List-WuiHei.pdf",
        "salesBrochureUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/common/pdf/Sales-Brochure-WuiHei.pdf",
        "blocks": ["A", "B"],
    },
    {
        "slug": "ying-fai",
        "name": "影輝苑",
        "nameEn": "Ying Fai Court",
        "district": "將軍澳",
        "address": "影業路16號",
        "pageUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/tc/ying-fai.html",
        "priceListUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/common/pdf/Price-List-YingFai.pdf",
        "salesBrochureUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/common/pdf/Sales-Brochure-YingFai.pdf",
        "blocks": ["A", "B"],
    },
    {
        "slug": "long-fung",
        "name": "朗風苑",
        "nameEn": "Long Fung Court",
        "district": "屏山",
        "address": "朗風街18號",
        "pageUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/tc/long-fung.html",
        "priceListUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/common/pdf/Price-List-LongFung.pdf",
        "salesBrochureUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/common/pdf/Sales-Brochure-LongFung.pdf",
        "blocks": ["A", "B", "C", "D"],
    },
    {
        "slug": "yu-fung",
        "name": "裕豐苑",
        "nameEn": "Yu Fung Court",
        "district": "東涌擴展區",
        "address": "匯東街12號",
        "pageUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/tc/yu-fung.html",
        "priceListUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/common/pdf/Price-List-YuFung.pdf",
        "salesBrochureUrl": "https://hos.housingauthority.gov.hk/mini-site/hos2025/common/pdf/Sales-Brochure-YuFung.pdf",
        "blocks": ["A", "B", "C", "D"],
    },
]

ESTATES_BY_SLUG = {e["slug"]: e for e in ESTATES}


def get_estate(slug: str) -> dict:
    if slug not in ESTATES_BY_SLUG:
        raise ValueError(f"Unknown estate slug: {slug}. Valid: {list(ESTATES_BY_SLUG.keys())}")
    return ESTATES_BY_SLUG[slug]
