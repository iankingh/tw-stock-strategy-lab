# 文件入口

- [本機啟動與部署](../README.md#快速啟動與部署)說明如何啟動靜態網站與設定 GitHub Pages。
- [工作站操作指南](guides/workstation.md)說明選股、觀察清單、收盤核對、圖表操作和匯出。
- [模組相依圖與行情資料流](architecture/flow.md)說明網站、正式排程和發布資料的關係。
- [工作站模組](#工作站模組)列出前端的程式入口、功能目錄與測試位置。
- [共用模組與每日排程](#共用模組與每日排程)對照公開入口、實作目錄與測試。
- [功能與權限](#功能與權限)列出訪客、維護者和排程各自能執行的操作。
- [協作角色](#協作角色)說明工作分工與交付前的檢查項目。
- [模型與發布格式](forecast.md)說明預測規則、盤前 CSV 和五日路徑。
- [歷史研究指南](research/README.md)列出回測輸入、報告、參數與更新順序，並收錄[盤前試算紀錄](research/premarket-trial-2026-11-25.md)。
- [頁面與 API 對照](architecture/api-catalog.md)可依首頁操作或 API 代號查找程式入口。
- [資料來源與外部依賴](architecture/external-services.md)記錄行情、參考訊號和稽核服務的呼叫方式及備援。
- [驗收清單](verification/workstation.md)依改動範圍列出測試、人工驗收及留存證據的方式。
- [排程、部署後核對與回復](operations.md)提供批次時序與補抓指令。
- [維護決策](decisions.md)保存有日期的取捨與決策證據。
- [異常月報](../data/tracking-incidents/)保存實際排程異常、稽核證據與補齊狀態。

## 工作站模組

[首頁](../index.html)只載入一個 JavaScript 入口 [workstation.js](../assets/js/workstation.js)。`createWorkstation` 建立每個工作站各自的狀態並串接模組，`start` 綁定事件並載入資料，`rebuildAndRenderAll` 在切換標的或參數後重新計算與繪圖。[座標](../assets/js/chart/layout.js)、[圖層](../assets/js/chart/layers.js)和[買賣點](../assets/js/chart/markers.js)由 SVG 模組依序組合。

| 要修改的功能 | 從這裡開始 |
| --- | --- |
| 初始狀態、個人設定、代號與股名搜尋 | [core/state.js](../assets/js/core/state.js)、[storage.js](../assets/js/core/storage.js)、[stocks.js](../assets/js/core/stocks.js) |
| 行情、股名字典與快照、盤前 CSV、外部訊號 | [services/](../assets/js/services/)，依[頁面與 API 對照](architecture/api-catalog.md)查找請求 |
| 觀察清單、異常月報、CSV、JSON 與截圖 | [features/watchlist.js](../assets/js/features/watchlist.js)、[watchlist-files.js](../assets/js/features/watchlist-files.js)、[incidents.js](../assets/js/features/incidents.js)、[export.js](../assets/js/features/export.js) |
| 日 K 與情境資料、全週期示範、繪圖、日期選取與放大 | [chart/dataset.js](../assets/js/chart/dataset.js)、[demo.js](../assets/js/chart/demo.js)、[svg.js](../assets/js/chart/svg.js)、[interaction.js](../assets/js/chart/interaction.js) |
| 按鈕事件、表單、摘要、側欄與情境卡 | [ui/events.js](../assets/js/ui/events.js)、[controls.js](../assets/js/ui/controls.js)、[summary.js](../assets/js/ui/summary.js)、[sidebar.js](../assets/js/ui/sidebar.js)、[scenarios.js](../assets/js/ui/scenarios.js) |

[入口測試](../test/workstation.test.mjs)檢查模組載入與狀態隔離。[功能測試](../test/workstation/)使用同一套前端模組，以固定日期、記憶體儲存和模擬請求重現行情及操作。

## 共用模組與每日排程

網頁和腳本沿用下表的公開入口。調整單一功能時，可從對應目錄找到實作與測試。

| 公開入口 | 實作分工 | 測試 |
| --- | --- | --- |
| [stock-dict.js](../shared/stock-dict.js) | [stocks/](../shared/stocks/) 中的 `names.js` 與 `builtin.js` 保存內建資料，`twse.js` 和 `finmind.js` 解析供應方資料，`search.js` 處理股名查詢 | [股名字典](../test/stocks/dictionary.test.mjs) |
| [tracked-stocks.js](../shared/tracked-stocks.js) | [stocks/](../shared/stocks/) 中的 `config.js` 決定清單來源，`csv.js` 解析欄位，`normalize.js` 正規化標的，`active.js` 判斷生效日期，`serialization.js` 輸出清單 | [清單設定](../test/stocks/config.test.mjs)、[生效期間](../test/stocks/active.test.mjs) |
| [indicators.js](../shared/indicators.js) | [indicators/](../shared/indicators/) 計算漲跌、K 線型態與技術指標，分開處理葛蘭碧規則和八點摘要 | [指標與法則](../test/indicators/technical.test.mjs) |
| [screenshot-card.js](../shared/screenshot-card.js) | [screenshot/](../shared/screenshot/) 整理圖卡資料、轉換 SVG、繪製 Canvas、下載或複製 PNG | [策略圖卡](../test/screenshot/card.test.mjs) |
| [external-signals.js](../shared/external-signals.js) | [signals/](../shared/signals/) 分別解析 Trump Code 與台指期夜盤 | [外部訊號](../test/signals/external.test.mjs) |
| [daily-price-tracking.mjs](../scripts/daily-price-tracking.mjs) | [tracking/](../scripts/tracking/) 的 `context.mjs` 決定標的與發布目錄，`forecast.mjs` 和 `close.mjs` 執行盤前與收盤作業，`schedule.mjs` 處理待命與補跑，`slots.mjs` 定義主排程和跨日歸屬 | [排程與稽核](../test/tracking/) |

## 功能與權限

| 角色 | 可操作範圍 |
| --- | --- |
| 網站訪客 | 免登入查看公開行情、盤前預測及稽核紀錄。個人清單可新增、排序、改名、刪除及匯入匯出，變更儲存在目前的瀏覽器。 |
| 儲存庫維護者 | 依 GitHub 儲存庫權限更新正式追蹤標的、部署網站及手動觸發排程。 |
| GitHub Actions | 依工作流程授權讀取執行紀錄，並發布每月 CSV、五日路徑、日 K 與稽核紀錄。 |

## 協作角色

所有角色先讀取[專案協作指引](../AGENTS.md)，可由同一位協作者依任務範圍擔任。

| 角色 | 工作範圍 | 交付前核對 |
| --- | --- | --- |
| 工作站維護 | 維護 `index.html` 與[工作站模組](#工作站模組) | 用手機和桌面檢查操作路徑，更新[頁面與 API 對照](architecture/api-catalog.md)。 |
| 模型與發布維護 | 維護共用模型、行情處理、日曆與 Actions 排程 | 依[驗收清單](verification/workstation.md)核對模型版本、盤前時間與發布資料。 |
| 文件與驗收 | 核對文件、實際端點及重現步驟 | 更新文件索引與[維護決策](decisions.md)，附上可重現的驗證結果。 |
