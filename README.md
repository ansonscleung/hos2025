# 居屋2025 全屋苑每日剩餘單位與互動平面圖

[English](#english)

結合香港房屋委員會「出售居者有其屋計劃單位 2025」全部 5 個新屋苑（共 14 座、6,926 個居屋2025單位）的官方價單、互動平面圖及每日自動抓取的銷售情況網頁。

## 涵蓋屋苑

| 屋苑 | 地區 | 座數 | 居屋2025推售單位 |
|---|---|---|---:|
| **啟陽苑** (`kai-yeung`) | 啟德 | A–B 座 | 1,090 伙 |
| **匯熙苑** (`wui-hei`) | 錦田南 | A–B 座 | 820 伙 |
| **影輝苑** (`ying-fai`) | 將軍澳 | A–B 座 | 1,408 伙 |
| **朗風苑** (`long-fung`) | 屏山 | A–D 座 | 1,730 伙 |
| **裕豐苑** (`yu-fung`) | 東涌擴展區 | A–D 座 | 1,878 伙 |

## 功能特色

- **嚴格隔離計劃資料**：爬蟲只讀取各屋苑頁「出售居者有其屋計劃單位 2025」表格內的純文字 PDF（`/mini-site/hos2025/...`），完全排除「宏福苑業主『特設銷售計劃』」（`/mini-site/ssewfc/...`）。
- **屋苑快速切換與 URL 同步**：頂部切換列顯示各屋苑尚餘單位數目，支援 `?estate=ying-fai` 等連結直接分享指定屋苑。
- **互動平面圖雙模式**：單層即時平面圖（點擊看售價、首期月供估算及同室各樓層比較）與全座各室剩餘熱圖。
- **本機平面圖標註工具**：`tools/floorplan-annotator.html` 支援全部 5 個屋苑與各座單位數，離線標註多邊形座標與座向景觀。
- **自動化更新與部署**：GitHub Actions 每日香港時間 09:04 至 19:04 每 15 分鐘檢查一次，21:30 補查。排程可能延遲，實際資料以官方發布為準。

## 本地開發

```bash
npm install
npm run dev
```

建置靜態檔（輸出至 `dist/`）：

```bash
npm run build
```

## 更新數據腳本（Python 3.11+）

```bash
pip install -r scripts/requirements.txt

# 更新全部 5 個屋苑每日銷售情況 (public/data/estates.json 及 estates/<slug>/{status,transactions}.json)
python scripts/fetch_daily_status.py

# 重新解析全部官方價單 PDF (public/data/estates/<slug>/units.json)
python scripts/parse_price_list.py
```

## 替換為真實售樓說明書平面圖

1. 從對應屋苑售樓說明書截取各座標準層平面圖，存入 `public/floorplans/<slug>/block-a.png`（及 `block-b.png`、`block-c.png`、`block-d.png`）。
2. 在瀏覽器直接打開 `tools/floorplan-annotator.html`，選擇屋苑與座數，點擊拉出各室多邊形、座向與景觀備註。
3. 點擊「下載 JSON」，將檔案覆蓋儲存至 `public/data/estates/<slug>/floorplan_coords.json`。

## GitHub Pages 部署設定

1. 將專案推送至 GitHub repository（預設分支 `main`）。
2. 前往 **Settings → Pages**，將 **Source** 設為 **GitHub Actions**。
3. Workflow `.github/workflows/daily-update.yml` 在推送至 main、排程及手動觸發時，均先下載五苑銷售情況和成交紀錄冊，驗證並重算統計，有變動才提交資料。推送至 main 會重新建置前端。排程及手動觸發會優先重用前端快取，快取未命中才重新建置。排程若無變動且線上版本一致便跳過部署，手動觸發可補發。


### 資料時效與監察

- 只用居屋 2025 各座純文字 PDF 判定未售、已選及已售。每苑獨立核對價單 ID、重複、時間倒退及剩餘數，失敗會重試並沿用舊資料。查看 Actions 摘要及警告，確認後可手動重跑。
- 成交紀錄按價單 ID 配對，保留官方買賣協議日期、撤銷日期和原頁。首次確認已售是觀察到狀態轉變時該座 PDF 的更新時間，不代表實際選樓或簽約時分。沒有歷史依據的舊單位不補猜。
- 網頁每五分鐘核對總覽，按版本重新載入資料。網頁檢查時間為瀏覽器最近一次成功讀取總覽的香港時間，與官方發布時間分開。

## 語言設定

介面預設使用繁體中文。按屋苑選擇列的 English 或繁體中文按鈕可切換語言。瀏覽器會儲存語言設定，網址參數 `?lang=en` 或 `?lang=zh-HK` 可指定顯示語言。

切換語言時會重新載入目前頁面。`src/messages.ts` 使用英文 camelCase 鍵名，每個鍵名均對應繁體中文及英文譯文。執行 `node scripts/test-i18n.mjs` 可測試兩種語言。

用語參照香港房屋委員會居屋 2025 的[繁體中文](https://hos.housingauthority.gov.hk/mini-site/hos2025/tc/kai-yeung.html)及[英文](https://hos.housingauthority.gov.hk/mini-site/hos2025/en/kai-yeung.html)網頁。英文地址取自各屋苑價單首頁。

---

# English

## HOS 2025 daily flat availability and interactive floor plans

Explore all five new courts under the Hong Kong Housing Authority’s Sale of Home Ownership Scheme Flats 2025. The tracker combines official price lists, interactive floor plans and daily sales updates for 6,926 flats across 14 blocks.

### Courts

| Court | District | Blocks | HOS 2025 flats |
|---|---|---|---:|
| **Kai Yeung Court** (`kai-yeung`) | Kai Tak | A–B | 1,090 |
| **Wui Hei Court** (`wui-hei`) | Kam Tin South | A–B | 820 |
| **Ying Fai Court** (`ying-fai`) | Tseung Kwan O | A–B | 1,408 |
| **Long Fung Court** (`long-fung`) | Ping Shan | A–D | 1,730 |
| **Yu Fung Court** (`yu-fung`) | Tung Chung Extension | A–D | 1,878 |

### Features

- **HOS 2025 data only.** The scraper reads plain-text PDFs from the HOS 2025 table on each court’s page (`/mini-site/hos2025/...`). It excludes the Special Sales Exercise for Wang Fuk Court Owners (`/mini-site/ssewfc/...`).
- **Court selection.** The top bar shows the number of available flats in each court. Share a link with `?estate=ying-fai` to open Ying Fai Court directly.
- **Interactive floor plans.** Select a flat to see its price, estimated down payment and monthly mortgage payment, and compare the same flat number across floors. Switch to the heat map to see availability across the block.
- **Offline annotation.** Use `tools/floorplan-annotator.html` to trace flat boundaries and record orientations and views for every block in all five courts.
- **Automatic updates.** GitHub Actions checks every 15 minutes from 09:04 to 19:04 Hong Kong time, with an additional check at 21:30. Scheduled runs may be delayed. Refer to the Authority’s latest figures for confirmation.

### Local development

```bash
npm install
npm run dev
```

Build the static site in `dist/` with the following command.

```bash
npm run build
```

### Updating the data with Python 3.11 or later

```bash
pip install -r scripts/requirements.txt

# Refresh public/data/estates.json and each court’s status.json and transactions.json
python scripts/fetch_daily_status.py

# Rebuild public/data/estates/<slug>/units.json from the official price lists
python scripts/parse_price_list.py
```

### Using floor plans from sales brochures

1. Capture each block’s typical floor plan from the court’s sales brochure. Save the images under `public/floorplans/<slug>/` as `block-a.png`, `block-b.png` and, where applicable, `block-c.png` and `block-d.png`.
2. Open `tools/floorplan-annotator.html` directly in a browser. Choose the court and block, trace each flat and add orientation and view notes.
3. Select **下載 JSON** (Download JSON) and replace `public/data/estates/<slug>/floorplan_coords.json` with the downloaded file.

### Deploying to GitHub Pages

1. Push the project to a GitHub repository with `main` as the default branch.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. The workflow in `.github/workflows/daily-update.yml` runs on pushes to `main`, on schedule and on manual dispatch. It downloads sales reports and registers of transactions for all five courts, validates them, recalculates totals and commits any data changes.

Pushes to `main` rebuild the frontend. Scheduled and manual runs reuse the cached frontend when available. Scheduled runs skip deployment when the data is unchanged and the live version is current. Run the workflow manually to redeploy.

### Data freshness and monitoring

- The tracker determines whether a flat is available, selected or sold using each block’s HOS 2025 plain-text PDF. For each court, it checks price list IDs, duplicates, timestamps and availability totals. If retries fail, it retains the previous data. Review the Actions summary and warnings before rerunning the workflow.
- Transactions match flats by price list ID. Records retain the official agreement date, cancellation date and source page. The first recorded sale time comes from the block’s PDF when the status change was first observed. Actual flat selection and signing times may differ. Missing historical times are left blank.
- The browser checks the overview every five minutes and reloads data when its version changes. The last check shows the Hong Kong time of the most recent successful overview request, separately from the Authority’s publication time.

### Language settings

Traditional Chinese is the default. Select **English** or **繁體中文** in the court selector to save your preference in the browser and reload the current page. Use `?lang=en` or `?lang=zh-HK` to override the saved preference for a link.

Each English camelCase key in `src/messages.ts` has both a `zh-HK` and an `en` translation. For example, `t('salesBrochure')` displays either 售樓說明書 or Sales Brochure. Run `node scripts/test-i18n.mjs` to check both languages.

Terminology follows the Hong Kong Housing Authority’s [English](https://hos.housingauthority.gov.hk/mini-site/hos2025/en/kai-yeung.html) and [繁體中文](https://hos.housingauthority.gov.hk/mini-site/hos2025/tc/kai-yeung.html) HOS 2025 pages. English addresses follow the first page of each court’s price list.
