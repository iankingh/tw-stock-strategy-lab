import * as calendar from '../../../shared/trading-calendar.js';
import { forecastClosePath } from '../../../shared/forecast-model.js';
import { computeTechnicalIndicators, applyBaselineRule, computePriceDelta } from '../../../shared/indicators.js';
import { FORECAST_SESSIONS } from '../core/constants.js';
import { safeNumber } from '../core/format.js';

export function collectTradingDates(start, count, direction) {
  const dates = [];
  for (let date = start; dates.length < count; date = calendar.shiftDate(date, direction)) {
    const isOpen = calendar.isTradingDate(date);
    if (isOpen === null) return [];
    if (isOpen) dates.push(date.replaceAll('-', '/'));
  }
  return dates;
}

export function futureTradingDates(latestDate, today = calendar.taipeiClock().date) {
  const latest = latestDate?.replaceAll('/', '-');
  const start = !latest
    ? calendar.shiftDate(today, 1)
    : latest < today
      ? today
      : calendar.shiftDate(latest, 1);
  return collectTradingDates(start, FORECAST_SESSIONS, 1);
}

export function enrichCandlesWithIndicatorsAndForecast(rawCandles, maPeriod, bbStdMult, manualPrice, index = false, today = calendar.taipeiClock().date) {
  const futureDates = rawCandles.length >= maPeriod ? futureTradingDates(rawCandles.at(-1).date, today) : [];
  const forecastCount = futureDates.length;
  const historyBars = rawCandles.map((c, idx) => ({
    index: idx,
    date: c.date,
    open: Number(c.open.toFixed(2)),
    high: Number(c.high.toFixed(2)),
    low: Number(c.low.toFixed(2)),
    close: Number(c.close.toFixed(2)),
    volume: c.volume,
    rule: null,
    paPattern: null,
    divergence: null,
    source: index ? 'twse' : (c.isTwseOpenApi ? 'twse' : 'finmind'),
    isTwseOpenApi: Boolean(c.isTwseOpenApi),
    twseChange: safeNumber(c.twseChange),
    isCurrent: idx === rawCandles.length - 1,
    isForecast: false
  }));

  const originalFirstClose = historyBars.length === 1 ? historyBars[0].close : null;
  const lastBar = historyBars[historyBars.length - 1];
  if (manualPrice !== undefined) {
    lastBar.close = manualPrice;
    lastBar.high = Math.max(lastBar.high, manualPrice);
    lastBar.low = Math.min(lastBar.low, manualPrice);
    lastBar.source = 'manual';
  }
  const forecastBars = [];
  const forecastCloses = forecastCount ? forecastClosePath(
    historyBars.map((bar) => bar.close), forecastCount, maPeriod
  ) : [];

  for (let f = 1; f <= forecastCount; f++) {
    const dateStr = futureDates[f - 1];
    /** @type {import('../../../shared/indicators.js').GranvilleRuleId|null} */
    let rule = null;
    /** @type {string|null} */
    let paPattern = null;

    if (f === 11) {
      rule = 'B2';
      paPattern = '預設情境點 B2（回測均線示意）';
    } else if (f === 31) {
      rule = 'B3';
      paPattern = '預設情境點 B3（回測支撐示意）';
    } else if (f === 41) {
      rule = 'S4';
      paPattern = '預設情境點 S4（正乖離示意）';
    }

    const prevClose = f === 1 ? lastBar.close : forecastBars[f - 2].close;
    const close = forecastCloses[f - 1];
    const span = close * 0.014;
    let open = Number(((prevClose + close) / 2 + (f % 2 === 0 ? -span * 0.28 : span * 0.28)).toFixed(2));
    let high = Number((Math.max(open, close) + span * 0.75).toFixed(2));
    let low = Number((Math.min(open, close) - span * 0.75).toFixed(2));

    if (rule === 'B2' || rule === 'B3') {
      open = Number((close - close * 0.008).toFixed(2));
      low = Number((open - close * 0.03).toFixed(2));
      high = Number((close + close * 0.004).toFixed(2));
    } else if (rule === 'S4') {
      open = Number((close - close * 0.006).toFixed(2));
      high = Number((close + close * 0.03).toFixed(2));
      low = Number((open - close * 0.005).toFixed(2));
    }

    forecastBars.push({
      index: historyBars.length + f - 1,
      date: dateStr,
      open,
      high,
      low,
      close,
      volume: Math.round((lastBar.volume || 45000) * (f <= 11 ? 0.75 : 1.18)),
      rule,
      paPattern,
      divergence: null,
      source: 'forecast',
      isPresetScenario: rule !== null,
      isCurrent: false,
      isForecast: true
    });
  }

  const allBars = [...historyBars, ...forecastBars];
  computeTechnicalIndicators(allBars, maPeriod, bbStdMult);

  if (originalFirstClose !== null && historyBars[0].isTwseOpenApi && Number.isFinite(historyBars[0].twseChange)) {
    const firstBar = allBars[0];
    const delta = computePriceDelta(firstBar.close, originalFirstClose - historyBars[0].twseChange);
    if (delta.change !== null && delta.changePct !== null) {
      firstBar.change = delta.change;
      firstBar.changePct = delta.changePct;
    }
  }

  applyBaselineRule(allBars[historyBars.length - 1]);
  return allBars.slice(Math.max(0, historyBars.length - 56)).map((bar, index) => ({ ...bar, index }));
}
