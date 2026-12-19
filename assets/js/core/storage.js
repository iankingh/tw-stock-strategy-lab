import { parseTrackedStocksText } from '../../../shared/tracked-stocks.js';
import { STORAGE_KEYS } from './constants.js';

export function createStorage({ state, window }) {
  function getSafeStorage() {
    try {
      const { localStorage } = window;
      if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.getItem === 'function') {
        return localStorage;
      }
    } catch {}
    return null;
  }

  function storageGet(key) {
    const store = getSafeStorage();
    if (!store) return null;
    try {
      return store.getItem(key);
    } catch {
      return null;
    }
  }

  function storageSet(key, value) {
    const store = getSafeStorage();
    if (!store) return false;
    try {
      store.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }

  function storageRemove(key) {
    const store = getSafeStorage();
    if (!store) return false;
    try {
      if (typeof store.removeItem === 'function') store.removeItem(key);
      else store.setItem(key, '');
      return true;
    } catch {
      return false;
    }
  }

  function initPersistedState() {
    const savedNames = storageGet(STORAGE_KEYS.customNames);
    if (savedNames) {
      try {
        const parsed = JSON.parse(savedNames);
        if (parsed && typeof parsed === 'object') Object.assign(state.stockNames, parsed);
      } catch {}
    }

    const savedDict = storageGet(STORAGE_KEYS.stockDict);
    if (savedDict) {
      try {
        const parsed = JSON.parse(savedDict);
        if (parsed?.dict && typeof parsed.dict === 'object') {
          state.dynamicStockDict = parsed.dict;
        }
        if (Number.isFinite(Number(parsed?.finMindSavedAt))) {
          state.finMindDictSavedAt = Number(parsed.finMindSavedAt);
        }
      } catch {}
    }

    const savedWatchlist = storageGet(STORAGE_KEYS.watchlist);
    if (savedWatchlist !== null && savedWatchlist !== '') {
      try {
        const trimmed = savedWatchlist.trim();
        if (trimmed === '[]') {
          state.watchlist = [];
          state.hasCustomWatchlist = true;
        } else {
          const entries = parseTrackedStocksText(trimmed).filter(item => item.code !== 'TAIEX');
          if (entries.length) {
            state.watchlist = entries;
            state.hasCustomWatchlist = true;
            for (const item of entries) {
              if (item.name && item.name !== item.code) state.stockNames[item.code] = item.name;
            }
          }
        }
      } catch {}
    }
  }

  return { storageGet, storageSet, storageRemove, initPersistedState };
}
