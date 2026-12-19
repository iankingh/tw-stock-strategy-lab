# 歷史回測與試算

這裡保存截至 2026-11-17 的歷史研究。正式盤前預測與網頁 44 日走勢採用的模型見[預測模型與發布格式](../forecast.md)。

## 重現報告

在專案根目錄使用 Node.js 26.x。三支回測都能離線執行，預設將報告印到終端機，保留原有檔案。

| 回測 | 唯讀指令 | 報告 | 參數 |
| --- | --- | --- | --- |
| 六檔個股 | `node research/backtest.mjs` | [個股報告](../../research/reports/results.md) | [個股參數](../../research/parameters/daily-model-parameters.json) |
| 加權指數 | `node research/taiex-backtest.mjs` | [大盤報告](../../research/reports/taiex-results.md) | [大盤參數](../../research/parameters/taiex-model-parameters.json) |
| 五個交易日 | `node research/five-day-backtest.mjs` | [五日報告](../../research/reports/five-day-results.md) | [五日參數](../../research/parameters/five-day-parameters.json) |

要更新檔案時，在對應指令後加上 `--write`。每次只會覆寫該列的報告與參數。五日回測會讀取已保存的個股與大盤參數，因此完整更新時依下列順序執行。

```sh
node research/backtest.mjs --write
node research/taiex-backtest.mjs --write
node research/five-day-backtest.mjs --write
```

## 資料來源

- [研究標的](../../research/inputs/symbols.json)固定六檔個股及欄位順序，必須和[封存行情](../../research/inputs/history.csv)的表頭一致。更動正式排程清單時保留這份設定。
- [大盤日 K](../../data/taiex.json)由排程維護。大盤與五日回測只讀取研究期間內的交易日。
- 若要重新下載個股行情，執行 `node research/download-history.mjs`。這支工具會連線至 FinMind，檢查資料後直接覆寫封存行情。重現既有報告時可略過下載，以保留原始資料摘要。
- [2026-11-25 盤前試算](premarket-trial-2026-11-25.md)保留當時的教學情境，與[實際發布紀錄](../../data/daily-price-tracking/)分開保存。
