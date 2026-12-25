# 排程、重現與排查

所有交易日、工作摘要、排程時段與匯出時間統一採台灣時間（`Asia/Taipei`，UTC+08:00），開休市日曆維護於 [shared/trading-calendar.js](../shared/trading-calendar.js)（目前涵蓋 2026–2027 年）。

## 開發與檢查指令

使用 Node.js 26.x，在專案根目錄執行：

```sh
npm ci
npm test
npx playwright install --only-shell chromium
npm run test:browser
npm run build:css
npm run typecheck
python3 -m http.server 8000
```

- 首次執行測試或鎖定檔更新後，先用 `npm ci` 安裝開發依賴。排程測試使用 `yaml` 讀取實際的備援工作流程設定。
- `npm test`：僅執行 `test/**/*.test.mjs`，略過測試輔助檔。執行全部單元測試（涵蓋模型、CSV 解析、集中式追蹤清單與股名字典、盤前邊界、收盤補抓、五日核對與工作站前端）。
- 單獨檢查[工作站模組](README.md#工作站模組)可執行 `node --test test/workstation.test.mjs test/workstation/*.test.mjs`。
- 單獨檢查[共用模組與每日排程](README.md#共用模組與每日排程)可執行 `node --test test/stocks/*.test.mjs test/indicators/*.test.mjs test/screenshot/*.test.mjs test/signals/*.test.mjs test/tracking/*.test.mjs`。
- 修改 `index.html`、`assets/js/**/*.js` 或 `shared/**/*.js` 的 Tailwind 類別後，用 `npm run build:css` 重建 `assets/css/workstation.css`。自訂樣式直接修改 [custom.css](../assets/css/custom.css)，首頁在 Tailwind 之後載入此檔。
- `npm run typecheck`：先依原設定檢查共用模組，再以 [前端設定](../jsconfig.frontend.json) 檢查整個工作站。前端開啟嚴格空值檢查，暫時允許未標註參數的隱含 any。
- `npm run test:browser` 使用 Playwright Chromium。首次執行或升級後先安裝瀏覽器。測試使用固定時間與模擬回應，無須啟動伺服器。
- 本機開啟 [http://localhost:8000/](http://localhost:8000/) 以桌面與手機視窗核對大盤與個股切換、44 日走勢、日期選取與匯出。

[程式碼驗證 CI](../.github/workflows/ci.yml) 在推送或建立、更新 PR 時執行測試、型別檢查、CSS 比對和桌面與手機瀏覽器驗收。僅變更每日發布檔、異常月報與稽核進度或 `data/taiex.json` 時會略過。正式追蹤清單、個股預設值與歷史追蹤期間的變更仍會觸發驗證。

### 實盤績效與歷史回測

```sh
node scripts/live-performance.mjs 2026-11-26 2026-11-30
node research/backtest.mjs
node research/taiex-backtest.mjs
node research/five-day-backtest.mjs
```

- `live-performance.mjs` 依每月 CSV 統計大盤與個股的盤前準時率、已配對誤差與方向命中率。
- 三支回測預設只在終端機顯示報告。加上 `--write` 才會更新對應的[研究參數](../research/parameters/)和[報告](../research/reports/)。五日回測讀取已保存的個股與大盤參數，更新順序見[歷史研究指南](research/README.md)。

## 每日排程時序（台灣時間）

主工作流程（`.github/workflows/daily-price-tracking.yml`）與備援工作流程（`premarket-recovery.yml`）共用同一寫入佇列，成功更新後自動提交至 `main` 並觸發 GitHub Pages 重建。

| 台灣時間 | 工作內容 |
| --- | --- |
| `03:00`–`05:59` | 備援工作在交易日此時段啟動時，唯讀待命至 `06:00`，再交由正式工作檢查並補寫盤前預測 |
| `06:00`–`08:59` | **正式盤前寫入時段**；主排程 `07:00`、`07:20` 與備援 `06:43`、`07:11`、`07:41`、`08:11`、`08:41` 依缺項補寫單日 CSV 與五日 JSON |
| `09:15` | 盤前稽核（`audit`），檢查當日各追蹤標的的單日預測與五個目標價是否齊全，缺漏時標示失敗 |
| `13:00`–`16:59` | 備援工作在交易日此時段啟動時，唯讀待命至 `17:00`，再交由正式工作補收盤 |
| `17:00`、`17:45` | 查詢證交所 OpenAPI／櫃買中心 OpenAPI（上櫃標的）／全市場收盤表／月報（個股備援 FinMind）補寫當日實際收盤與 `data/taiex.json` |

- 主排程依[時段表](../scripts/tracking/slots.mjs)回推最近已到的排程。若週五收盤工作延遲至週末或週一同時段前，仍屬週五。平日休市照常跳過。舊版每日排程保留原本的日期規則。
- 備援依實際啟動時間判斷。待命會占用 GitHub Actions 執行時間，盤前最長 3 小時、收盤最長 4 小時。測試會檢查 `standby` 的 `timeout-minutes`（目前 250 分鐘）至少涵蓋最長待命時間，並另留 10 分鐘準備環境。
- 盤前預測必須在 `06:00:00` 起、`09:00:00` 前開始並完成；逾時留白、重跑保留已發布的原值與時間。
- 資料部分成功時先保存成功項，缺項列入 Actions 摘要與 [每月異常紀錄](../data/tracking-incidents)。

## 手動核對與排查

月報的黃色「待命取消」表示只有備援待命工作被取消，未發現其他失敗。請依執行連結確認原因，並核對同日的「資料已齊」或「期限內缺資料」。若有缺漏，仍依下方流程處理。舊月報保留原始 `cancelled` 狀態。每次執行嘗試只記一次，新增紀錄採用失敗日誌中第一個可辨識的原因。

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

1. **編輯正式清單**。JSON 是陣列，每檔只填代號與中文名稱，例如 `{ "code": "0050", "name": "元大台灣50" }`。代號使用字串以保留前導零。大盤由系統追蹤。
2. **使用 CSV**。在 `data/tracked-stocks.csv` 以 `code,name` 作為表頭，每行填一檔。若檔案存在且非空，批次與網頁都優先採用 CSV。舊版含額外欄位的 CSV 與含 `stocks` 的 JSON 仍可匯入。

   [個股預設資料](../data/stock-defaults.json) 保存既有標的的啟用日、產業說明與示範價格。**新增正式排程標的時，務必於此處依代號設定生效交易日為 `startDate`**；若未設 `startDate`，`tracking-incidents.mjs` 回查過去 7 天歷史紀錄時會誤判該標的缺漏並使稽核工作失敗。停止追蹤時，將其追蹤期間記入[歷史清單](../data/retired-tracked-stocks.json)，即可從正式清單移除。工作站於台灣時間 17:00 起顯示下一交易日的正式清單。
3. **僅在瀏覽器調整個人觀察清單**：不需修改儲存庫檔案，開啟「我的觀察清單」即可新增、排序、改名或匯出，設定儲存在瀏覽器 `localStorage`。匯入 CSV／JSON 檔或貼上文字後會先顯示筆數。「合併清單」保留現有順序和名稱，新代號依匯入順序附加。「取代清單」及「重設回預設清單」會再次確認。取消預覽不影響原有清單。
4. **更新全市場台股／ETF 中文名稱靜態檔（`data/tw-stock-names.json`）**：
   ```sh
   node scripts/sync-stock-names.mjs
   node scripts/sync-stock-names.mjs --offline-seed
   ```
   預設串接證交所官方免金鑰 OpenAPI（`STOCK_DAY_ALL`、`opendata/t187ap03_L`）與櫃買中心 OpenAPI 同步全市場數千檔股票與 ETF 中文名稱及產業別；無外網環境可加 `--offline-seed` 以[內建股名](../shared/stocks/names.js)、[產業與市場資料](../shared/stocks/builtin.js)與既有資料合併產出。

## 部署後核對與回復

依 [GitHub Pages 部署設定](../README.md#部署到-github-pages)發布。Deployments 顯示成功後，開啟工作站，核對首頁、最新盤前預測與異常紀錄。資料缺漏時，依[手動核對與排查](#手動核對與排查)確認受影響日期及標的。若網站程式有問題，維護者可還原該次程式變更後重新部署，並保留同期排程產出的行情檔與日誌。

## 獨立缺漏預警

[行情缺漏預警](../.github/workflows/tracking-monitor.yml) 在台灣時間平日 08:30 檢查單日與五日預測，17:30 檢查收盤價與取得時間。只讀取 main，休市跳過。缺漏會在工作摘要列出標的並讓該次檢查失敗。手動重跑依最近的平日時段核對，也可執行 `node scripts/tracking/monitor.mjs`。

預警不參與寫入佇列。GitHub 排程仍可能延遲，摘要會列出實際檢查時間。月報新增的完成紀錄按原始取得時間標明「期限內完成」或「事後補齊」，不回填舊預測。
