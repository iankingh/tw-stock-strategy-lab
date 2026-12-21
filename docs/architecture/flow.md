# 工作站與發布流程

## 模組相依圖

箭頭由呼叫端指向使用的模組。網站只有 [workstation.js](../../assets/js/workstation.js) 一個入口，每個工作站各自保存狀態和請求。

```mermaid
flowchart TD
  entry[workstation.js] --> ui[ui 控制項與摘要]
  entry --> services[services 行情與盤前紀錄]
  entry --> watch[features/watchlist.js]
  watch --> files[watchlist-files.js 匯入與匯出]
  entry --> core[core 狀態、儲存與搜尋]
  core --> stocks[shared/stocks]
  services --> stocks
  entry --> dataset[chart/dataset.js]
  dataset --> model[shared/forecast-model.js]
  dataset --> indicators[shared/indicators.js]
  entry --> svg[chart/svg.js]
  svg --> layout[layout.js 座標與刻度]
  svg --> layers[layers.js 指標與日 K]
  svg --> markers[markers.js 買賣點與避讓]
  cli[daily-price-tracking.mjs] --> tracking[scripts/tracking]
  tracking --> model
  tracking --> stocks
  tracking --> slots[slots.mjs 排程與日期]
  audit[tracking-incidents.mjs] --> slots
```

## 行情資料流

```mermaid
flowchart LR
  quotes[FinMind 個股與證交所大盤] --> dates[驗證截至昨收的 21 個交易日]
  dates --> model[盤前 MA20]
  model --> csv[每月 CSV]
  model --> paths[五日 JSON 與索引]
  close[收盤與補抓] --> csv
  csv --> summary[今日預測與收盤核對]
  csv --> audit[缺漏稽核]
  paths --> audit
  audit --> incidents[異常月報]
  history[個股日 K 或大盤檔案] --> chart[工作站 44 日情境]
  snapshot[證交所快照] --> chart
  manual[手動校正] --> chart
```

- [時段表](../../scripts/tracking/slots.mjs)決定主排程模式及歸屬日期。備援按實際台灣時間判斷，仍受盤前寫入時段限制。
- [每日工作](../../.github/workflows/daily-price-tracking.yml)與[異常稽核](../../.github/workflows/tracking-incidents.yml)共用[發布步驟](../../.github/actions/publish-tracking/action.yml)。前者即使部分失敗也會嘗試保存成功項。推送成功才通知 Pages，無異動時略過。
- [工作站時鐘](../../assets/js/services/trading-clock.js)於 17:00 和午夜更新清單，分頁回到前景時再核對。自訂清單保留原順序，正式標記按生效日更新。今日盤前資格只看當日。
- [搜尋索引](../../shared/stocks/search.js)依工作站各自建立。股名字典、清單或自訂名稱更新後重建。瀏覽器的手動校正和情境走勢不寫入發布檔。

查詢各請求的觸發時機與失敗處理，請見[頁面與 API 對照](api-catalog.md)與[外部依賴](external-services.md)。
