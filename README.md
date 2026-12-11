# 居屋2025 全屋苑每日剩餘單位與互動平面圖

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
- **自動化更新與部署**：GitHub Actions 每晚香港時間 21:30（UTC 13:30）自動抓取並建置部署到 GitHub Pages。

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

# 更新全部 5 個屋苑每日銷售情況 (public/data/estates.json 及 estates/<slug>/status.json)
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
3. Workflow `.github/workflows/daily-update.yml` 會於每次 push、手動觸發或每晚 21:30 HKT 自動更新與發布。
