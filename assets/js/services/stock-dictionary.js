import { isQuoteDate } from '../../../shared/trading-calendar.js';
import { resolveTrackingConfig } from '../../../shared/tracked-stocks.js';
import { TWSE_OPENAPI_ENDPOINTS, parseFinMindStockInfo, parseTwseStockDayAll, parseStockNamesPayload } from '../../../shared/stock-dict.js';
import { STORAGE_KEYS, STOCK_DICT_TTL_MS } from '../core/constants.js';
import { refreshOfficialStocks } from '../core/state.js';

export function createDictionary({
  state, window, clockNow, todayInTaipei, storage, onNamesChanged,
  onTrackingChanged, onSnapshot
}) {
  let configRequest = 0;
  async function loadTrackedStocksConfig() {
    const id = ++configRequest;
    if (typeof window.fetch !== 'function') return state.officialStocks;
    try {
      const readConfig = async path => {
        const response = await window.fetch(path, { cache: 'no-cache', signal: AbortSignal.timeout(10000) });
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      };
      const json = await readConfig('./data/tracked-stocks.json').catch(() => null);
      const csv = json?.trim() ? null : await readConfig('./data/tracked-stocks.csv');
      if (id !== configRequest) return state.officialStocks;
      const config = resolveTrackingConfig(json, csv);
      state.officialStocks = config.stocks;
      state.taiexConfig = config.taiex;
      refreshOfficialStocks(state, clockNow);
      for (const entry of config.stocks) state.stockPresets[entry.code] = { ...entry };
      onTrackingChanged();
    } catch {}
    return state.officialStocks;
  }

  function mergeNames(incoming, { fillOnly = false, markFinMind = false } = {}) {
    let changed = false;
    for (const [code, entry] of Object.entries(incoming)) {
      const prev = state.dynamicStockDict[code] ?? {};
      const [primary, fallback] = fillOnly ? [prev, entry] : [entry, prev];
      const name = primary.name || fallback.name;
      const sector = primary.sector || fallback.sector || '';
      const market = primary.market || fallback.market || '';
      if (!name || (name === prev.name && sector === prev.sector && market === prev.market)) continue;
      state.dynamicStockDict[code] = { name, sector, market };
      changed = true;
    }
    if (!fillOnly && (changed || markFinMind)) {
      const now = Date.now();
      if (markFinMind) state.finMindDictSavedAt = now;
      storage.storageSet(STORAGE_KEYS.stockDict, JSON.stringify({
        savedAt: now, finMindSavedAt: state.finMindDictSavedAt, dict: state.dynamicStockDict
      }));
    }
    if (changed) onNamesChanged();
  }

  async function loadStaticStockNames() {
    if (typeof window.fetch !== 'function' || typeof parseStockNamesPayload !== 'function') return state.dynamicStockDict;
    try {
      const response = await window.fetch('./data/tw-stock-names.json', { cache: 'no-cache' });
      if (!response.ok) return state.dynamicStockDict;
      mergeNames(parseStockNamesPayload(await response.json()), { fillOnly: true });
      state.staticNamesLoaded = true;
    } catch {}
    return state.dynamicStockDict;
  }

  let pendingSnapshot;
  function loadTwseOpenApiSnapshot() {
    pendingSnapshot ??= fetchSnapshot().finally(() => { pendingSnapshot = undefined; });
    return pendingSnapshot;
  }

  async function fetchSnapshot() {
    if (typeof window.fetch !== 'function' || typeof parseTwseStockDayAll !== 'function') return null;
    const endpoint = TWSE_OPENAPI_ENDPOINTS?.stockDayAll || 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL';
    try {
      const response = await window.fetch(endpoint, {
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined
      });
      if (!response.ok) return null;
      const rows = await response.json();
      const parsed = parseTwseStockDayAll(rows);
      const today = todayInTaipei();
      let accepted = false;
      for (const [code, quote] of Object.entries(parsed.quotes)) {
        if (!isQuoteDate(quote.date, today) || quote.close === null || quote.close <= 0) continue;
        if (state.twseLatestQuotes[code]?.date > quote.date) continue;
        state.twseLatestQuotes[code] = quote;
        accepted = true;
      }
      mergeNames(parsed.dict);
      if (accepted) {
        state.twseSnapshotLoaded = true;
        onSnapshot();
      }
      return parsed;
    } catch {
      return null;
    }
  }

  async function loadFinMindStockDict() {
    if (state.stockDictLoading || typeof window.fetch !== 'function') return state.dynamicStockDict;
    if (state.finMindDictSavedAt && Date.now() - state.finMindDictSavedAt < STOCK_DICT_TTL_MS) {
      return state.dynamicStockDict;
    }
    state.stockDictLoading = true;
    try {
      const params = new URLSearchParams({ dataset: 'TaiwanStockInfo' });
      const response = await window.fetch(`https://api.finmindtrade.com/api/v4/data?${params}`, {
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined
      });
      if (!response.ok) return state.dynamicStockDict;
      const payload = await response.json();
      if (Array.isArray(payload?.data) && payload.data.length) {
        const parsed = parseFinMindStockInfo(payload.data);
        if (parsed && Object.keys(parsed).length > 0) {
          mergeNames(parsed, { markFinMind: true });
        }
      }
    } catch {} finally {
      state.stockDictLoading = false;
    }
    return state.dynamicStockDict;
  }

  return {
    loadTrackedStocksConfig,
    loadStaticStockNames,
    loadTwseOpenApiSnapshot,
    loadFinMindStockDict
  };
}
