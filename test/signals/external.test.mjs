import test from 'node:test';
import assert from 'node:assert/strict';
import * as externalSignals from '../../shared/external-signals.js';
import { EXTERNAL_SIGNAL_LINKS, parseTrumpCodeReport, parseTxNightSummary } from '../../shared/external-signals.js';

test('EXTERNAL_SIGNAL_LINKS 提供純淨直連網址，parseTrumpCodeReport 容錯各種格式絕不拋錯', () => {
  assert.equal(EXTERNAL_SIGNAL_LINKS.trumpCode, 'https://trumpcode.washinmura.jp/');
  assert.doesNotMatch(EXTERNAL_SIGNAL_LINKS.trumpCode, /disq\.us/i);
  for (const url of Object.values(EXTERNAL_SIGNAL_LINKS)) {
    assert.doesNotMatch(url, /disq\.us/i);
    assert.match(url, /^https:\/\//);
  }

  // 空值、損毀 JSON、陣列皆安全回傳 available: false
  for (const bad of [null, undefined, '', '{broken json', [], 42, {}]) {
    const res = parseTrumpCodeReport(bad);
    assert.equal(res.available, false);
    assert.equal(res.sourceUrl, 'https://trumpcode.washinmura.jp/');
  }

  // 標準每日報告物件
  const bullReport = parseTrumpCodeReport(JSON.stringify({
    date: '2026-11-30',
    direction: 'BULLISH',
    confidence: 0.815,
    summary: '半導體關稅豁免訊號明確，費半與台積電 ADR 偏多看待。',
    signals: [{ code: 'TSM', direction: 'LONG' }]
  }));
  assert.equal(bullReport.available, true);
  assert.equal(bullReport.date, '2026-11-30');
  assert.equal(bullReport.bias, 'BULL');
  assert.equal(bullReport.direction, '偏多');
  assert.equal(bullReport.confidence, 81.5);
  assert.equal(bullReport.confidenceLabel, '81.5%');
  assert.match(bullReport.summary, /半導體關稅豁免/);

  // 欄位變動（僅含 generated_at 與 predictions 陣列）仍可自動歸納
  const variantReport = parseTrumpCodeReport({
    generated_at: '2026-11-29T22:15:00Z',
    predictions: [
      { action: 'SHORT', confidence: '74%', reason: '貿易壁壘升溫壓抑指數' },
      { action: 'BEAR', confidence: '68%' }
    ]
  });
  assert.equal(variantReport.available, true);
  assert.equal(variantReport.date, '2026-11-29');
  assert.equal(variantReport.bias, 'BEAR');
  assert.equal(variantReport.direction, '偏空');
  assert.equal(variantReport.confidence, 74);

  // 複合方向詞彙（STRONG_BUY / SHORT_SELL）、字串 market_impact 與非百分比 score 防誤判
  const compoundBuy = parseTrumpCodeReport({
    date: '2026-12-07',
    action: 'STRONG_BUY',
    score: 8,
    analysis: { summary: '科技股關稅利空出盡' }
  });
  assert.equal(compoundBuy.available, true);
  assert.equal(compoundBuy.bias, 'BULL');
  assert.equal(compoundBuy.direction, '偏多');
  assert.equal(compoundBuy.confidence, null, '1-10 的 score 不應被誤判為百分比信心值');
  assert.match(compoundBuy.summary, /科技股關稅利空出盡/);

  const compoundSell = parseTrumpCodeReport({
    date: '2026-12-07',
    market_impact: 'SHORT_SELL',
    market_summary: '短線波動放大'
  });
  assert.equal(compoundSell.bias, 'BEAR');
  assert.equal(compoundSell.direction, '偏空');
});

test('parseTxNightSummary 支援期交所 DailyMarketReportFut（過濾 "-" 與價差單）與 FinMind TaiwanFuturesDaily 並標註交易日', () => {
  // 1. 期交所 OpenAPI DailyMarketReportFut：混合一般盤、遠月 "-" 空值、跨月價差單與近月盤後
  const taifexRows = [
    { Date: '20261127', Contract: 'TX', 'ContractMonth(Week)': '202612', Last: '22650', Change: '+120', 'Change%': '+0.53%', Volume: '88000', TradingSession: '一般' },
    { Date: '20261127', Contract: 'TX', 'ContractMonth(Week)': '202612/202701', Last: '18', Change: '+2', 'Change%': '-', Volume: '1500', TradingSession: '盤後' },
    { Date: '20261127', Contract: 'TX', 'ContractMonth(Week)': '202706', Last: '-', Change: '-', 'Change%': '-', Volume: '0', TradingSession: '盤後' },
    { Date: '20261127', Contract: 'TX', 'ContractMonth(Week)': '202612', Last: '22510', Change: '▼140', 'Change%': '-0.62%', Volume: '54210', TradingSession: '盤後' },
    { Date: '20261127', Contract: 'MTX', 'ContractMonth(Week)': '202612', Last: '22512', Change: '-138', 'Change%': '-0.61%', Volume: '60000', TradingSession: '盤後' }
  ];
  const taifexSummary = parseTxNightSummary(taifexRows);
  assert.equal(taifexSummary.available, true);
  assert.equal(taifexSummary.contract, 'TX');
  assert.equal(taifexSummary.sessionDate, '2026-11-27');
  assert.equal(taifexSummary.close, 22510);
  assert.equal(taifexSummary.change, -140);
  assert.equal(taifexSummary.changePct, -0.62);
  assert.match(taifexSummary.sourceLabel, /2026-11-27/);
  assert.match(taifexSummary.sourceLabel, /期交所/);

  // 2. FinMind TaiwanFuturesDaily：只取 trading_session === 'after_market' 最新交易日主力近月
  const finmindPayload = {
    msg: 'success',
    data: [
      { date: '2026-11-26', futures_id: 'TX', contract_date: '202612', close: 22400, spread: -50, spread_per: -0.22, volume: 41000, trading_session: 'after_market' },
      { date: '2026-11-27', futures_id: 'TX', contract_date: '202612', close: 22650, spread: 120, spread_per: 0.53, volume: 95000, trading_session: 'position' },
      { date: '2026-11-27', futures_id: 'TX', contract_date: '202612', close: 22735, spread: 85, spread_per: 0.38, volume: 48300, trading_session: 'after_market' },
      { date: '2026-11-27', futures_id: 'TX', contract_date: '202703', close: 22760, spread: 80, spread_per: 0.35, volume: 320, trading_session: 'after_market' }
    ]
  };
  const fmSummary = parseTxNightSummary(finmindPayload);
  assert.equal(fmSummary.available, true);
  assert.equal(fmSummary.contract, 'TX');
  assert.equal(fmSummary.sessionDate, '2026-11-27');
  assert.equal(fmSummary.close, 22735);
  assert.equal(fmSummary.change, 85);
  assert.equal(fmSummary.changePct, 0.38);
  assert.match(fmSummary.sourceLabel, /FinMind/);
  assert.match(fmSummary.sourceLabel, /2026-11-27/);

  // 3. 無有效盤後資料時安全降級
  const emptySummary = parseTxNightSummary([{ Date: '20261127', Contract: 'TX', Last: '-', TradingSession: '盤後' }]);
  assert.equal(emptySummary.available, false);
  assert.equal(emptySummary.close, null);
});

test('Trump Code 日報保留完整中文摘要，模型方向與偵測訊號數分開讀取', () => {
  const summary = '測試日報摘要。'.repeat(40);
  const report = parseTrumpCodeReport({
    date: '2026-12-16', direction_summary: { LONG: 1, SHORT: 0, consensus: 'BULLISH' },
    signals_detected: [], models_triggered: 1, summary: { zh: summary, en: 'English' }
  });
  assert.equal(report.direction, '偏多');
  assert.equal(report.signalCount, 0);
  assert.equal(report.summary, summary);
  assert.equal(parseTrumpCodeReport({ signals_detected: ['a', 'b'] }).signalCount, 2);
});

test('EXTERNAL_SIGNAL_LINKS 與 external-signals 模組已徹底移除 baniniTracker 與反指標匯出', () => {
  assert.equal('baniniTracker' in EXTERNAL_SIGNAL_LINKS, false);
  assert.equal('evaluateContrarian8zz' in externalSignals, false);
  assert.deepEqual(
    Object.keys(EXTERNAL_SIGNAL_LINKS).sort(),
    ['taifexNightQuote', 'taifexOpenApi', 'trumpCode', 'trumpCodeReportJson']
  );
});
