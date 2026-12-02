# 排程、重現與排查

所有交易日、工作摘要、排程時段與匯出時間統一採台灣時間（`Asia/Taipei`，UTC+08:00），開休市日曆維護於 [shared/trading-calendar.js](../shared/trading-calendar.js)（目前涵蓋 2026–2027 年）。

## 開發與檢查指令

使用 Node.js 24+，在專案根目錄執行：

```sh
node --test
npm run build:css
tsc -p jsconfig.json
python3 -m http.server 8000
```

- `node --test`：執行全部單元測試（涵蓋模型、CSV 解析、集中式追蹤清單與股名字典、盤前邊界、收盤補抓、五日核對與工作站前端）。
- `npm run build:css`：修改 `index.html` 或 `workstation.js` 的 Tailwind 類別後重建 `assets/workstation.css`。
- `tsc -p jsconfig.json`：檢查 `shared/` 共用模組 JSDoc 型別（需本機安裝 TypeScript CLI）。
- 本機開啟 [http://localhost:8000/](http://localhost:8000/) 以桌面與手機視窗核對大盤與個股切換、44 日走勢、日期選取與匯出。

### 實盤績效與歷史回測

```sh
node scripts/live-performance.mjs 2026-11-26 2026-11-30
node research/backtest.mjs
node research/taiex-backtest.mjs
node research/five-day-backtest.mjs
```

- `live-performance.mjs` 依每月 CSV 統計大盤與個股的盤前準時率、已配對誤差與方向命中率。
- `research/` 三支回測腳本讀寫 [research/parameters/](../research/parameters/) 內的歷史研究參數（`backtest.mjs` 與 `five-day-backtest.mjs` 加上 `--write` 才寫檔）。

## 每日排程時序（台灣時間）

主工作流程（`.github/workflows/daily-price-tracking.yml`）與備援工作流程（`premarket-recovery.yml`）共用同一寫入佇列，成功更新後自動提交至 `main` 並觸發 GitHub Pages 重建。

| 台灣時間 | 工作內容 |
| --- | --- |
| `04:00`–`05:59` | 備援排程若於此區間啟動，安排唯讀待命等到 `06:00` 準時補盤前預測 |
| `06:00`–`08:59` | **正式盤前寫入時段**；主排程 `07:00`、`07:20` 與備援 `06:43`、`07:11`、`07:41`、`08:11`、`08:41` 依缺項補寫單日 CSV 與五日 JSON |
| `09:15` | 盤前稽核（`audit`），檢查當日各追蹤標的的單日預測與五個目標價是否齊全，缺漏時標示失敗 |
| `15:00`–`16:59` | 備援排程提早啟動時安排待命等到 `17:00` 補收盤 |
| `17:00`、`17:45` | 查詢證交所 OpenAPI／全市場收盤表／月報（個股備援 FinMind）補寫當日實際收盤與 `data/taiex.json` |

- 盤前預測必須在 `06:00:00` 起、`09:00:00` 前開始並完成；逾時留白、重跑保留已發布的原值與時間。
- 資料部分成功時先保存成功項，缺項列入 Actions 摘要與 [每月異常紀錄](../data/tracking-incidents)。

## 手動核對與排查

```sh
node scripts/daily-price-tracking.mjs verify YYYY-MM-DD
node scripts/daily-price-tracking.mjs audit YYYY-MM-DD
node scripts/daily-price-tracking.mjs check-paths YYYY-MM-DD
node scripts/daily-price-tracking.mjs check-recovery
```

- `verify`：唯讀驗證指定已收盤交易日的 FinMind／證交所連線及當日追蹤標的的模型計算，不修改 CSV。
- `audit`：於當日 `09:00` 後唯讀核對單日 CSV 與五日 JSON 缺漏。
- `check-paths`：發布後立即核對當日各追蹤標的的五個有效目標價、交易日次序、產生時間，以及第 1 天與 CSV 的價格、方向、版本一致性。
- `check-recovery`：唯讀檢視依當前台灣時間是否需要待命或補跑。

發現缺項時，先檢視 GitHub Actions 摘要中的台灣啟動時間、缺漏代號與來源錯誤，再對照 [每月異常紀錄](../data/tracking-incidents)。交易日 `09:00` 前可在 Actions 手動觸發 `forecast` 補缺項；收盤缺漏則可隨時以 `retry` 補抓。五日路徑與稽核起算日為 `2026-11-26`。

## 自訂觀察清單與排程追蹤標的

預設排程與工作站初始觀察清單集中定義於 [data/tracked-stocks.json](../data/tracked-stocks.json)，由排程腳本（[scripts/price-tracking-market.mjs](../scripts/price-tracking-market.mjs)、[scripts/daily-price-tracking.mjs](../scripts/daily-price-tracking.mjs)）與前端工作站共用 [shared/tracked-stocks.js](../shared/tracked-stocks.js) 解析：

1. **直接編輯 `data/tracked-stocks.json`**：於 `stocks` 陣列新增或調整個股項目：
   - `code`：台股或 ETF 代號（如 `"2454"`、`"0050"`、`"00679B"`）。若未填 `name` 或 `sector`，系統會自動由 [shared/stock-dict.js](../shared/stock-dict.js) 內建字典補齊中文名稱與產業分類。
   - `startDate`：**排程與稽核啟用日（`YYYY-MM-DD`，台灣時間）**。新增正式排程追蹤標的時，請填寫生效當日或下一個交易日（例如 `"2026-12-01"`），使 `activeTrackedCodesForDate`、`tracking-incidents.mjs` 與 `live-performance.mjs` 僅自該日起納入核對，避免過去歷史交易日因無該檔紀錄而被誤判為缺漏。
   - `endDate`：最後追蹤日（含當日）。工作站於台灣時間 17:00 起顯示下一交易日的正式清單，排程與稽核仍依交易日判斷是否應納入。
   - `enabled`：設為 `false` 可暫停該檔排程抓取與稽核，同時完整保留 `data/daily-price-tracking/` 既有歷史發布紀錄。
   - `basePrice`、`peakPrice`、`dipPrice`（選填）：供工作站「完整循環示範」模式作基準價參考。
2. **以 CSV 覆寫正式清單（選用）**：若習慣以試算表維護，可於 `data/tracked-stocks.csv` 建立含中英文表頭的檔案（例如 `code,name,sector,startDate,endDate,enabled` 或 `股票代號,中文名稱,產業分類,啟用日,最後追蹤日,啟用`）；當 `data/tracked-stocks.csv` 存在且非空時，批次排程與工作站都會優先採用其個股清單，並保留 `data/tracked-stocks.json` 的大盤 `taiex` 設定。
3. **僅在瀏覽器調整個人觀察清單**：不需修改儲存庫檔案，可直接於工作站導覽列開啟「編輯觀察清單」新增、排序、改名或匯入／匯出 CSV 與 JSON（儲存於瀏覽器 `localStorage`），隨時可一鍵重設回 `data/tracked-stocks.json` 預設清單。
4. **更新全市場台股／ETF 中文名稱靜態檔（`data/tw-stock-names.json`）**：
   ```sh
   node scripts/sync-stock-names.mjs
   node scripts/sync-stock-names.mjs --offline-seed
   ```
   預設串接證交所官方免金鑰 OpenAPI（`STOCK_DAY_ALL`、`opendata/t187ap03_L`）與櫃買中心 OpenAPI 同步全市場數千檔股票與 ETF 中文名稱及產業別；無外網環境可加 `--offline-seed` 以 `shared/stock-dict.js` 內建字典與既有資料合併產出。
