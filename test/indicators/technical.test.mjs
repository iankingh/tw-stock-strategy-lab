import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRANVILLE_RULE_ORDER,
  computePriceDelta,
  formatPriceDelta,
  scoreGranvilleRule,
  computeTechnicalIndicators,
  applyBaselineRule,
  summarizeGranvillePoints
} from '../../shared/indicators.js';
import { buildBars } from '../fixtures/bars.mjs';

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
