# 維護決策

## 2026-12-02　股票代碼與中文名稱

工作站、排程缺漏摘要與異常月報並列代碼和中文名稱，例如「2330 台積電」。顯示名稱優先採用清單指定的名稱，再查[台股名稱字典](../data/tw-stock-names.json)與內建對照。查無名稱時顯示原代碼，以保留 ETF 的前導零和字母尾碼。每月行情 CSV、五日路徑 JSON 與行情查詢以原代碼識別標的。

## 2026-12-02　決策與執行狀態的保存

維護決策以 Markdown 記在 `docs/`，每月排程異常沿用 [Markdown 月報](../data/tracking-incidents)。供程式讀寫的日期以 JSON 保存，讓排程與網頁能直接讀取對應欄位。

| 檔案 | 日期用途 |
| --- | --- |
| [taiex-start.json](../data/taiex-start.json) | `startDate` 記錄大盤盤前準時率的實際起算日。 |
| [last-check.json](../data/tracking-incidents/last-check.json) | `lastCheck` 記錄最近完成稽核的台灣日期，供下次回查與工作站顯示。 |
