import { resolveTrackingConfig } from '../../../shared/tracked-stocks.js';
import { TWSE_OPENAPI_ENDPOINTS, parseFinMindStockInfo, parseTwseStockDayAll, parseStockNamesPayload } from '../../../shared/stock-dict.js';
import { STORAGE_KEYS, STOCK_DICT_TTL_MS } from '../core/constants.js';
import { officialStockEntries } from '../core/state.js';

export function createDictionary({
  state, window, clockNow, storage, onNamesChanged,
  onTrackingChanged, onSnapshot
}) {
  async function loadTrackedStocksConfig() {
    if (typeof window.fetch !== 'function') return state.officialStocks;
    try {
      const readConfig = async path => {
        const response = await window.fetch(path, { cache: 'no-cache' });
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      };
      const [json, csv] = await Promise.all([
        readConfig('./data/tracked-stocks.json'),
        readConfig('./data/tracked-stocks.csv')
      ]);
      const config = resolveTrackingConfig(json, csv);
      state.officialStocks = config.stocks;
      const entries = officialStockEntries(config.stocks, clockNow);
      state.officialCodeSet = new Set(entries.map(entry => entry.code));
      if (config.taiex.enabled) state.officialCodeSet.add('TAIEX');
      for (const entry of config.stocks) state.stockPresets[entry.code] = { ...entry };
      if (!state.hasCustomWatchlist) state.watchlist = entries.map(entry => ({ ...entry }));
      onTrackingChanged();
    } catch {}
    return state.officialStocks;
  }

  function mergeDynamicStockDict(incomingDict, persist = false, { markFinMind = false } = {}) {
    if (!incomingDict || typeof incomingDict !== 'object') return false;
    let updated = 0;
    for (const [code, info] of Object.entries(incomingDict)) {
      if (!code || !info) continue;
      const entry = typeof info === 'string' ? { name: info, sector: '', market: '' } : info;
      if (!entry.name) continue;
      const prev = typeof state.dynamicStockDict[code] === 'object' ? state.dynamicStockDict[code] : {};
      state.dynamicStockDict[code] = {
        name: entry.name || prev.name || code,
        sector: entry.sector || prev.sector || '',
        market: entry.market || prev.market || ''
      };
      updated++;
    }
    if (updated > 0) {
      if (persist) {
        const now = Date.now();
        if (markFinMind) state.finMindDictSavedAt = now;
        storage.storageSet(STORAGE_KEYS.stockDict, JSON.stringify({
          savedAt: now,
          finMindSavedAt: state.finMindDictSavedAt || 0,
          dict: state.dynamicStockDict
        }));
      }
      onNamesChanged();
    }
    return updated > 0;
  }

  async function loadStaticStockNames() {
    if (typeof window.fetch !== 'function' || typeof parseStockNamesPayload !== 'function') return state.dynamicStockDict;
    try {
      const response = await window.fetch('./data/tw-stock-names.json', { cache: 'no-cache' });
      if (!response.ok) return state.dynamicStockDict;
      const payload = await response.json();
      const parsed = parseStockNamesPayload(payload);
      if (parsed && typeof parsed === 'object') {
        let added = 0;
        for (const [code, info] of Object.entries(parsed)) {
          if (!code || !info) continue;
          const entry = typeof info === 'string' ? { name: info, sector: '', market: '' } : info;
          if (!entry.name) continue;
          const existing = state.dynamicStockDict[code];
          if (!existing || !existing.name) {
            state.dynamicStockDict[code] = {
              name: entry.name,
              sector: entry.sector || '',
              market: entry.market || ''
            };
            added++;
          } else if (typeof existing === 'object') {
            if (!existing.sector && entry.sector) existing.sector = entry.sector;
            if (!existing.market && entry.market) existing.market = entry.market;
          }
        }
        state.staticNamesLoaded = true;
        if (added > 0) {
          onNamesChanged();
        }
      }
    } catch {}
    return state.dynamicStockDict;
  }

  async function loadTwseOpenApiSnapshot() {
    if (typeof window.fetch !== 'function' || typeof parseTwseStockDayAll !== 'function') return null;
    const endpoint = TWSE_OPENAPI_ENDPOINTS?.stockDayAll || 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL';
    try {
      const response = await window.fetch(endpoint, {
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined
      });
      if (!response.ok) return null;
      const rows = await response.json();
      const parsed = parseTwseStockDayAll(rows);
      if (parsed?.quotes && typeof parsed.quotes === 'object') {
        Object.assign(state.twseLatestQuotes, parsed.quotes);
      }
      if (parsed?.dict && typeof parsed.dict === 'object') {
        mergeDynamicStockDict(parsed.dict, true);
      }
      state.twseSnapshotLoaded = true;
      onSnapshot();
      return parsed;
    } catch {
      return null;
    }
  }

  async function loadFinMindStockDict() {
    if (state.stockDictLoading || typeof window.fetch !== 'function') return state.dynamicStockDict;
    const cachedRaw = storage.storageGet(STORAGE_KEYS.stockDict);
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw);
        if (cached?.dict && typeof cached.dict === 'object' && Object.keys(cached.dict).length > 0) {
          mergeDynamicStockDict(cached.dict, false);
          const finMindSavedAt = Number(cached.finMindSavedAt || 0);
          if (finMindSavedAt > 0) state.finMindDictSavedAt = finMindSavedAt;
          if (Date.now() - finMindSavedAt < STOCK_DICT_TTL_MS) {
            return state.dynamicStockDict;
          }
        }
      } catch {}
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
          mergeDynamicStockDict(parsed, true, { markFinMind: true });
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
