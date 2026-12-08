import { getDateWithWeekday } from './trading-calendar.js';

/** @typedef {import('./types.js').DailyCandle} DailyCandle */
/** @typedef {'B1'|'B2'|'B3'|'B4'|'S1'|'S2'|'S3'|'S4'} GranvilleRuleId */
/** @typedef {'historical'|'scenario'|'reference'} GranvillePointStatus */

/**
 * @typedef {DailyCandle & {
 *   index?:number, source?:string, rule?:string|null, paPattern?:string|null, divergence?:string|null,
 *   dateWithDay?:string, change?:number, changePct?:number,
 *   ma20?:number|null, ma60?:number|null, selectedMA?:number|null, selectedBiasPct?:number|null,
 *   bbUpper?:number|null, bbLower?:number|null, bbBandwidth?:number|null, isSqueeze?:boolean|null,
 *   dif?:number, dea?:number, macdHist?:number, bias20?:number|null, autoPA?:{name:string,bias:string}|null,
 *   isCurrent?:boolean, isForecast?:boolean, isPresetScenario?:boolean, isManuallyAdjusted?:boolean
 * }} ChartCandle
 */

/**
 * @typedef {object} GranvilleSummaryPoint
 * @property {GranvilleRuleId} rule
 * @property {GranvilleRuleId} id
 * @property {'BUY'|'SELL'} type
 * @property {string} shortLabel
 * @property {string} name
 * @property {string} conditionHint
 * @property {GranvillePointStatus} status
 * @property {'歷史觸發'|'情境推算'|'基準參考價'} statusLabel
 * @property {number|null} price
 * @property {string} date
 * @property {string} dateWithDay
 * @property {number|null} barIndex
 * @property {number|null} change
 * @property {number|null} changePct
 */

/** @type {GranvilleRuleId[]} */
export const GRANVILLE_RULE_ORDER = ['B1', 'B2', 'B3', 'B4', 'S1', 'S2', 'S3', 'S4'];

/**
 * @type {Record<GranvilleRuleId, {
 *   id: GranvilleRuleId,
 *   type: 'BUY'|'SELL',
 *   shortLabel: string,
 *   name: string,
 *   conditionHint: string
 * }>}
 */
export const GRANVILLE_RULE_META = {
  B1: {
    id: 'B1',
    type: 'BUY',
    shortLabel: 'B1 突破買點',
    name: '買點 1 (B1)：突破走平/翻揚均線',
    conditionHint: '站上走平／翻揚均線'
  },
  B2: {
    id: 'B2',
    type: 'BUY',
    shortLabel: 'B2 回測買點',
    name: '買點 2 (B2)：回測上揚均線不破',
    conditionHint: '回測上揚均線支撐'
  },
  B3: {
    id: 'B3',
    type: 'BUY',
    shortLabel: 'B3 假跌破買點',
    name: '買點 3 (B3)：假跌破上揚均線 (洗盤)',
    conditionHint: '跌破上揚均線後站回'
  },
  B4: {
    id: 'B4',
    type: 'BUY',
    shortLabel: 'B4 負乖離搶反彈',
    name: '買點 4 (B4)：負乖離過大 (搶反彈)',
    conditionHint: '負乖離超跌止穩'
  },
  S1: {
    id: 'S1',
    type: 'SELL',
    shortLabel: 'S1 跌破賣點',
    name: '賣點 1 (S1)：跌破走平/下彎均線',
    conditionHint: '跌破走平／下彎均線'
  },
  S2: {
    id: 'S2',
    type: 'SELL',
    shortLabel: 'S2 反彈受阻賣點',
    name: '賣點 2 (S2)：反彈受阻下彎均線',
    conditionHint: '反彈受阻下彎均線'
  },
  S3: {
    id: 'S3',
    type: 'SELL',
    shortLabel: 'S3 假突破賣點',
    name: '賣點 3 (S3)：假突破下彎均線 (誘多)',
    conditionHint: '假突破下彎均線跌回'
  },
  S4: {
    id: 'S4',
    type: 'SELL',
    shortLabel: 'S4 正乖離過大',
    name: '賣點 4 (S4)：正乖離過大 (短線過熱)',
    conditionHint: '正乖離過熱拉回'
  }
};

/** @param {number} value @returns {number} */
function round2(value) {
  const rounded = Number(value.toFixed(2));
  return rounded === 0 ? 0 : rounded;
}

/**
 * 計算漲跌差額與漲跌幅百分比，嚴格防範 null / 非正數昨收陷阱。
 * @param {number|null|undefined} price
 * @param {number|null|undefined} previousClose
 * @returns {{change: number|null, changePct: number|null}}
 */
export function computePriceDelta(price, previousClose) {
  if (
    typeof price !== 'number' ||
    typeof previousClose !== 'number' ||
    !Number.isFinite(price) ||
    !Number.isFinite(previousClose) ||
    previousClose <= 0
  ) {
    return { change: null, changePct: null };
  }
  const rawChange = price - previousClose;
  const rawPct = (rawChange / previousClose) * 100;
  return {
    change: round2(rawChange),
    changePct: round2(rawPct)
  };
}

/**
 * 格式化漲跌差額與百分比字串（大盤顯示「點」且絕不含 $ 號）。
 * @param {number|null|undefined} change
 * @param {number|null|undefined} changePct
 * @param {{isIndex?: boolean}} [options]
 * @returns {string}
 */
export function formatPriceDelta(change, changePct, options = {}) {
  if (
    typeof change !== 'number' ||
    typeof changePct !== 'number' ||
    !Number.isFinite(change) ||
    !Number.isFinite(changePct)
  ) {
    return '—';
  }
  const c = round2(change);
  const p = round2(changePct);
  const changePrefix = c > 0 ? '+' : c < 0 ? '-' : '';
  const pctPrefix = p > 0 ? '+' : p < 0 ? '-' : '';
  const changeText = `${changePrefix}${Math.abs(c).toFixed(2)}${options.isIndex === true ? ' 點' : ''}`;
  const pctText = `${pctPrefix}${Math.abs(p).toFixed(2)}%`;
  return `${changeText} (${pctText})`;
}

/**
 * 葛蘭碧八大買賣點對應之策略加減分。
 * @param {string|null|undefined} ruleId
 * @returns {number}
 */
export function scoreGranvilleRule(ruleId) {
  if (ruleId === 'B1' || ruleId === 'B2' || ruleId === 'B3') return 15;
  if (ruleId === 'B4') return 10;
  if (ruleId === 'S1' || ruleId === 'S2' || ruleId === 'S3') return -15;
  if (ruleId === 'S4') return -12;
  return 0;
}

/** @param {DailyCandle} curr @param {DailyCandle|null} prev */
function detectCandlestickPattern(curr, prev) {
  if (!curr) return null;
  const body = Math.abs(curr.close - curr.open);
  const totalRange = Math.max(0.01, curr.high - curr.low);
  const lowerShadow = Math.min(curr.open, curr.close) - curr.low;
  const upperShadow = curr.high - Math.max(curr.open, curr.close);
  const isBull = curr.close >= curr.open;

  if (lowerShadow >= body * 1.75 && lowerShadow >= totalRange * 0.48) {
    return { name: '長下影線錘頭線 (Hammer)', bias: 'BULL' };
  }
  if (upperShadow >= body * 1.75 && upperShadow >= totalRange * 0.48) {
    return { name: '長上影線流星線 (Shooting Star)', bias: 'BEAR' };
  }
  if (prev && curr.close > curr.open && prev.close < prev.open && curr.close >= prev.open && curr.open <= prev.close) {
    return { name: '看漲吞噬紅K (Bullish Engulfing)', bias: 'BULL' };
  }
  if (prev && curr.close < curr.open && prev.close > prev.open && curr.open >= prev.close && curr.close <= prev.open) {
    return { name: '看跌吞噬黑K (Bearish Engulfing)', bias: 'BEAR' };
  }
  if (body <= totalRange * 0.14) {
    return { name: '十字變盤線 (Doji)', bias: 'NEUTRAL' };
  }
  if (isBull && body >= totalRange * 0.72) {
    return { name: '實體長紅K棒 (Marubozu)', bias: 'BULL' };
  }
  return null;
}

/**
 * 偵測單根歷史 K 線之葛蘭碧買賣點（優先保護既有 B2 條件，並對其餘規則套用趨勢前置與局部極值／冷卻間距）。
 * @param {object} ctx
 * @param {ChartCandle[]} ctx.bars
 * @param {number} ctx.i
 * @param {number} ctx.ma20
 * @param {number} ctx.previousMA
 * @param {Array<number|null>} ctx.maHistory
 * @param {Array<number|null>} ctx.biasHistory
 * @param {number} ctx.bias20
 * @param {{name:string,bias:string}|null} ctx.autoPA
 * @param {Record<string, number>} ctx.lastSignalIndex
 * @returns {GranvilleRuleId|null}
 */
function detectHistoricalGranvilleRule(ctx) {
  const { bars, i, ma20, previousMA, maHistory, biasHistory, bias20, autoPA, lastSignalIndex } = ctx;
  const curr = bars[i];
  const prevBar = bars[i - 1];
  const bar2Ago = bars[i - 2];

  // 1. 最高優先：完整保留既有 B2（回測上揚均線不破後反彈）條件，不受冷卻限制干擾
  const pullback = prevBar.close < bar2Ago.close && prevBar.close >= previousMA && prevBar.close <= previousMA * 1.022;
  if (ma20 > previousMA && pullback && curr.close > prevBar.close && curr.close >= ma20) {
    return 'B2';
  }

  const ma2Ago = maHistory[i - 2];
  const ma3Ago = i >= 3 ? maHistory[i - 3] : null;
  const prevBias = biasHistory[i - 1];
  const canTrigger = /** @param {GranvilleRuleId} rule @param {number} cooldown */ (rule, cooldown) => {
    const lastIdx = lastSignalIndex[rule];
    return lastIdx === undefined || i - lastIdx >= cooldown;
  };

  // 檢查最近數日是否曾在均線上方／下方（供 B3 假跌破、S3 假突破判斷）
  let hadAboveMARecently = false;
  let hadBelowMARecently = false;
  for (let k = Math.max(0, i - 5); k <= i - 2; k++) {
    const kMA = maHistory[k];
    if (kMA !== null) {
      if (bars[k].close > kMA) hadAboveMARecently = true;
      if (bars[k].close < kMA) hadBelowMARecently = true;
    }
  }

  // 2. B3：均線維持上揚趨勢，前 1~3 日短暫跌破均線洗盤，當日強勢站回均線之上
  if (
    canTrigger('B3', 4) &&
    ma20 >= previousMA &&
    ma3Ago !== null &&
    ma20 > ma3Ago * 1.0005 &&
    hadAboveMARecently &&
    prevBar.close < previousMA &&
    curr.close > ma20 &&
    curr.close > prevBar.close
  ) {
    return 'B3';
  }

  // 3. B1：前期位於均線下方且均線曾走平／下降，當日均線減緩跌勢走平或翻揚且收盤突破站上均線
  const maFlatteningOrTurningUp =
    ma20 >= previousMA ||
    (ma2Ago !== null && ma20 >= previousMA * 0.996 && ma20 - previousMA >= previousMA - ma2Ago);
  if (
    canTrigger('B1', 5) &&
    ma2Ago !== null &&
    prevBar.close < previousMA &&
    bar2Ago.close <= ma2Ago &&
    (ma3Ago === null || previousMA <= ma3Ago * 1.002) &&
    maFlatteningOrTurningUp &&
    curr.close > ma20 &&
    curr.close > prevBar.close
  ) {
    return 'B1';
  }

  // 4. S2：均線下彎，前日自下方反彈靠近下彎均線受阻，當日再度轉弱收低
  const bounceRejected =
    ma2Ago !== null &&
    bar2Ago.close < ma2Ago &&
    prevBar.close > bar2Ago.close &&
    prevBar.close <= previousMA &&
    (prevBar.close >= previousMA * 0.978 || prevBar.high >= previousMA * 0.985);
  if (
    canTrigger('S2', 4) &&
    ma20 < previousMA &&
    bounceRejected &&
    curr.close < prevBar.close &&
    curr.close <= ma20
  ) {
    return 'S2';
  }

  // 5. S3：均線維持下彎空頭趨勢，前日短暫假突破站上均線，當日跌回均線之下
  if (
    canTrigger('S3', 4) &&
    ma20 <= previousMA &&
    ma3Ago !== null &&
    ma20 < ma3Ago * 0.9995 &&
    hadBelowMARecently &&
    prevBar.close > previousMA &&
    curr.close < ma20 &&
    curr.close < prevBar.close
  ) {
    return 'S3';
  }

  // 6. S1：前期位於均線上方且均線曾上升／走平，當日均線漲勢趨緩走平或下彎且收盤跌破均線
  const maFlatteningOrTurningDown =
    ma20 <= previousMA ||
    (ma2Ago !== null && ma20 <= previousMA * 1.004 && ma20 - previousMA <= previousMA - ma2Ago);
  if (
    canTrigger('S1', 5) &&
    ma2Ago !== null &&
    prevBar.close > previousMA &&
    bar2Ago.close >= ma2Ago &&
    (ma3Ago === null || previousMA >= ma3Ago * 0.998) &&
    maFlatteningOrTurningDown &&
    curr.close < ma20 &&
    curr.close < prevBar.close
  ) {
    return 'S1';
  }

  // 7. B4：均線下彎或走平且負乖離過大（<=-4.5%），須出現局部低點反彈或止跌紅K／錘頭線並具冷卻間距
  const b4LocalTurn =
    (prevBias !== null && prevBias <= -4.5 && prevBar.close <= bar2Ago.close && curr.close > prevBar.close) ||
    (bias20 <= -4.5 && (curr.close > curr.open || (autoPA !== null && autoPA.bias === 'BULL' && curr.low < curr.close)));
  if (canTrigger('B4', 6) && ma20 <= previousMA && b4LocalTurn) {
    return 'B4';
  }

  // 8. S4：均線上揚或走平且正乖離過大（>=+4.5%），須出現局部高點拉回或收黑／上影變盤線並具冷卻間距（避免單調遞增每根皆標）
  const s4LocalTurn =
    (prevBias !== null && prevBias >= 4.5 && prevBar.close >= bar2Ago.close && curr.close < prevBar.close) ||
    (bias20 >= 4.5 && (
      curr.close < curr.open ||
      (autoPA !== null && (autoPA.bias === 'BEAR' || autoPA.name.includes('十字')) && curr.high > curr.close)
    ));
  if (canTrigger('S4', 6) && ma20 >= previousMA && s4LocalTurn) {
    return 'S4';
  }

  return null;
}

/** @param {ChartCandle[]} bars @param {number} maPeriod @param {number} bbStdMult @returns {void} */
export function computeTechnicalIndicators(bars, maPeriod, bbStdMult) {
  if (!bars.length) return;
  let ema12 = bars[0].close;
  let ema26 = bars[0].close;
  let dea = 0;
  /** @type {number|null} */
  let previousMA = null;
  /** @type {Array<number|null>} */
  const maHistory = new Array(bars.length).fill(null);
  /** @type {Array<number|null>} */
  const biasHistory = new Array(bars.length).fill(null);
  /** @type {Record<string, number>} */
  const lastSignalIndex = {};

  for (let i = 0; i < bars.length; i++) {
    const prevBar = i > 0 ? bars[i - 1] : null;
    const rawChange = prevBar ? bars[i].close - prevBar.close : 0;
    const changePct = prevBar && prevBar.close !== 0 ? (rawChange / prevBar.close) * 100 : 0;

    const selectedWindow = i + 1 >= maPeriod ? bars.slice(i + 1 - maPeriod, i + 1) : [];
    const ma20 = selectedWindow.length ? selectedWindow.reduce((sum, bar) => sum + bar.close, 0) / maPeriod : null;
    const ma60 = i + 1 >= 60 ? bars.slice(i - 59, i + 1).reduce((sum, bar) => sum + bar.close, 0) / 60 : null;

    const variance = ma20 === null ? null : selectedWindow.reduce((sum, bar) => sum + (bar.close - ma20) ** 2, 0) / maPeriod;
    const spread = variance === null ? null : bbStdMult * Math.sqrt(variance);
    const bbBandwidth = spread === null || ma20 === null ? null : (2 * spread / ma20) * 100;

    ema12 = bars[i].close * (2 / 13) + ema12 * (11 / 13);
    ema26 = bars[i].close * (2 / 27) + ema26 * (25 / 27);
    const dif = ema12 - ema26;
    dea = dif * (2 / 10) + dea * (8 / 10);
    const macdHist = (dif - dea) * 2;
    const bias20 = ma20 === null ? null : ((bars[i].close - ma20) / ma20) * 100;
    const autoPA = detectCandlestickPattern(bars[i], prevBar);

    maHistory[i] = ma20;
    biasHistory[i] = bias20;

    bars[i].dateWithDay = getDateWithWeekday(bars[i].date);
    bars[i].change = round2(rawChange);
    bars[i].changePct = round2(changePct);
    bars[i].ma20 = ma20 === null ? null : round2(ma20);
    bars[i].ma60 = ma60 === null ? null : round2(ma60);
    bars[i].bbUpper = spread === null || ma20 === null ? null : round2(ma20 + spread);
    bars[i].bbLower = spread === null || ma20 === null ? null : round2(ma20 - spread);
    bars[i].bbBandwidth = bbBandwidth === null ? null : round2(bbBandwidth);
    bars[i].isSqueeze = bbBandwidth === null ? null : bbBandwidth < 5.2;
    bars[i].dif = Number(dif.toFixed(3));
    bars[i].dea = Number(dea.toFixed(3));
    bars[i].macdHist = Number(macdHist.toFixed(3));
    bars[i].bias20 = bias20 === null ? null : round2(bias20);
    bars[i].selectedMA = bars[i].ma20;
    bars[i].selectedBiasPct = bars[i].bias20;

    const historical =
      !bars[i].isForecast &&
      (bars[i].source === 'finmind' || bars[i].source === 'manual' || bars[i].source === 'twse' || bars[i].source === undefined);

    const existingRule = bars[i].rule;
    if (historical && !existingRule && ma20 !== null && previousMA !== null && prevBar && i >= 2 && bias20 !== null) {
      const detected = detectHistoricalGranvilleRule({
        bars,
        i,
        ma20,
        previousMA,
        maHistory,
        biasHistory,
        bias20,
        autoPA,
        lastSignalIndex
      });
      if (detected) {
        bars[i].rule = detected;
        lastSignalIndex[detected] = i;
      }
    } else if (existingRule) {
      lastSignalIndex[existingRule] = i;
    }

    previousMA = ma20;
    bars[i].autoPA = autoPA;
    if (!bars[i].paPattern && autoPA) {
      bars[i].paPattern = autoPA.name;
    }
  }
}

/** @param {ChartCandle} currentBar @returns {void} */
export function applyBaselineRule(currentBar) {
  if (!currentBar.rule && currentBar.bias20 != null) {
    if (currentBar.bias20 >= 4.5) currentBar.rule = 'S4';
    else if (currentBar.bias20 <= -4.5) currentBar.rule = 'B4';
  }
}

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
