import * as calendar from '../../../shared/trading-calendar.js';
import { activeTrackedCodesForDate, normalizeStockEntry, DEFAULT_TAIEX_CONFIG } from '../../../shared/tracked-stocks.js';

function trackingDateForWatchlist(clock) {
  const { date, hour } = clock();
  let day = hour >= 17 ? calendar.shiftDate(date, 1) : date;
  while (!(calendar.isTradingDate(day) ?? calendar.isWeekday(day))) day = calendar.shiftDate(day, 1);
  return day;
}

export function refreshOfficialStocks(state, clock) {
  const date = trackingDateForWatchlist(clock);
  const config = { version: 1, stocks: state.officialStocks, taiex: state.taiexConfig };
  state.officialCodeSet = new Set(activeTrackedCodesForDate(config, date));
  if (!state.hasCustomWatchlist) {
    state.watchlist = config.stocks.filter(entry => state.officialCodeSet.has(entry.code))
      .map(entry => ({ ...entry }));
  }
}

export function createState(initialStocks, clock) {
  const initialTrackedEntries = initialStocks.map(entry => normalizeStockEntry(entry));
  const stockPresets = Object.fromEntries(initialTrackedEntries.map(entry => [entry.code, entry]));
  const state = {
    stockPresets,
    selectedStockCode: 'TAIEX',
    stockNames: {},
    dynamicStockDict: {},
    finMindDictSavedAt: 0,
    stockDictLoading: false,
    staticNamesLoaded: false,
    twseLatestQuotes: {},
    twseSnapshotLoaded: false,
    officialStocks: initialTrackedEntries.map(entry => ({ ...entry })),
    taiexConfig: DEFAULT_TAIEX_CONFIG,
    officialCodeSet: new Set(),
    watchlist: [],
    hasCustomWatchlist: false,
    liveCandlesMap: {},
    manualPrices: { RECENT_FORECAST: {}, FULL_CYCLE: {} },
    quoteStatus: 'loading',
    quoteRequest: 0,
    chartMode: 'RECENT_FORECAST',
    filters: {
      granville: true,
      bollinger: true,
      macd: true,
      priceAction: true,
      showMA60: true
    },
    maPeriod: 20,
    bbStd: 2.0,
    hoveredIndex: null,
    selectedBarDate: null,
    premarket: null,
    incidents: {
      month: '',
      status: 'idle',
      title: '',
      note: '',
      headers: [],
      rows: [],
      lastCheck: '',
      requestId: 0
    },
    externalSignals: {
      trump: null,
      trumpStatus: 'idle',
      txNight: null,
      txStatus: 'idle'
    },
    chartData: /** @type {import('../../../shared/indicators.js').ChartCandle[]} */ ([]),
    currentBarIndex: 55
  };
  refreshOfficialStocks(state, clock);
  return state;
}
