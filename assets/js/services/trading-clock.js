import { shiftDate } from '../../../shared/trading-calendar.js';
import { refreshOfficialStocks } from '../core/state.js';

// 背景分頁的計時器可能被暫停，恢復焦點時再依台灣時間核對一次。
export function bindTradingClock({ window, state, clockNow, dictionary, watchlist, premarket, market }) {
  let last = clockNow();
  let timer;
  function schedule(now) {
    const next = now.hour < 17 ? now.date + 'T17:00:00' : shiftDate(now.date, 1) + 'T00:00:00';
    const delay = Date.parse(next + '+08:00') - Date.parse(now.iso);
    window.clearTimeout(timer);
    if (Number.isFinite(delay)) timer = window.setTimeout(() => refresh(false), Math.max(1, delay));
  }

  function refresh(focus) {
    const now = clockNow();
    const changed = now.date !== last.date || (now.hour >= 17) !== (last.hour >= 17);
    last = now;
    schedule(now);
    if (!changed) return;
    refreshOfficialStocks(state, clockNow);
    watchlist.refreshWatchlistUI();
    dictionary.loadTrackedStocksConfig();
    dictionary.loadTwseOpenApiSnapshot();
    const code = state.selectedStockCode;
    if (state.chartMode === 'RECENT_FORECAST') {
      if (!focus) premarket.loadPremarket(code, { silent: true });
      if (state.manualPrices.RECENT_FORECAST[code] === undefined) market.fetchRealTaiwanStockData(code);
    }
  }
  window.addEventListener('focus', () => refresh(true));
  schedule(last);
}
