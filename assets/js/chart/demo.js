import { computeTechnicalIndicators } from '../../../shared/indicators.js';
import { FORECAST_SESSIONS } from '../core/constants.js';
import { collectTradingDates, futureTradingDates } from './dataset.js';

export function createDemo({ todayInTaipei, stockInfo, candleInfo }) {
  function generateDemoDataset(code, maPeriod, bbStdMult, manualPrice) {
    const today = todayInTaipei();
    const seedPrice = ((parseInt(code, 10) || 2330) % 85) + 18;
    const realClose = candleInfo.latestCloseForStock(today, code)?.price ?? null;
    const presetCandidate = stockInfo.getPresetsMap()[code];
    const hasPresetRange = Number.isFinite(presetCandidate?.basePrice) && presetCandidate.basePrice > 0 &&
      Number.isFinite(presetCandidate?.peakPrice) && presetCandidate.peakPrice > 0 &&
      Number.isFinite(presetCandidate?.dipPrice) && presetCandidate.dipPrice > 0;

    let preset;
    if (code === 'TAIEX') {
      preset = { basePrice: 36000, peakPrice: 40500, dipPrice: 33500 };
    } else if (hasPresetRange) {
      preset = presetCandidate;
    } else if (Number.isFinite(realClose) && realClose > 0) {
      preset = { basePrice: realClose * 0.9, peakPrice: realClose, dipPrice: realClose * 0.84 };
    } else {
      preset = { basePrice: seedPrice, peakPrice: seedPrice * 1.24, dipPrice: seedPrice * 0.86 };
    }

    const targetPeak = (Number.isFinite(manualPrice) && manualPrice > 0)
      ? manualPrice
      : (Number.isFinite(realClose) && realClose > 0 ? realClose : preset.peakPrice);
    const scale = targetPeak / preset.peakPrice;
    const basePrice = preset.basePrice * scale;
    const peakPrice = preset.peakPrice * scale;
    const dipPrice = preset.dipPrice * scale;
    const historyCount = 56;
    const totalBars = historyCount + FORECAST_SESSIONS;
    const todayIdx = historyCount - 1;
    const warmupCount = 60 - historyCount;
    const pastDates = collectTradingDates(today, historyCount + warmupCount, -1).reverse();
    if (!pastDates.length) return [];
    const allDates = [...pastDates, ...futureTradingDates(undefined, today)];
    const data = [];

    let seed = parseInt(code, 10) || 3481;
    const seededRandom = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };

    const range = peakPrice - dipPrice;
    const keyNodes = [
      { idx: 0, val: basePrice * 0.95 },
      { idx: 12, val: basePrice * 0.94 },
      { idx: 18, val: basePrice * 1.02, rule: 'B1', pa: '看漲吞噬長紅K', isForecast: false },
      { idx: 27, val: basePrice + range * 0.48 },
      { idx: 34, val: basePrice + range * 0.28, rule: 'B2', pa: '長下影線錘頭線 (Hammer)', isForecast: false },
      { idx: 42, val: basePrice + range * 0.66 },
      { idx: 47, val: basePrice + range * 0.42, rule: 'B3', pa: '假跌破破底翻紅K', isForecast: false },
      { idx: todayIdx, val: peakPrice, rule: 'S4', pa: '今日現況：高檔正乖離過大', isCurrent: true, isForecast: false },
      { idx: 62, val: peakPrice - range * 0.14, isForecast: true },
      { idx: 68, val: basePrice + range * 0.44, rule: 'S1', pa: '帶量長黑貫穿均線 (趨勢反轉)', isForecast: true, divergence: 'TOP' },
      { idx: 74, val: basePrice + range * 0.22, isForecast: true },
      { idx: 80, val: basePrice + range * 0.39, rule: 'S2', pa: '反彈受阻下彎MA (逃命波)', isForecast: true },
      { idx: 86, val: basePrice + range * 0.35, rule: 'S3', pa: '假突破下彎MA (誘多陷阱)', isForecast: true },
      { idx: 94, val: dipPrice, rule: 'B4', pa: '負乖離過大止跌錘頭 (搶反彈)', isForecast: true, divergence: 'BOTTOM' },
      { idx: 99, val: dipPrice + range * 0.25, isForecast: true }
    ];

    const rawCloses = new Array(totalBars).fill(0);
    const nodeMap = {};
    keyNodes.forEach((n) => { nodeMap[n.idx] = n; });

    for (let k = 0; k < keyNodes.length - 1; k++) {
      const startNode = keyNodes[k];
      const endNode = keyNodes[k + 1];
      const span = endNode.idx - startNode.idx;
      for (let i = startNode.idx; i <= endNode.idx; i++) {
        const t = span === 0 ? 0 : (i - startNode.idx) / span;
        const smoothT = (1 - Math.cos(t * Math.PI)) / 2;
        const noise = (seededRandom() - 0.5) * range * 0.024;
        rawCloses[i] = startNode.val + (endNode.val - startNode.val) * smoothT + (i === startNode.idx || i === endNode.idx ? 0 : noise);
      }
    }

    for (let i = 0; i < allDates.length - warmupCount; i++) {
      const dateStr = allDates[warmupCount + i];
      const close = Number(rawCloses[i].toFixed(2));
      const prevClose = i > 0 ? data[i - 1].close : close * 0.995;
      const node = nodeMap[i];

      let open = Number((prevClose + (seededRandom() - 0.5) * range * 0.015).toFixed(2));
      let high = Number((Math.max(open, close) + seededRandom() * range * 0.024).toFixed(2));
      let low = Number((Math.min(open, close) - seededRandom() * range * 0.024).toFixed(2));

      if (node && node.rule) {
        if (node.rule === 'B2' || node.rule === 'B4') {
          open = Number((close - range * 0.018).toFixed(2));
          low = Number((open - range * 0.062).toFixed(2));
          high = Number((close + range * 0.008).toFixed(2));
        } else if (node.rule === 'B1' || node.rule === 'B3') {
          open = Number((close - range * 0.046).toFixed(2));
          low = Number((open - range * 0.015).toFixed(2));
          high = Number((close + range * 0.012).toFixed(2));
        } else if (node.rule === 'S4' || node.rule === 'S2') {
          open = Number((close + range * 0.015).toFixed(2));
          high = Number((open + range * 0.062).toFixed(2));
          low = Number((close - range * 0.01).toFixed(2));
        } else if (node.rule === 'S1' || node.rule === 'S3') {
          open = Number((close + range * 0.05).toFixed(2));
          high = Number((open + range * 0.012).toFixed(2));
          low = Number((close - range * 0.018).toFixed(2));
        }
      }

      data.push({
        index: i,
        date: dateStr,
        open,
        high,
        low,
        close,
        volume: Math.round(35000 + seededRandom() * 35000),
        rule: node?.rule || null,
        paPattern: node?.pa || null,
        divergence: node?.divergence || null,
        source: i > todayIdx ? 'forecast' : 'demo',
        isManuallyAdjusted: i === todayIdx && manualPrice !== undefined,
        isCurrent: i === todayIdx,
        isForecast: i > todayIdx
      });
    }

    // 以圖外的示範 K 線補足基準日所需的 MA60 交易日筆數。
    const warmupBars = allDates.slice(0, warmupCount).map((date) => {
      const price = data[0].open;
      return { date, open: price, high: price, low: price, close: price };
    });
    computeTechnicalIndicators([...warmupBars, ...data], maPeriod, bbStdMult);
    return data;
  }

  return { generateDemoDataset };
}
