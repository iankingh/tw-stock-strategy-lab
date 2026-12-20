/** @import { ChartCandle, GranvilleRuleId } from '../indicators.js' */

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
export function detectHistoricalGranvilleRule(ctx) {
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
