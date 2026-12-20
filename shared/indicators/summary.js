import { getDateWithWeekday } from '../trading-calendar.js';
import { round2, computePriceDelta } from './price-delta.js';
import { GRANVILLE_RULE_ORDER, GRANVILLE_RULE_META } from './granville.js';
/** @import { ChartCandle, GranvilleRuleId, GranvilleSummaryPoint } from '../indicators.js' */

/**
 * 依基準日均線與布林通道推算未觸發法則之理論參考價。
 * @param {GranvilleRuleId} ruleId
 * @param {number} ma
 * @param {number|null} bbUpper
 * @param {number|null} bbLower
 * @returns {number}
 */
function computeReferenceRulePrice(ruleId, ma, bbUpper, bbLower) {
  switch (ruleId) {
    case 'B1':
      return round2(ma * 1.005);
    case 'B2':
      return round2(ma * 1.002);
    case 'B3':
      return round2(ma * 0.992);
    case 'B4':
      return round2(Math.max(0.01, Math.min(ma * 0.955, bbLower ?? ma * 0.955)));
    case 'S1':
      return round2(ma * 0.995);
    case 'S2':
      return round2(ma * 0.998);
    case 'S3':
      return round2(ma * 1.008);
    case 'S4':
      return round2(Math.max(ma * 1.045, bbUpper ?? ma * 1.045));
  }
}

/**
 * 彙整葛蘭碧八大買賣點（B1..B4, S1..S4 八點全列），依序採「最近歷史觸發 → 最近預測情境 → 基準日理論參考價」。
 * @param {ChartCandle[]} bars
 * @param {number} currentBarIndex
 * @param {number} [maPeriod=20]
 * @param {number} [bbStdMult=2.0]
 * @returns {GranvilleSummaryPoint[]}
 */
export function summarizeGranvillePoints(bars, currentBarIndex, maPeriod = 20, bbStdMult = 2.0) {
  if (!Array.isArray(bars) || bars.length === 0) {
    return GRANVILLE_RULE_ORDER.map((ruleId) => {
      const meta = GRANVILLE_RULE_META[ruleId];
      return {
        rule: ruleId,
        id: ruleId,
        type: meta.type,
        shortLabel: meta.shortLabel,
        name: meta.name,
        conditionHint: meta.conditionHint,
        status: 'reference',
        statusLabel: '基準參考價',
        price: null,
        date: '',
        dateWithDay: '',
        barIndex: null,
        change: null,
        changePct: null
      };
    });
  }

  let resolvedBaseArrayIdx = -1;
  if (Number.isInteger(currentBarIndex) && currentBarIndex >= 0 && currentBarIndex < bars.length) {
    resolvedBaseArrayIdx = currentBarIndex;
  } else {
    resolvedBaseArrayIdx = bars.findIndex((b) => b.isCurrent);
    if (resolvedBaseArrayIdx === -1) {
      for (let k = bars.length - 1; k >= 0; k--) {
        if (!bars[k].isForecast) {
          resolvedBaseArrayIdx = k;
          break;
        }
      }
    }
    if (resolvedBaseArrayIdx === -1) resolvedBaseArrayIdx = bars.length - 1;
  }

  const baseBar = bars[resolvedBaseArrayIdx];
  const baseBarIndex = typeof baseBar.index === 'number' ? baseBar.index : resolvedBaseArrayIdx;

  // 若基準日 K 棒不足 maPeriod 導致 selectedMA 為 null，使用既有歷史視窗均值與標準差保底計算參考價
  const windowStart = Math.max(0, resolvedBaseArrayIdx + 1 - Math.max(1, maPeriod));
  const fallbackWindow = bars.slice(windowStart, resolvedBaseArrayIdx + 1);
  const fallbackMA = fallbackWindow.reduce((sum, b) => sum + b.close, 0) / fallbackWindow.length;
  const effectiveMA =
    typeof baseBar.selectedMA === 'number' && Number.isFinite(baseBar.selectedMA)
      ? baseBar.selectedMA
      : typeof baseBar.ma20 === 'number' && Number.isFinite(baseBar.ma20)
        ? baseBar.ma20
        : fallbackMA;

  const fallbackVariance = fallbackWindow.reduce((sum, b) => sum + (b.close - effectiveMA) ** 2, 0) / fallbackWindow.length;
  const fallbackSpread = bbStdMult * Math.sqrt(fallbackVariance);
  const effectiveBBUpper =
    typeof baseBar.bbUpper === 'number' && Number.isFinite(baseBar.bbUpper)
      ? baseBar.bbUpper
      : round2(effectiveMA + fallbackSpread);
  const effectiveBBLower =
    typeof baseBar.bbLower === 'number' && Number.isFinite(baseBar.bbLower)
      ? baseBar.bbLower
      : round2(effectiveMA - fallbackSpread);

  const baseDateWithDay = baseBar.dateWithDay || getDateWithWeekday(baseBar.date);

  return GRANVILLE_RULE_ORDER.map((ruleId) => {
    const meta = GRANVILLE_RULE_META[ruleId];

    // 1. 優先尋找歷史視窗（!bar.isForecast && barIndex <= baseBarIndex）中離基準日最近一次觸發
    /** @type {{bar: ChartCandle, idx: number}|null} */
    let latestHistorical = null;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const idx = typeof b.index === 'number' ? b.index : i;
      if (!b.isForecast && idx <= baseBarIndex && b.rule === ruleId) {
        if (!latestHistorical || idx >= latestHistorical.idx) {
          latestHistorical = { bar: b, idx };
        }
      }
    }

    if (latestHistorical) {
      const b = latestHistorical.bar;
      return {
        rule: ruleId,
        id: ruleId,
        type: meta.type,
        shortLabel: meta.shortLabel,
        name: meta.name,
        conditionHint: meta.conditionHint,
        status: 'historical',
        statusLabel: '歷史觸發',
        price: round2(b.close),
        date: b.date,
        dateWithDay: b.dateWithDay || getDateWithWeekday(b.date),
        barIndex: latestHistorical.idx,
        change: typeof b.change === 'number' && Number.isFinite(b.change) ? b.change : null,
        changePct: typeof b.changePct === 'number' && Number.isFinite(b.changePct) ? b.changePct : null
      };
    }

    // 2. 次之尋找預測視窗（bar.isForecast）中離基準日最近一個情境推算點
    /** @type {{bar: ChartCandle, idx: number}|null} */
    let nearestScenario = null;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const idx = typeof b.index === 'number' ? b.index : i;
      if (b.isForecast && b.rule === ruleId) {
        if (!nearestScenario || idx < nearestScenario.idx) {
          nearestScenario = { bar: b, idx };
        }
      }
    }

    if (nearestScenario) {
      const b = nearestScenario.bar;
      // 預測情境點之漲跌與基準日收盤相比，與右側未來情境卡片口徑一致
      const vsBase = computePriceDelta(b.close, baseBar.close);
      return {
        rule: ruleId,
        id: ruleId,
        type: meta.type,
        shortLabel: meta.shortLabel,
        name: meta.name,
        conditionHint: meta.conditionHint,
        status: 'scenario',
        statusLabel: '情境推算',
        price: round2(b.close),
        date: b.date,
        dateWithDay: b.dateWithDay || getDateWithWeekday(b.date),
        barIndex: nearestScenario.idx,
        change: vsBase.change ?? (typeof b.change === 'number' && Number.isFinite(b.change) ? b.change : null),
        changePct: vsBase.changePct ?? (typeof b.changePct === 'number' && Number.isFinite(b.changePct) ? b.changePct : null)
      };
    }

    // 3. 依基準日均線與布林通道推算理論參考觸發價
    const refPrice = computeReferenceRulePrice(ruleId, effectiveMA, effectiveBBUpper, effectiveBBLower);
    return {
      rule: ruleId,
      id: ruleId,
      type: meta.type,
      shortLabel: meta.shortLabel,
      name: meta.name,
      conditionHint: meta.conditionHint,
      status: 'reference',
      statusLabel: '基準參考價',
      price: refPrice,
      date: baseBar.date,
      dateWithDay: baseDateWithDay,
      barIndex: null,
      change: null,
      changePct: null
    };
  });
}
