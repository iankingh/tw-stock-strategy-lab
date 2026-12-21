import * as calendar from '../../../shared/trading-calendar.js';
import { computePriceDelta } from '../../../shared/indicators.js';
import { parseCSVToJSON } from '../../../shared/data-parser.js';
import { findPremarketRecord } from '../../../shared/premarket.js';
import { safeNumber } from '../core/format.js';

export function createPremarket({
  state, window, todayInTaipei, rebuildAndRenderAll, candleInfo,
  summaryView
}) {
  const PREMARKET_FOCUS_THROTTLE_MS = 60 * 1000;
  let premarketRequestId = 0;
  let lastPremarketLoadedAt = 0;

  async function loadPremarket(code, { silent = false } = {}) {
    const date = todayInTaipei();
    const closed = calendar.isTradingDate(date) === false;
    const sameStockAndDate = state.premarket?.code === code && state.premarket?.date === date;
    const preserveExisting = silent && sameStockAndDate && state.premarket?.status === 'ready';
    const requestId = ++premarketRequestId;
    const cachedClose = state.premarket?.code === code ? state.premarket.close : null;
    /** @type {{code:string, date:string, status:'closed'|'loading'|'ready'|'error',
     * record:ReturnType<typeof findPremarketRecord>, actualClose:number|null, previousClose:number|null,
     * delta:ReturnType<typeof computePriceDelta>, close:import('../chart/candles.js').RecordedClose|null}} */
    const request = {
      code,
      date,
      status: closed ? 'closed' : 'loading',
      record: null,
      actualClose: null,
      previousClose: null,
      delta: { change: null, changePct: null },
      close: cachedClose
    };
    if (!preserveExisting) {
      state.premarket = request;
      summaryView.renderPremarketSummary();
    }

    try {
      const month = date.slice(0, 7);
      const cache = new Map();
      const fetchMonth = async monthKey => {
        const response = await window.fetch(`data/daily-price-tracking/${monthKey}.csv`, {
          cache: 'no-cache',
          signal: AbortSignal.timeout(8000)
        });
        if (response.status === 404) return [];
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return parseCSVToJSON(await response.text(), monthKey);
      };
      const fetchRecords = key => {
        if (!cache.has(key)) cache.set(key, fetchMonth(key));
        return cache.get(key);
      };
      const rows = await fetchRecords(month);
      request.record = closed ? null : findPremarketRecord(rows, date, code);
      if (request.record) {
        const rawRow = rows.find(r => r.trade_date === date && r.stock_id === code);
        // 核對只取同日同標的的發布列，不借用摘要卡的最近收盤或手動校正值。
        request.actualClose = safeNumber(rawRow?.actual_close);
        request.previousClose = safeNumber(rawRow?.previous_close);
        request.delta = computePriceDelta(request.record.price, request.previousClose);
      }
      const close = candleInfo.findRecordedClose(rows, date, code);
      if (close && (!request.close || close.date >= request.close.date)) request.close = close;
      if (!request.close) {
        const previousMonth = calendar.shiftDate(month + '-01', -1).slice(0, 7);
        const previousRows = await fetchRecords(previousMonth).catch(() => []);
        request.close = candleInfo.findRecordedClose(previousRows, date, code);
      }
      if (!closed) request.status = 'ready';
    } catch {
      if (!closed) request.status = 'error';
    }
    if (requestId === premarketRequestId) {
      if (preserveExisting && request.status === 'error') return;
      state.premarket = request;
      lastPremarketLoadedAt = Date.now();
      if (state.chartMode === 'FULL_CYCLE') {
        rebuildAndRenderAll();
      } else {
        summaryView.renderPremarketSummary();
        summaryView.renderSummaryBanner();
      }
    }
  }

  function bindPremarketRefresh() {
    window.addEventListener('focus', () => {
      if (state.chartMode !== 'RECENT_FORECAST') return;
      const now = Date.now();
      const dateChanged = state.premarket?.date !== todayInTaipei();
      if (!dateChanged && now - lastPremarketLoadedAt < PREMARKET_FOCUS_THROTTLE_MS) return;
      loadPremarket(state.selectedStockCode, { silent: !dateChanged });
    });
  }

  return { loadPremarket, bindPremarketRefresh };
}
