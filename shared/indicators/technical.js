import { getDateWithWeekday } from '../trading-calendar.js';
import { round2 } from './price-delta.js';
import { detectHistoricalGranvilleRule } from './granville.js';
import { detectCandlestickPattern } from './candlestick.js';
/** @import { ChartCandle } from '../indicators.js' */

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
