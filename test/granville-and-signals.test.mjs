import test from 'node:test';
import assert from 'node:assert/strict';
import * as calendar from '../shared/trading-calendar.js';
import {
  GRANVILLE_RULE_ORDER,
  computePriceDelta,
  formatPriceDelta,
  scoreGranvilleRule,
  computeTechnicalIndicators,
  applyBaselineRule,
  summarizeGranvillePoints
} from '../shared/indicators.js';
import {
  prepareStandaloneChartSVG,
  renderStrategyCardToBlob,
  exportStrategyScreenshot,
  sanitizeScreenshotFilename
} from '../shared/screenshot-card.js';
import * as externalSignals from '../shared/external-signals.js';
import {
  EXTERNAL_SIGNAL_LINKS,
  parseTrumpCodeReport,
  parseTxNightSummary
} from '../shared/external-signals.js';

/**
 * 依收盤價序列建立測試用歷史 K 棒陣列。
 * @param {number[]} closes
 * @param {Partial<Record<number, {open?:number, high?:number, low?:number, source?:string, isForecast?:boolean, rule?:string|null}>>} [overrides]
 */
function buildBars(closes, overrides = {}) {
  return closes.map((close, idx) => {
    const ov = overrides[idx] || {};
    const open = ov.open ?? close;
    const high = ov.high ?? Math.max(open, close);
    const low = ov.low ?? Math.min(open, close);
    return {
      index: idx,
      date: calendar.shiftDate('2026-08-03', idx).replaceAll('-', '/'),
      open,
      high,
      low,
      close,
      volume: 12000,
      rule: ov.rule ?? null,
      paPattern: null,
      source: ov.source ?? 'finmind',
      isCurrent: idx === closes.length - 1,
      isForecast: ov.isForecast ?? false
    };
  });
}

test('computePriceDelta 與 formatPriceDelta 精確計算漲跌差額與百分比，並防範 null / 0 昨收陷阱', () => {
  // 舊 CSV previous_close === null 時，Number(null) === 0 不可誤算
  assert.deepEqual(computePriceDelta(35.3, null), { change: null, changePct: null });
  assert.deepEqual(computePriceDelta(35.3, undefined), { change: null, changePct: null });
  assert.deepEqual(computePriceDelta(35.3, 0), { change: null, changePct: null });
  assert.deepEqual(computePriceDelta(35.3, -10), { change: null, changePct: null });
  assert.deepEqual(computePriceDelta(NaN, 35.3), { change: null, changePct: null });
  assert.deepEqual(computePriceDelta(null, 35.3), { change: null, changePct: null });

  // 浮點誤差消除（如 19.8 - 19.5 = 0.3000000000000007）
  assert.deepEqual(computePriceDelta(19.8, 19.5), { change: 0.3, changePct: 1.54 });
  assert.deepEqual(computePriceDelta(167, 152), { change: 15, changePct: 9.87 });
  assert.deepEqual(computePriceDelta(149.2, 152.4), { change: -3.2, changePct: -2.1 });
  assert.deepEqual(computePriceDelta(100, 100), { change: 0, changePct: 0 });

  // 個股與大盤格式化（大盤絕不含 $ 號）
  assert.equal(formatPriceDelta(15, 9.87), '+15.00 (+9.87%)');
  assert.equal(formatPriceDelta(-3.2, -2.1), '-3.20 (-2.10%)');
  assert.equal(formatPriceDelta(0, 0), '0.00 (0.00%)');
  assert.equal(formatPriceDelta(956.38, 2.5, { isIndex: true }), '+956.38 點 (+2.50%)');
  assert.equal(formatPriceDelta(-412.5, -1.03, { isIndex: true }), '-412.50 點 (-1.03%)');
  assert.doesNotMatch(formatPriceDelta(956.38, 2.5, { isIndex: true }), /\$/);
  assert.equal(formatPriceDelta(null, 2.5), '—');
  assert.equal(formatPriceDelta(15, null), '—');
});

test('scoreGranvilleRule 完整覆蓋 B1–B4 與 S1–S4 分數權重', () => {
  assert.deepEqual(GRANVILLE_RULE_ORDER, ['B1', 'B2', 'B3', 'B4', 'S1', 'S2', 'S3', 'S4']);
  assert.equal(scoreGranvilleRule('B1'), 15);
  assert.equal(scoreGranvilleRule('B2'), 15);
  assert.equal(scoreGranvilleRule('B3'), 15);
  assert.equal(scoreGranvilleRule('B4'), 10);
  assert.equal(scoreGranvilleRule('S1'), -15);
  assert.equal(scoreGranvilleRule('S2'), -15);
  assert.equal(scoreGranvilleRule('S3'), -15);
  assert.equal(scoreGranvilleRule('S4'), -12);
  assert.equal(scoreGranvilleRule(null), 0);
  assert.equal(scoreGranvilleRule('UNKNOWN'), 0);
});

test('computeTechnicalIndicators 寫入 bar.change、保留既有 B2 條件，且單調漲跌不連續濫標 S4/B4', () => {
  // 1. 既有 B2 條件 100% 相容
  const b2Bars = buildBars([...Array(20).fill(100), 102, 101, 102, 103]);
  computeTechnicalIndicators(b2Bars, 20, 2);
  assert.equal(b2Bars[0].change, 0);
  assert.equal(b2Bars[20].change, 2);
  assert.equal(b2Bars[21].change, -1);
  assert.equal(b2Bars[22].rule, 'B2');
  assert.notEqual(b2Bars[23].rule, 'B2');

  // 2. 單調遞增 100..174（open === high === low === close）：歷史迴圈不應連續每根標 S4
  const monoUp = buildBars(Array.from({ length: 75 }, (_, i) => 100 + i));
  computeTechnicalIndicators(monoUp, 20, 2);
  const s4InLoop = monoUp.filter((b) => b.rule === 'S4');
  assert.equal(s4InLoop.length, 0);
  applyBaselineRule(monoUp.at(-1));
  assert.equal(monoUp.at(-1).rule, 'S4');

  // 3. 單調遞減 174..100：歷史迴圈不應連續每根標 B4
  const monoDown = buildBars(Array.from({ length: 75 }, (_, i) => 174 - i));
  computeTechnicalIndicators(monoDown, 20, 2);
  const b4InLoop = monoDown.filter((b) => b.rule === 'B4');
  assert.equal(b4InLoop.length, 0);
  applyBaselineRule(monoDown.at(-1));
  assert.equal(monoDown.at(-1).rule, 'B4');
});

test('computeTechnicalIndicators 可在真實趨勢與局部極值下偵測完整 B1–B4、S1–S4 八大法則', () => {
  // B1：長期緩跌走平於均線下方，隨後長紅突破走平翻揚的 MA20（約 101.59）
  const b1Closes = [
    ...Array(10).fill(104),
    ...Array(8).fill(100),
    99, 99, 99.2, 102.5
  ];
  const b1Bars = buildBars(b1Closes);
  computeTechnicalIndicators(b1Bars, 20, 2);
  assert.equal(b1Bars.at(-1).rule, 'B1');

  // B3：均線明確上揚且前期在均線上，短暫跌破均線（MA20 約 97.45）洗盤後立刻站回均線之上
  const b3Closes = [
    ...Array(15).fill(95),
    100, 102, 103, 104, 105, 105,
    96.8, // 短暫跌破上揚中的 MA20 (~97.45)
    101.5 // 強勢站回均線之上
  ];
  const b3Bars = buildBars(b3Closes);
  computeTechnicalIndicators(b3Bars, 20, 2);
  assert.equal(b3Bars.at(-1).rule, 'B3');

  // B4：均線下彎且急跌負乖離 <= -4.5%，收出止跌反彈紅 K
  const b4Closes = [...Array(20).fill(100), 98, 92, 93.5];
  const b4Bars = buildBars(b4Closes, {
    22: { open: 91.5, low: 90.0, high: 94.0 }
  });
  computeTechnicalIndicators(b4Bars, 20, 2);
  assert.ok(b4Bars.some((b) => b.rule === 'B4'));

  // S1：高檔走平轉弱，收盤自均線上方貫穿跌破走平／下彎之 MA20（約 98.42）
  const s1Closes = [
    ...Array(10).fill(96),
    ...Array(8).fill(100),
    101, 101, 100.8, 97.5
  ];
  const s1Bars = buildBars(s1Closes);
  computeTechnicalIndicators(s1Bars, 20, 2);
  assert.equal(s1Bars.at(-1).rule, 'S1');

  // S2：均線下彎，股價於均線下方反彈靠近均線受阻再度收低
  const s2Closes = [
    ...Array(15).fill(105),
    100, 98, 97, 96, 95,
    96, 100.8, 99.0
  ];
  const s2Bars = buildBars(s2Closes);
  computeTechnicalIndicators(s2Bars, 20, 2);
  assert.equal(s2Bars.at(-1).rule, 'S2');

  // S3：均線持續下彎（MA20 約 104.7），短暫假突破站上均線隔日隨即跌回均線之下
  const s3Closes = [
    ...Array(15).fill(108),
    100, 98, 97, 96, 95,
    96, 105.5, 99.0
  ];
  const s3Bars = buildBars(s3Closes);
  computeTechnicalIndicators(s3Bars, 20, 2);
  assert.equal(s3Bars.at(-1).rule, 'S3');

  // S4：均線上揚且急漲正乖離 >= +4.5%，高檔收黑拉回（且冷卻間距生效不連續標記）
  const s4Closes = [...Array(20).fill(100), 103, 108, 106.8, 107.2, 106.5];
  const s4Bars = buildBars(s4Closes, {
    22: { open: 108.5, high: 109.2, low: 106.5 },
    24: { open: 107.5, high: 108.0, low: 106.2 }
  });
  computeTechnicalIndicators(s4Bars, 20, 2);
  const s4Indices = s4Bars.filter((b) => b.rule === 'S4').map((b) => b.index);
  assert.equal(s4Indices.length, 1, '冷卻間距應防止短時間重複標記 S4');
});

test('summarizeGranvillePoints 永遠依序回傳 B1–B4, S1–S4 八點全列，正確區分歷史觸發、情境推算與基準參考價', () => {
  const historyBars = buildBars([...Array(20).fill(100), 102, 101, 102, 103]);
  // 手動設定一筆較早與較近的 B1 驗證「取離基準日最近一次歷史 K 棒」
  historyBars[5].rule = 'B1';
  historyBars[5].close = 99.5;
  historyBars[18].rule = 'B1';
  historyBars[18].close = 100.8;

  const forecastBars = [
    {
      index: 24,
      date: '2026/09/08',
      open: 101,
      high: 102,
      low: 99,
      close: 101.2,
      rule: 'B3',
      source: 'forecast',
      isCurrent: false,
      isForecast: true
    },
    {
      index: 25,
      date: '2026/09/09',
      open: 102,
      high: 104,
      low: 101,
      close: 103.4,
      rule: 'B3',
      source: 'forecast',
      isCurrent: false,
      isForecast: true
    },
    {
      index: 26,
      date: '2026/09/10',
      open: 107,
      high: 109,
      low: 106,
      close: 108.5,
      rule: 'S4',
      source: 'forecast',
      isCurrent: false,
      isForecast: true
    }
  ];

  const allBars = [...historyBars, ...forecastBars];
  computeTechnicalIndicators(allBars, 20, 2);
  const summary = summarizeGranvillePoints(allBars, 23, 20, 2);

  assert.equal(summary.length, 8);
  assert.deepEqual(summary.map((p) => p.rule), GRANVILLE_RULE_ORDER);

  // B1：應取離基準日最近一次的歷史觸發（index 18 而非 index 5）
  const b1 = summary.find((p) => p.rule === 'B1');
  assert.equal(b1?.status, 'historical');
  assert.equal(b1?.statusLabel, '歷史觸發');
  assert.equal(b1?.barIndex, 18);
  assert.equal(b1?.price, 100.8);
  assert.equal(b1?.date, historyBars[18].date);

  // B2：由 computeTechnicalIndicators 於 index 22 偵測為歷史觸發
  const b2 = summary.find((p) => p.rule === 'B2');
  assert.equal(b2?.status, 'historical');
  assert.equal(b2?.barIndex, 22);
  assert.equal(b2?.price, 102);

  // B3：歷史未出現，應取預測區最近一個情境點（index 24 而非 25），且漲跌相對於基準日收盤（103）
  const b3 = summary.find((p) => p.rule === 'B3');
  assert.equal(b3?.status, 'scenario');
  assert.equal(b3?.statusLabel, '情境推算');
  assert.equal(b3?.barIndex, 24);
  assert.equal(b3?.price, 101.2);
  assert.equal(b3?.date, '2026/09/08');
  assert.equal(b3?.change, -1.8);
  assert.equal(b3?.changePct, -1.75);

  // S4：預測情境推算（108.5 相對基準日收盤 103 為 +5.50 / +5.34%）
  const s4 = summary.find((p) => p.rule === 'S4');
  assert.equal(s4?.status, 'scenario');
  assert.equal(s4?.barIndex, 26);
  assert.equal(s4?.change, 5.5);
  assert.equal(s4?.changePct, 5.34);

  // B4, S1, S2, S3：未出現於歷史與預測區，應回傳基準參考價與基準日期
  for (const ruleId of ['B4', 'S1', 'S2', 'S3']) {
    const pt = summary.find((p) => p.rule === ruleId);
    assert.equal(pt?.status, 'reference');
    assert.equal(pt?.statusLabel, '基準參考價');
    assert.equal(pt?.barIndex, null);
    assert.equal(pt?.date, historyBars[23].date);
    assert.equal(typeof pt?.price, 'number');
    assert.ok(Number.isFinite(pt?.price) && (pt?.price ?? 0) > 0);
  }
});

test('prepareStandaloneChartSVG 補齊深色底圖、顯式寬高、xmlns、繁中字型與買賣點價位日期標籤', () => {
  const bars = buildBars([...Array(20).fill(100), 102, 101, 102, 103]);
  computeTechnicalIndicators(bars, 20, 2);

  const mockSvg = {
    getAttribute(name) {
      if (name === 'viewBox') return '0 0 920 513';
      return null;
    },
    innerHTML: `
      <g data-bar-index="22" class="cursor-pointer">
        <rect x="406" y="180" width="28" height="16" rx="4" fill="#0f172a" stroke="#f87171" />
        <text x="420" y="192" fill="#f8fafc" font-size="11" text-anchor="middle">B2</text>
      </g>
    `
  };

  const { svgString, width, height } = prepareStandaloneChartSVG(mockSvg, {
    chartData: bars,
    isIndex: false
  });

  assert.equal(width, 920);
  assert.equal(height, 513);
  assert.match(svgString, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svgString, /width="920"/);
  assert.match(svgString, /height="513"/);
  assert.match(svgString, /fill="#131722"/);
  assert.match(svgString, /PingFang TC/);
  assert.match(svgString, /102\.00/);
  assert.match(svgString, new RegExp(bars[22].date.slice(5)));
});

test('renderStrategyCardToBlob 與 exportStrategyScreenshot 合成 2x PNG 圖卡並支援 Safari ClipboardItem 與自動下載退回', async () => {
  const bars = buildBars([...Array(20).fill(38000), 38760, 38380, 38760, 39140], {});
  bars.forEach((b) => { b.source = 'twse'; });
  computeTechnicalIndicators(bars, 20, 2);

  /** @type {string[]} */
  const drawnTexts = [];
  let createdCanvas = null;
  let downloadedAnchor = null;

  const mockDoc = {
    createElement(tag) {
      if (tag === 'canvas') {
        const c = {
          width: 0,
          height: 0,
          getContext() {
            return {
              fillStyle: '',
              strokeStyle: '',
              lineWidth: 1,
              font: '',
              textAlign: 'left',
              textBaseline: 'alphabetic',
              scale() {},
              fillRect() {},
              strokeRect() {},
              beginPath() {},
              roundRect() {},
              fill() {},
              stroke() {},
              drawImage() {},
              fillText(text) {
                drawnTexts.push(String(text));
              }
            };
          },
          toBlob(cb) {
            cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
          }
        };
        createdCanvas = c;
        return c;
      }
      if (tag === 'a') {
        const a = { href: '', download: '', click() { downloadedAnchor = a; } };
        return a;
      }
      return {};
    },
    body: { appendChild() {}, removeChild() {} }
  };

  const payload = {
    stock: { code: 'TAIEX', name: '台灣加權指數', sector: '台股大盤基準指數' },
    isIndex: true,
    latestPrice: 39140,
    previousClose: 38760,
    latestDate: '2026-08-26',
    maPeriod: 20,
    bbStd: 2.0,
    premarket: { price: 39280, previousClose: 39140, direction: '漲', time: '07:10:00' },
    bars,
    currentBarIndex: 23,
    now: new Date('2026-11-30T01:05:09Z'), // 台灣時間 2026-11-30 09:05:09
    svgString: '<svg viewBox="0 0 960 480"></svg>',
    document: mockDoc,
    Image: null
  };

  // 1. 驗證 2x 畫布尺寸、大盤無 $ 號、台灣時間戳與八大買賣點全列
  const blob = await renderStrategyCardToBlob(payload);
  assert.equal(blob.type, 'image/png');
  assert.ok(createdCanvas.width >= 1960, '應以 2x 高解析像素寬度建立畫布');
  const allText = drawnTexts.join('\n');
  assert.match(allText, /台灣加權指數（TAIEX）/);
  assert.match(allText, /39,140\.00 點/);
  assert.match(allText, /\+380\.00 點 \(\+0\.98%\)/);
  assert.match(allText, /台灣時間 2026-11-30 09:05:09 \(Asia\/Taipei\)/);
  assert.match(allText, /盤前預估/);
  assert.doesNotMatch(allText, /\$/);
  for (const ruleId of GRANVILLE_RULE_ORDER) {
    assert.match(allText, new RegExp(ruleId), `圖卡底部一覽表須包含 ${ruleId}`);
  }

  // 2. 驗證 Safari 同步 ClipboardItem（接收 Promise<Blob>）複製成功路徑
  let clipboardReceivedPromiseValue = false;
  class MockSafariClipboardItem {
    constructor(items) {
      clipboardReceivedPromiseValue = items['image/png'] instanceof Promise;
      this.items = items;
    }
  }
  const copyRes = await exportStrategyScreenshot(payload, {
    mode: 'copy',
    document: mockDoc,
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
    ClipboardItem: MockSafariClipboardItem,
    clipboard: { async write(items) { await items[0].items['image/png']; } }
  });
  assert.equal(clipboardReceivedPromiseValue, true, 'Safari 相容性要求將 Promise<Blob> 同步傳入 ClipboardItem');
  assert.equal(copyRes.copied, true);
  assert.equal(copyRes.fallback, false);

  // 3. 驗證剪貼簿拒絕權限時自動退回 PNG 下載，且檔名過濾特殊字元
  const fallbackRes = await exportStrategyScreenshot(
    { ...payload, stock: { code: '2330', name: '台積電/ADR' }, isIndex: false },
    {
      mode: 'copy',
      document: mockDoc,
      URL: { createObjectURL: () => 'blob:fallback', revokeObjectURL() {} },
      ClipboardItem: MockSafariClipboardItem,
      clipboard: { async write() { throw new Error('NotAllowedError'); } }
    }
  );
  assert.equal(fallbackRes.copied, false);
  assert.equal(fallbackRes.downloaded, true);
  assert.equal(fallbackRes.fallback, true);
  assert.ok(downloadedAnchor?.download.endsWith('.png'));
  assert.doesNotMatch(downloadedAnchor?.download ?? '', /[\\/]/);
  assert.equal(sanitizeScreenshotFilename('2409/友達\\光電'), '2409_友達_光電');
});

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

test('相容前端 workstation buildScreenshotPayload 欄位結構（closePrice、closeDate、data-price/data-date 標記）', async () => {
  const mockSvg = {
    getAttribute(name) {
      return name === 'viewBox' ? '0 0 920 513' : null;
    },
    innerHTML: `
      <g data-bar-index="22" data-rule="B2" data-price="1020" data-date="2026/11/17" class="cursor-pointer">
        <rect x="400" y="180" width="60" height="18" rx="4" fill="#0f172a" stroke="#f87171" />
        <text x="430" y="193" fill="#f8fafc" font-size="10.5">B2 1020.00</text>
      </g>
    `
  };

  // 當 SVG 標記已含價格但未含日期、且未傳入 bars 時，應自動以 data-date 補上短日期而不重複價格
  const prepared = prepareStandaloneChartSVG(mockSvg);
  assert.match(prepared.svgString, /11\/17/);

  /** @type {string[]} */
  const texts = [];
  const mockDoc = {
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            scale() {}, fillRect() {}, strokeRect() {}, beginPath() {}, roundRect() {}, fill() {}, stroke() {}, drawImage() {},
            fillText(t) { texts.push(String(t)); }
          };
        },
        toBlob(cb) { cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })); }
      };
    }
  };

  const blob = await renderStrategyCardToBlob({
    svgElement: mockSvg,
    stock: { code: '2330', name: '台積電', sector: '晶圓代工龍頭', isIndex: false, unit: '元' },
    code: '2330',
    name: '台積電',
    isIndex: false,
    closePrice: 1020,
    change: 15,
    changePct: 1.49,
    deltaFormatted: '+15.00 (+1.49%)',
    closeDate: '2026-11-17',
    maPeriod: 20,
    bbStd: 2.0,
    maValue: 1005.5,
    premarket: { price: 1025, direction: '漲', time: '07:12:00', deltaFormatted: '+5.00 (+0.49%)' },
    taipeiTimestamp: '2026-11-17 08:30:00',
    document: mockDoc,
    Image: null
  });
  assert.equal(blob.type, 'image/png');
  const joined = texts.join('\n');
  assert.match(joined, /2330 台積電/);
  assert.match(joined, /\$1020\.00/);
  assert.match(joined, /\+15\.00 \(\+1\.49%\)/);
  assert.match(joined, /2026-11-17 08:30:00/);
  assert.match(joined, /盤前預估：\$1025\.00 漲 \+5\.00 \(\+0\.49%\) \(07:12:00\)/);

  // 未知四碼（未傳 name 或 name === code）：不可退化為「台股 9999」或重複為「9999 9999」／「9999_9999_...」
  texts.length = 0;
  let unknownDownloadName = '';
  const mockUnknownDoc = {
    createElement(tag) {
      if (tag === 'a') {
        return {
          href: '',
          download: '',
          click() { unknownDownloadName = this.download; }
        };
      }
      return mockDoc.createElement(tag);
    },
    body: { appendChild() {}, removeChild() {} }
  };

  const unknownRes = await exportStrategyScreenshot(
    {
      stock: { code: '9999', name: '9999' },
      code: '9999',
      isIndex: false,
      closePrice: 58.5,
      closeDate: '2026-11-17',
      capturedAt: '2026-11-17 08:35:00',
      svgString: '<svg viewBox="0 0 920 513"></svg>',
      document: mockUnknownDoc,
      Image: null
    },
    {
      mode: 'download',
      document: mockUnknownDoc,
      URL: { createObjectURL: () => 'blob:unknown', revokeObjectURL() {} }
    }
  );
  const unknownText = texts.join('\n');
  assert.doesNotMatch(unknownText, /台股\s*9999/);
  assert.doesNotMatch(unknownText, /9999\s+9999/);
  assert.ok(texts.includes('9999'), '圖卡標題應單獨顯示代號 9999');
  assert.equal(unknownRes.filename, '9999_葛蘭碧策略圖卡_2026-11-17.png');
  assert.equal(unknownDownloadName, '9999_葛蘭碧策略圖卡_2026-11-17.png');

  // 手機窄寬度 SVG（340x353）：高度上限受控不爆表，且缺代號不誤判為 TAIEX
  let mobileCanvas = null;
  /** @type {Array<{text: string, maxWidth: number|undefined}>} */
  const mobileTextCalls = [];
  const mockMobileDoc = {
    createElement() {
      mobileCanvas = {
        width: 0,
        height: 0,
        getContext() {
          return {
            scale() {}, fillRect() {}, strokeRect() {}, beginPath() {}, roundRect() {}, fill() {}, stroke() {}, drawImage() {},
            fillText(t, _x, _y, maxWidth) { mobileTextCalls.push({ text: String(t), maxWidth }); }
          };
        },
        toBlob(cb) { cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })); }
      };
      return mobileCanvas;
    }
  };
  await renderStrategyCardToBlob({
    svgString: '<svg viewBox="0 0 340 353"></svg>',
    closePrice: 42.5,
    closeDate: '2026-12-07',
    capturedAt: '2026-12-07 20:00:00',
    document: mockMobileDoc,
    Image: null
  });
  assert.ok(mobileCanvas.height <= (108 + 600 + 228 + 30 + 24) * 2, '手機窄版 SVG 不應將畫布高度過度拉長');
  assert.equal(mobileTextCalls.some((c) => c.text.includes('TAIEX')), false, '未指定代號且非大盤時不可誤標為 TAIEX');
  assert.ok(mobileTextCalls.some((c) => c.text.startsWith('日期：') && typeof c.maxWidth === 'number'), '八大買賣點日期欄位應具 maxWidth 防文字重疊');
});
