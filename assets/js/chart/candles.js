import { isQuoteDate } from '../../../shared/trading-calendar.js';
import { computePriceDelta, formatPriceDelta } from '../../../shared/indicators.js';
import { CALENDAR_UNAVAILABLE } from '../core/constants.js';
import { safeNumber } from '../core/format.js';

/** @typedef {{price:number, date:string, source:string, change:number|null, changePct:number|null}} RecordedClose */

export function createCandleInfo({ state, document, stockInfo }) {
  function renderChartDataSource() {
    const baseCandle = state.chartData[state.currentBarIndex];
    const isDemo = state.chartMode === 'FULL_CYCLE';
    const lastDate = state.liveCandlesMap[state.selectedStockCode]?.at(-1)?.date;
    const cached = state.quoteStatus === 'error' || state.quoteStatus === 'not-found';
    const provider = stockInfo.isMarketIndex()
      ? '證交所'
      : (baseCandle?.isTwseOpenApi ? '證交所 OpenAPI' : 'FinMind');
    const failure = state.quoteStatus === 'not-found' ? `查無可用的${provider}日 K` : `${provider}日 K 查詢失敗`;
    const badge = document.getElementById('status-badge-text');
    const source = document.getElementById('chart-data-source');
    source.classList?.remove?.('hidden', 'md:block');

    if (isDemo) {
      badge.textContent = '示範模式';
      const demoLabel = baseCandle?.isManuallyAdjusted ? '示範資料 · 已校正基準價' : '全圖為示範資料';
      source.textContent = baseCandle ? demoLabel : CALENDAR_UNAVAILABLE;
      if (baseCandle && !baseCandle.isManuallyAdjusted) source.classList?.add?.('hidden', 'md:block');
      return;
    }

    if (state.quoteStatus === 'loading') {
      badge.textContent = `載入 ${state.selectedStockCode} 日 K 中…`;
    } else if (cached) {
      badge.textContent = lastDate ? `${failure}，顯示快取（${lastDate}）` : failure;
    } else {
      badge.textContent = `${provider} 最近交易日 ${lastDate}`;
    }

    if (!baseCandle) {
      source.textContent = cached
        ? `${failure}。可重新查詢、選擇其他標的，或開啟葛蘭碧全週期示範。`
        : `正在載入 ${provider} 歷史日 K。`;
      return;
    }

    const unitLabel = stockInfo.isMarketIndex() ? '（點）' : '';
    const historyLabel = cached ? `快取的 ${provider} 歷史日 K${unitLabel}` : `${provider} 歷史日 K${unitLabel}`;
    const manualLabel = baseCandle.source === 'manual' ? '，基準價已手動校正' : '';
    const hasForecast = state.chartData.at(-1).isForecast;
    if (state.quoteStatus === 'ready' && !manualLabel && hasForecast) source.classList?.add?.('hidden', 'md:block');
    const forecastLabel = hasForecast
      ? '分隔線右側為未來情境模擬。'
      : getForecastUnavailableMessage();
    source.textContent = `${historyLabel}截至 ${lastDate}${manualLabel}。${forecastLabel}`;
  }

  function getForecastUnavailableMessage() {
    if (state.chartMode === 'FULL_CYCLE') return CALENDAR_UNAVAILABLE;
    const historyLength = state.liveCandlesMap[state.selectedStockCode]?.length;
    if (!historyLength) return '載入歷史日 K 後可檢視情境。';
    if (historyLength < state.maPeriod) return `至少需要 ${state.maPeriod} 筆日 K 才能產生情境。`;
    return CALENDAR_UNAVAILABLE;
  }

  function getCandleSourceLabel(candle) {
    if (candle.isTwseOpenApi && candle.source !== 'manual') {
      return candle.isCurrent ? '證交所 OpenAPI 日 K（基準）' : '證交所 OpenAPI 日 K';
    }
    const labels = {
      twse: '證交所歷史日 K',
      finmind: 'FinMind 歷史日 K',
      manual: '手動校正資料',
      demo: candle.isManuallyAdjusted ? '手動校正的示範資料' : '示範資料',
      forecast: candle.isPresetScenario ? '未來情境模擬（預設情境點）' : '未來情境模擬'
    };
    const label = labels[candle.source];
    return candle.isCurrent ? `${label}（基準）` : label;
  }

  function getActiveCandle() {
    const selected = state.chartData.find(bar => bar.date === state.selectedBarDate);
    if (selected) return selected;
    if (state.hoveredIndex !== null && state.chartData[state.hoveredIndex]) {
      return state.chartData[state.hoveredIndex];
    }
    return state.chartData[state.currentBarIndex] || state.chartData[state.chartData.length - 1];
  }

  function getCandleDelta(candle) {
    if (!candle) return { change: null, changePct: null };
    if (Number.isFinite(candle.change) && Number.isFinite(candle.changePct)) {
      return { change: candle.change, changePct: candle.changePct };
    }
    const prevBar = candle.index > 0 ? state.chartData[candle.index - 1] : null;
    if (prevBar && Number.isFinite(prevBar.close)) {
      return computePriceDelta(candle.close, prevBar.close);
    }
    if (Number.isFinite(candle.changePct) && candle.changePct > -100) {
      const inferredPrev = candle.close / (1 + candle.changePct / 100);
      return computePriceDelta(candle.close, inferredPrev);
    }
    return { change: null, changePct: null };
  }

  function formatCandleDelta(candle) {
    const delta = getCandleDelta(candle);
    return formatPriceDelta(delta.change, delta.changePct, { isIndex: stockInfo.isMarketIndex() });
  }

  function findRecordedClose(rows, today, code) {
    /** @type {RecordedClose|null} */
    let latest = null;
    for (const row of rows) {
      const price = Number(row.actual_close);
      if (row.stock_id !== code || !isQuoteDate(row.trade_date, today) ||
          !Number.isFinite(price) || price <= 0 || (latest && row.trade_date <= latest.date)) continue;
      const previous = safeNumber(row.previous_close);
      const delta = computePriceDelta(price, previous);
      latest = {
        price,
        date: row.trade_date,
        source: '每日收盤紀錄',
        change: delta.change,
        changePct: delta.changePct
      };
    }
    return latest;
  }

  function latestCloseForStock(today, code = state.selectedStockCode) {
    const isIndex = code === 'TAIEX';
    const history = state.liveCandlesMap[code] ?? [];
    const last = history.findLast(bar => isQuoteDate(bar.date.replaceAll('/', '-'), today));
    /** @type {RecordedClose|null} */
    let latest = null;
    if (last) {
      const prevClose = safeNumber(history[history.indexOf(last) - 1]?.close);
      const delta = computePriceDelta(last.close, prevClose);
      latest = {
        date: last.date.replaceAll('/', '-'),
        price: last.close,
        change: delta.change,
        changePct: delta.changePct,
        source: isIndex ? '證交所日 K' : (last.isTwseOpenApi ? '證交所 OpenAPI' : 'FinMind 日 K')
      };
    }
    const twseQuote = !isIndex ? state.twseLatestQuotes[code] : null;
    if (twseQuote && Number.isFinite(twseQuote.close) && twseQuote.close > 0) {
      const quoteDate = twseQuote.date;
      if (isQuoteDate(quoteDate, today) && (!latest || quoteDate > latest.date || (quoteDate === latest.date && latest.change === null))) {
        const impliedPrev = Number.isFinite(twseQuote.change)
          ? twseQuote.close - twseQuote.change
          : safeNumber(history.findLast(b => b.date.replaceAll('/', '-') < quoteDate)?.close);
        const delta = computePriceDelta(twseQuote.close, impliedPrev);
        latest = {
          date: quoteDate,
          price: twseQuote.close,
          change: delta.change ?? safeNumber(twseQuote.change),
          changePct: delta.changePct,
          source: '證交所 OpenAPI'
        };
      }
    }
    const recorded = state.premarket?.code === code ? state.premarket.close : null;
    if (recorded && recorded.date <= today && (!latest || recorded.date > latest.date)) latest = recorded;
    return latest;
  }

  return {
    renderChartDataSource,
    getForecastUnavailableMessage,
    getCandleSourceLabel,
    getActiveCandle,
    getCandleDelta,
    formatCandleDelta,
    findRecordedClose,
    latestCloseForStock
  };
}
