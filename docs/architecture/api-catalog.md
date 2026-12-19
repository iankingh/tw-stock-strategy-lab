# 頁面與 API 對照

路由相對於網站根目錄。GitHub Pages 使用 `/tw-stock-strategy-lab/`，所以同源資料以相對路徑讀取。首頁直接存取靜態檔案與跨來源 API，主要呼叫端在 [workstation.js](../../assets/js/workstation.js)，預設清單與欄位預設值亦於模組載入時由 [shared/tracked-stocks.js](../../shared/tracked-stocks.js) 讀取。

`TRACKING-JSON` 和 `TRACKING-CSV` 提供工作站與排程的正式清單。[研究標的](../../research/inputs/symbols.json)僅供歷史回測及封存行情下載使用，首頁不會讀取。

| 頁面 | 觸發動作 | API | 方法與路徑 | 程式入口 |
| --- | --- | --- | --- | --- |
| `/` 首頁 | 進入首頁（模組載入） | `STOCK-DEFAULTS` | `GET ./data/stock-defaults.json` | `shared/tracked-stocks.js` |
| `/` 首頁 | 進入首頁 | `TRACKING-JSON` | `GET ./data/tracked-stocks.json` | `shared/tracked-stocks.js`、`loadTrackedStocksConfig` |
| `/` 首頁 | 進入首頁 | `TRACKING-CSV` | `GET ./data/tracked-stocks.csv` | `loadTrackedStocksConfig` |
| `/` 首頁 | 進入首頁 | `STOCK-NAMES` | `GET ./data/tw-stock-names.json` | `loadStaticStockNames` |
| `/` 首頁 | 進入首頁 | `TWSE-SNAPSHOT` | `GET https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL` | `loadTwseOpenApiSnapshot` |
| `/` 首頁 | 進入首頁（股名字典快取過期或缺少） | `FM-NAMES` | `GET https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInfo` | `loadFinMindStockDict` |
| `/` 首頁 | 進入首頁 | `TRUMP-REPORT` | `GET https://raw.githubusercontent.com/sstklen/trump-code/main/data/daily_report.json` | `loadExternalSignals` |
| `/` 首頁 | 進入首頁 | `TX-TAIFEX` | `GET https://openapi.taifex.com.tw/v1/DailyMarketReportFut` | `loadExternalSignals` |
| `/` 首頁 | 進入首頁（期交所無可用夜盤資料） | `TX-FINMIND` | `GET https://api.finmindtrade.com/api/v4/data?dataset=TaiwanFuturesDaily&data_id=TX&start_date={日期}` | `loadExternalSignals` |
| `/` 首頁 | 進入首頁 | `INDEX-BARS` | `GET ./data/taiex.json` | `loadIndexBars` |
| `/` 首頁 | 進入首頁 | `PREMARKET-CSV` | `GET ./data/daily-price-tracking/{YYYY-MM}.csv` | `loadPremarket` |
| `/` 首頁 | 點選個股快捷鍵或「我的觀察清單」內的個股代號 | `STOCK-BARS` | `GET https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id={代號}&start_date={日期}` | `loadStockBars` |
| `/` 首頁 | 點選個股快捷鍵或「我的觀察清單」內的個股代號（FinMind 無可用日 K，且快照尚未載入） | `TWSE-SNAPSHOT` | `GET https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL` | `loadTwseOpenApiSnapshot` |
| `/` 首頁 | 點選個股快捷鍵或「我的觀察清單」內的個股代號 | `PREMARKET-CSV` | `GET ./data/daily-price-tracking/{YYYY-MM}.csv` | `loadPremarket` |
| `/` 首頁 | 按「查日 K」送出個股搜尋 | `STOCK-BARS` | `GET https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id={代號}&start_date={日期}` | `loadStockBars` |
| `/` 首頁 | 按「查日 K」送出個股搜尋（FinMind 無可用日 K，且快照尚未載入） | `TWSE-SNAPSHOT` | `GET https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL` | `loadTwseOpenApiSnapshot` |
| `/` 首頁 | 按「查日 K」送出個股搜尋 | `PREMARKET-CSV` | `GET ./data/daily-price-tracking/{YYYY-MM}.csv` | `loadPremarket` |
| `/` 首頁 | 按「查日 K」送出大盤搜尋 | `INDEX-BARS` | `GET ./data/taiex.json` | `loadIndexBars` |
| `/` 首頁 | 按「查日 K」送出大盤搜尋 | `PREMARKET-CSV` | `GET ./data/daily-price-tracking/{YYYY-MM}.csv` | `loadPremarket` |
| `/` 首頁 | 點選大盤快捷鍵或手機「回大盤」 | `INDEX-BARS` | `GET ./data/taiex.json` | `loadIndexBars` |
| `/` 首頁 | 點選大盤快捷鍵或手機「回大盤」 | `PREMARKET-CSV` | `GET ./data/daily-price-tracking/{YYYY-MM}.csv` | `loadPremarket` |
| `/` 首頁 | 切回「日 K ＋ 情境」且盤前摘要跨日 | `PREMARKET-CSV` | `GET ./data/daily-price-tracking/{YYYY-MM}.csv` | `loadPremarket` |
| `/` 首頁 | 視窗重新取得焦點且處於「日 K ＋ 情境」 | `PREMARKET-CSV` | `GET ./data/daily-price-tracking/{YYYY-MM}.csv` | `loadPremarket` |
| `/` 首頁 | 按「排程異常紀錄」 | `INCIDENTS-MD` | `GET ./data/tracking-incidents/{YYYY-MM}.md` | `loadIncidentsReport` |
| `/` 首頁 | 按「排程異常紀錄」 | `INCIDENTS-CHECK` | `GET ./data/tracking-incidents/last-check.json` | `loadIncidentsReport` |
| `/` 首頁 | 切換稽核視窗的「查詢月份」 | `INCIDENTS-MD` | `GET ./data/tracking-incidents/{YYYY-MM}.md` | `loadIncidentsReport` |
| `/` 首頁 | 切換稽核視窗的「查詢月份」 | `INCIDENTS-CHECK` | `GET ./data/tracking-incidents/last-check.json` | `loadIncidentsReport` |

收盤核對由 `renderPremarketResult` 使用當日 `PREMARKET-CSV` 的同一列資料。匯入預覽、合併、取代、切換圖表全螢幕及展開外部摘要均使用已載入的資料或使用者選取的檔案，無額外請求。

`INCIDENTS-MD` 沿用五欄月報。手機以卡片顯示各欄，桌面保留表格。網頁依狀態欄將「待命取消」與延遲事件標為黃色，資料已齊標為綠色，失敗及缺漏標為紅色。詳情欄保留執行連結。

`PREMARKET-CSV` 會先讀當月收盤紀錄，有需要時再以相同路徑讀上月檔案。「我的觀察清單」的新增、改名、排序、刪除、重設與匯入匯出均在瀏覽器內處理。盤中行情與外部參考連結會開啟供應方頁面，詳見[外部服務](external-services.md)。
