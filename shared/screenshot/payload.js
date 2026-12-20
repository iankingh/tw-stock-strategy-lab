import { taipeiClock } from '../trading-calendar.js';
import {
  GRANVILLE_RULE_ORDER,
  GRANVILLE_RULE_META,
  computePriceDelta,
  formatPriceDelta,
  summarizeGranvillePoints
} from '../indicators.js';
import { formatPriceLevel } from './format.js';
/** @import { ChartCandle, GranvilleSummaryPoint } from '../screenshot-card.js' */

/**
 * 正規化策略圖卡所需的全部欄位，補齊八大買賣點與台灣時間戳。
 * @param {Record<string, any>} payload
 */
export function normalizeStrategyCardPayload(payload) {
  const safePayload = payload && typeof payload === 'object' ? payload : {};
  const stockObj = safePayload.stock && typeof safePayload.stock === 'object' ? safePayload.stock : {};
  const rawCodeInput = String(stockObj.code || safePayload.code || safePayload.stockCode || '').trim();
  // 缺少代號時，只有明確標示大盤才採 TAIEX，避免未知標的被誤標為加權指數。
  const code = rawCodeInput || (safePayload.isIndex === true ? 'TAIEX' : '未知標的');
  const isIndex = typeof safePayload.isIndex === 'boolean' ? safePayload.isIndex : code === 'TAIEX';
  const name = String(
    stockObj.name || safePayload.name || safePayload.stockName || (isIndex ? '台灣加權指數' : code)
  ).trim();
  const sector = String(stockObj.sector || safePayload.sector || '').trim();

  /** @type {ChartCandle[]} */
  const bars = Array.isArray(safePayload.bars)
    ? safePayload.bars
    : Array.isArray(safePayload.chartData)
      ? safePayload.chartData
      : [];

  let currentBarIndex = typeof safePayload.currentBarIndex === 'number' ? safePayload.currentBarIndex : -1;
  if ((currentBarIndex < 0 || currentBarIndex >= bars.length) && bars.length > 0) {
    currentBarIndex = bars.findIndex((b) => b.isCurrent);
    if (currentBarIndex === -1) currentBarIndex = bars.length - 1;
  }
  const baseBar = currentBarIndex >= 0 && currentBarIndex < bars.length ? bars[currentBarIndex] : null;

  const maPeriod = Number(safePayload.maPeriod ?? safePayload.parameters?.maPeriod ?? 20) || 20;
  const bbStd = Number(
    safePayload.bbStd ?? safePayload.bbStdMult ?? safePayload.bollingerStd ?? safePayload.parameters?.bollingerStd ?? 2.0
  ) || 2.0;

  const latestPrice =
    typeof safePayload.latestPrice === 'number' && Number.isFinite(safePayload.latestPrice)
      ? safePayload.latestPrice
      : typeof safePayload.closePrice === 'number' && Number.isFinite(safePayload.closePrice)
        ? safePayload.closePrice
        : typeof safePayload.currentPrice === 'number' && Number.isFinite(safePayload.currentPrice)
          ? safePayload.currentPrice
          : typeof safePayload.price === 'number' && Number.isFinite(safePayload.price)
            ? safePayload.price
            : baseBar?.close ?? null;

  const latestDate = String(
    safePayload.latestDate || safePayload.closeDate || safePayload.priceDate || safePayload.date || baseBar?.date || ''
  );

  let change = typeof safePayload.change === 'number' && Number.isFinite(safePayload.change) ? safePayload.change : null;
  let changePct =
    typeof safePayload.changePct === 'number' && Number.isFinite(safePayload.changePct) ? safePayload.changePct : null;

  if ((change === null || changePct === null) && latestPrice !== null && safePayload.previousClose !== undefined) {
    const computed = computePriceDelta(latestPrice, safePayload.previousClose);
    if (change === null) change = computed.change;
    if (changePct === null) changePct = computed.changePct;
  }
  if (change === null && typeof baseBar?.change === 'number') change = baseBar.change;
  if (changePct === null && typeof baseBar?.changePct === 'number') changePct = baseBar.changePct;

  const priceDeltaText =
    typeof safePayload.priceDeltaText === 'string' && safePayload.priceDeltaText.trim()
      ? safePayload.priceDeltaText.trim()
      : typeof safePayload.deltaFormatted === 'string' && safePayload.deltaFormatted.trim()
        ? safePayload.deltaFormatted.trim()
        : formatPriceDelta(change, changePct, { isIndex });

  const maValue =
    typeof safePayload.maValue === 'number' && Number.isFinite(safePayload.maValue)
      ? safePayload.maValue
      : baseBar?.selectedMA ?? baseBar?.ma20 ?? null;

  const biasPct =
    typeof safePayload.biasPct === 'number' && Number.isFinite(safePayload.biasPct)
      ? safePayload.biasPct
      : baseBar?.selectedBiasPct ?? baseBar?.bias20 ?? null;

  // 盤前預估資訊（若有）
  let premarketText = '';
  if (typeof safePayload.premarketText === 'string' && safePayload.premarketText.trim()) {
    premarketText = safePayload.premarketText.trim();
  } else if (safePayload.premarket && typeof safePayload.premarket === 'object' && Number.isFinite(safePayload.premarket.price)) {
    const pm = safePayload.premarket;
    const pmPriceStr = formatPriceLevel(pm.price, isIndex, !isIndex);
    const pmDelta =
      typeof pm.deltaFormatted === 'string' && pm.deltaFormatted.trim()
        ? pm.deltaFormatted.trim()
        : typeof pm.change === 'number' && typeof pm.changePct === 'number'
          ? formatPriceDelta(pm.change, pm.changePct, { isIndex })
          : pm.previousClose !== undefined
            ? (() => {
                const d = computePriceDelta(pm.price, pm.previousClose);
                return formatPriceDelta(d.change, d.changePct, { isIndex });
              })()
            : '';
    const pmDir = pm.direction && pm.direction !== '—' ? ` ${pm.direction}` : '';
    const pmTime = pm.time ? ` (${pm.time})` : '';
    premarketText = `盤前預估：${pmPriceStr}${pmDir}${pmDelta && pmDelta !== '—' ? ' ' + pmDelta : ''}${pmTime}`;
  }

  const rawCaptured = safePayload.capturedAt || safePayload.taipeiTimestamp || '';
  const capturedAt =
    typeof rawCaptured === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(rawCaptured)
      ? rawCaptured
      : taipeiClock(safePayload.now instanceof Date ? safePayload.now : new Date()).timestamp;

  /** @type {GranvilleSummaryPoint[]} */
  let granvillePoints;
  if (Array.isArray(safePayload.granvillePoints) && safePayload.granvillePoints.length === 8) {
    granvillePoints = safePayload.granvillePoints;
  } else if (bars.length > 0) {
    granvillePoints = summarizeGranvillePoints(bars, currentBarIndex, maPeriod, bbStd);
  } else {
    granvillePoints = GRANVILLE_RULE_ORDER.map((ruleId) => {
      const meta = GRANVILLE_RULE_META[ruleId];
      const refPrice = latestPrice !== null ? Number(latestPrice.toFixed(2)) : null;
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
        date: latestDate,
        dateWithDay: latestDate,
        barIndex: null,
        change: null,
        changePct: null
      };
    });
  }

  return {
    code,
    name,
    sector,
    isIndex,
    latestPrice,
    latestDate,
    change,
    changePct,
    priceDeltaText,
    maPeriod,
    bbStd,
    maValue,
    biasPct,
    premarketText,
    capturedAt,
    bars,
    granvillePoints,
    svgInput: safePayload.svgElement ?? safePayload.svg ?? safePayload.svgString ?? null,
    scale: Math.max(1, Number(safePayload.scale) || 2)
  };
}
