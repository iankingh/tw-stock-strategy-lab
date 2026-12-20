export const EXTERNAL_SIGNAL_DISCLAIMER =
  '外部訊號與台指期夜盤僅供盤前輔助觀察，完全獨立且不影響正式 workstation-ma20-v2 預測模型。';

/**
 * 外部公開多空參考連結（純淨直連網址，嚴禁夾帶任何第三方轉址參數）。
 */
export const EXTERNAL_SIGNAL_LINKS = Object.freeze({
  trumpCode: 'https://trumpcode.washinmura.jp/',
  trumpCodeReportJson: 'https://raw.githubusercontent.com/sstklen/trump-code/main/data/daily_report.json',
  taifexNightQuote: 'https://mis.taifex.com.tw/futures/AfterHoursSession/EquityIndices/FuturesDomestic/',
  taifexOpenApi: 'https://openapi.taifex.com.tw/v1/DailyMarketReportFut'
});
