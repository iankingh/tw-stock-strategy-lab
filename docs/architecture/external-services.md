# 資料來源與外部服務

GitHub Pages 在同源提供 `data/` 裡的已發布資料。瀏覽器直接向其他主機取得個股日 K、股名和外部訊號。GitHub Actions 與手動腳本各自連線收集行情後才更新儲存庫檔案。兩條路徑共用 [模型與資料規格](../forecast.md)。首頁觸發位置可用 API 代號反查[頁面對照表](api-catalog.md)。

## 瀏覽器直接請求

| API 或使用位置 | 維護方與目的端點 | 傳送資料與認證 | 無法取得時 |
| --- | --- | --- | --- |
| `TWSE-SNAPSHOT` | 臺灣證券交易所 `https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL` | 公開 GET，無查詢參數或金鑰。 | 啟動與備援共用進行中的請求。略過無日期、無效日期、休市日、未來日期及早於快取的報價。請求失敗後可重試。 |
| `FM-NAMES` | FinMind `https://api.finmindtrade.com/api/v4/data` | 公開 GET，`dataset=TaiwanStockInfo`，無權杖。 | 保留快取、站內靜態檔與內建字典可用資料。 |
| `STOCK-BARS` | FinMind 同一端點 | 公開 GET，`dataset=TaiwanStockPrice`、股票代號、起日，無權杖。 | 嘗試採用證交所收盤快照。無快照時顯示查無資料或行情載入失敗狀態。 |
| `TRUMP-REPORT` | Trump Code 報表維護者，GitHub Raw `https://raw.githubusercontent.com/sstklen/trump-code/main/data/daily_report.json` | 公開 GET，無查詢參數或金鑰。 | 顯示摘要暫缺，仍可開啟公開觀測站。 |
| `TX-TAIFEX` | 臺灣期貨交易所 `https://openapi.taifex.com.tw/v1/DailyMarketReportFut` | 公開 GET，無查詢參數或金鑰。 | 改查 `TX-FINMIND`。 |
| `TX-FINMIND` | FinMind `https://api.finmindtrade.com/api/v4/data` | 公開 GET，`dataset=TaiwanFuturesDaily`、`data_id=TX`、起日，無權杖。 | 顯示夜盤收盤資料暫缺，保留期交所即時行情連結。 |
| 首頁載入字型 | Google Fonts `https://fonts.googleapis.com/css2` 與字型樣式指定的資源 | 樣式表傳送字型家族與字重，無 API 金鑰。 | 採用 CSS 指定的後備字型。 |

外部訊號面板在手機預設收合。載入時沿用既有請求，展開後可檢視來源提供的摘要。收盤核對只讀同源的每月 CSV。全螢幕使用瀏覽器功能或站內對話框，匯入預覽及清單操作均在本機完成。

[行情模組](../../assets/js/services/market.js)載入個股日 K，[股名字典模組](../../assets/js/services/stock-dictionary.js)取得股名與證交所快照，[外部訊號模組](../../assets/js/services/external-signals.js)讀取 Trump Code 和夜盤報價。字型由 [index.html](../../index.html) 載入。

行情連結會另開第三方頁面。按「大盤盤中行情」開啟證交所 MIS 的 `/stock/index.jsp`，個股的「盤中行情」開啟 `/stock/fibest.jsp?stock={代號}`。「期交所盤後即時行情」開啟 `mis.taifex.com.tw` 的 `/futures/AfterHoursSession/EquityIndices/FuturesDomestic/`。「公開觀測站」開啟 `trumpcode.washinmura.jp/`；異常紀錄對話框亦提供 GitHub 原始目錄輔助連結。這些導覽未由工作站附加 API 憑證，目的頁的顯示由各供應方處理。

## 排程與維護腳本

下表的證交所、櫃買中心及 FinMind 請求皆為公開 GET，程式未附 API 金鑰。

| 呼叫端與用途 | 維護方與端點 | 傳送資料 | 無法取得時 |
| --- | --- | --- | --- |
| `price-tracking-market.mjs` 的 `loadCalendar` | 證交所 `www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule` | 西元年首日、JSON 格式。 | 當共用日曆未涵蓋且無有效回應時，回報無法確認交易日。 |
| `finMindPrices` 預測歷史行情與收盤備援 | FinMind `api.finmindtrade.com/api/v4/data` | `TaiwanStockPrice`、代號、起訖日。 | 涉及的標的列入缺漏，已取得項目依排程規則保存。 |
| [研究行情下載](../../research/download-history.mjs) | FinMind `api.finmindtrade.com/api/v4/data` | 逐檔查詢[固定研究標的](../../research/inputs/symbols.json)的 `TaiwanStockPrice`，另以 `TaiwanStockTradingDate` 核對交易日。兩者都指定起訖日。 | 查詢或完整性檢查失敗時中止，保留原始封存行情。 |
| `latestTWSEPrices` 上市個股收盤 | 證交所 `openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL` | 無查詢參數。 | 嘗試指定日報表。 |
| `latestTPExPrices` 上櫃個股／債券 ETF 收盤 | 櫃買中心 `www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes` | 無查詢參數（僅針對判定為 `tpex` 市場之追蹤標的呼叫）。 | 嘗試證交所報表或於補抓時段改查 FinMind。 |
| `datedTWSEPrices` 指定日收盤 | 證交所 `www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX` | 交易日、`ALLBUT0999`、JSON 格式。 | 需要時依序查個股月報與 FinMind。 |
| `historicalTWSEClose` 個股月報 | 證交所 `www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY` | 日期、股票代號、JSON 格式。 | 嘗試 FinMind 的指定日收盤資料。 |
| `taiex.mjs` 大盤歷史行情 | 證交所 `www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_HIST` | 月初日期與 JSON 格式。 | 回報抓取錯誤，保留原封存檔。 |
| `sync-stock-names.mjs` 同步上市收盤表 | 證交所 `openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL` | 無查詢參數。 | 使用其他成功來源與既有／內建資料。 |
| 同步上市公司資料 | 證交所 `openapi.twse.com.tw/v1/opendata/t187ap03_L` | 無查詢參數。 | 使用其他成功來源與既有／內建資料。 |
| 同步上櫃收盤表 | 櫃買中心 `www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes` | 無查詢參數。 | 使用其他成功來源與既有／內建資料。 |
| 同步上櫃公司資料 | 櫃買中心 `www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O` | 無查詢參數。 | 使用其他成功來源與既有／內建資料。 |
| `tracking-incidents.mjs` 查執行清單 | GitHub REST `GET /repos/{repo}/actions/workflows/{workflow}/runs` | 儲存庫、工作流程、分支、時間區間與分頁參數，使用 Actions 提供的 `GH_TOKEN`。 | 工作失敗，供後續依稽核進度回查。 |
| 同腳本查重跑前的嘗試 | GitHub REST `GET /repos/{repo}/actions/runs/{id}/attempts/{attempt}` | 儲存庫、run ID、嘗試次數，使用 `GH_TOKEN`。 | 工作失敗，供後續回查。 |
| 同腳本查失敗步驟與待命取消 | GitHub REST `GET /repos/{repo}/actions/runs/{id}/attempts/{attempt}/jobs` | 儲存庫、run ID、嘗試次數與分頁參數，使用 `GH_TOKEN`。依工作與步驟結果核對是否只有 `standby` 取消。 | 查詢失敗時由後續稽核回查。無法辨識取消工作時保留原始狀態。 |
| 同腳本查失敗日誌 | GitHub CLI `gh run view --log-failed` | 儲存庫、run ID 與嘗試次數，使用 `GH_TOKEN`。 | 日誌未就緒或過期時，仍用 jobs API 紀錄失敗步驟。 |

股名同步至少須取得一項有效的上市來源。兩項上市來源都缺資料時，腳本會報錯，可依維運手冊使用離線模式。

每日行情由[排程入口](../../scripts/daily-price-tracking.mjs)分派給[盤前預測](../../scripts/tracking/forecast.mjs)與[收盤補抓](../../scripts/tracking/close.mjs)。各資料來源的請求程式見 [行情與日曆](../../scripts/price-tracking-market.mjs)、[大盤行情](../../scripts/taiex.mjs)、[股名同步](../../scripts/sync-stock-names.mjs)與[稽核](../../scripts/tracking-incidents.mjs)。各 Actions 工作的認證權限見[工作流程](../../.github/workflows/)。
