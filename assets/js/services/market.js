import * as calendar from '../../../shared/trading-calendar.js';
import { safeNumber } from '../core/format.js';

export function createMarket({ state, window, todayInTaipei, rebuildAndRenderAll, dictionary }) {
  async function loadIndexBars() {
    const response = await window.fetch('data/taiex.json', { cache: 'no-cache', signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('無法載入證交所日 K：HTTP ' + response.status);
    return response.json();
  }

  async function loadStockBars(params) {
    const response = await window.fetch(`https://api.finmindtrade.com/api/v4/data?${params}`, {
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    if (payload.msg !== 'success') throw new Error('FinMind 行情異常');
    return payload.data;
  }

  function buildCandleFromTwseQuote(quote, today) {
    if (!quote || !Number.isFinite(quote.close) || quote.close <= 0) return null;
    if (!quote.date || !/^\d{4}-\d{2}-\d{2}$/.test(quote.date) || quote.date > today) return null;
    const rawDate = quote.date;
    const close = Number(quote.close);
    const open = Number.isFinite(quote.open) && quote.open > 0 ? Number(quote.open) : close;
    const high = Number.isFinite(quote.high) && quote.high >= Math.max(open, close)
      ? Number(quote.high)
      : Math.max(open, close);
    const low = Number.isFinite(quote.low) && quote.low > 0 && quote.low <= Math.min(open, close)
      ? Number(quote.low)
      : Math.min(open, close);
    const volume = Number.isFinite(quote.volume) ? Math.round(quote.volume / 1000) : 0;
    return {
      date: calendar.formatToSlashDate(rawDate),
      open,
      high,
      low,
      close,
      volume,
      isTwseOpenApi: true,
      twseChange: safeNumber(quote.change)
    };
  }

  async function fetchRealTaiwanStockData(code) {
    const request = ++state.quoteRequest;
    state.quoteStatus = 'loading';
    rebuildAndRenderAll();

    const startDate = calendar.shiftDate(todayInTaipei(), -260);
    const params = new URLSearchParams({ dataset: 'TaiwanStockPrice', data_id: code, start_date: startDate });
    const index = code === 'TAIEX';

    const tryApplyTwseFallback = async () => {
      if (index) return false;
      let twseQuote = state.twseLatestQuotes[code];
      if (!twseQuote && !state.twseSnapshotLoaded) {
        await dictionary.loadTwseOpenApiSnapshot();
        twseQuote = state.twseLatestQuotes[code];
      }
      if (request !== state.quoteRequest) return true;
      const fallbackBar = buildCandleFromTwseQuote(twseQuote, todayInTaipei());
      if (!fallbackBar) return false;
      const merged = new Map();
      for (const bar of state.liveCandlesMap[code] ?? []) {
        merged.set(bar.date, bar);
      }
      merged.set(fallbackBar.date, fallbackBar);
      state.liveCandlesMap[code] = [...merged.values()].sort((a, b) => a.date.localeCompare(b.date));
      delete state.manualPrices.RECENT_FORECAST[code];
      state.quoteStatus = 'ready';
      return true;
    };

    try {
      const rows = index ? await loadIndexBars() : await loadStockBars(params);
      if (!Array.isArray(rows)) throw new Error('行情格式異常');
      if (request !== state.quoteRequest) return;

      const candles = new Map();
      const today = todayInTaipei();
      for (const row of rows) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || (!index && String(row.stock_id) !== code) || row.date > today) continue;
        const open = Number(row.open);
        const high = Number(index ? row.high : row.max);
        const low = Number(index ? row.low : row.min);
        const close = Number(row.close);
        if (![open, high, low, close].every(price => Number.isFinite(price) && price > 0)) continue;
        if (high < Math.max(open, close) || low > Math.min(open, close)) continue;
        const date = calendar.formatToSlashDate(row.date);
        const volume = Number(row.Trading_Volume);
        candles.set(date, {
          date, open, high, low, close, volume: index ? null : (Number.isFinite(volume) ? Math.round(volume / 1000) : 0)
        });
      }

      if (!index && state.twseLatestQuotes[code]) {
        const twseBar = buildCandleFromTwseQuote(state.twseLatestQuotes[code], today);
        if (twseBar && !candles.has(twseBar.date)) {
          candles.set(twseBar.date, twseBar);
        }
      }

      if (candles.size) {
        for (const bar of state.liveCandlesMap[code] ?? []) {
          if (bar.date >= calendar.formatToSlashDate(startDate) && !candles.has(bar.date)) candles.set(bar.date, bar);
        }
        state.liveCandlesMap[code] = [...candles.values()].sort((a, b) => a.date.localeCompare(b.date));
        delete state.manualPrices.RECENT_FORECAST[code];
        state.quoteStatus = 'ready';
      } else if (!(await tryApplyTwseFallback())) {
        if (request !== state.quoteRequest) return;
        state.quoteStatus = 'not-found';
      }
    } catch {
      if (request !== state.quoteRequest) return;
      if (!(await tryApplyTwseFallback())) {
        if (request !== state.quoteRequest) return;
        state.quoteStatus = 'error';
      }
    }

    if (request !== state.quoteRequest) return;
    state.hoveredIndex = null;
    rebuildAndRenderAll();
  }

  return { buildCandleFromTwseQuote, fetchRealTaiwanStockData };
}
