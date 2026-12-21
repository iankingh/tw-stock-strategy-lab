import { activeTrackedCodesForDate } from '../../../shared/tracked-stocks.js';
import { BUILTIN_STOCK_NAMES, resolveStockMeta, createStockSearch } from '../../../shared/stock-dict.js';
import { formatStockLabel, escapeHtmlAttr } from './format.js';

export function createStockInfo({ state, document }) {
  let searchIndex;
  function invalidateSearch() {
    searchIndex = undefined;
  }

  function search(text, limit) {
    searchIndex ??= createStockSearch({
      customNames: state.stockNames, presets: getPresetsMap(), dynamicDict: state.dynamicStockDict
    });
    return searchIndex(text, limit);
  }

  function isMarketIndex() {
    return state.selectedStockCode === 'TAIEX';
  }

  function isOfficialTrackedStock(code = state.selectedStockCode, date = '') {
    // 導覽列在 17:00 切換，今日盤前核對仍依發布日判斷。
    if (date) return activeTrackedCodesForDate({ version: 1, stocks: state.officialStocks, taiex: state.taiexConfig }, date).includes(code);
    return state.officialCodeSet.has(code);
  }

  function isInWatchlist(code = state.selectedStockCode) {
    return code === 'TAIEX' || state.watchlist.some(item => item.code === code && item.enabled !== false);
  }

  function getPresetsMap() {
    const map = { ...state.stockPresets };
    for (const item of [...state.officialStocks, ...state.watchlist]) {
      if (!item?.code) continue;
      const previous = map[item.code];
      const name = item.name && item.name !== item.code ? item.name : previous?.name;
      map[item.code] = { ...previous, ...item, name };
    }
    return map;
  }

  function displayLevel(value, currency = false) {
    if (!Number.isFinite(value)) return '—';
    if (isMarketIndex()) return value.toLocaleString('zh-TW', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' 點';
    return (currency ? '$' : '') + value.toFixed(2);
  }

  function getStockMeta(code, presets = getPresetsMap()) {
    if (code === 'TAIEX') return { code: 'TAIEX', name: '台灣加權指數', enName: '', sector: '', market: 'twse', isKnown: true };
    const resolved = resolveStockMeta(code, {
      customNames: state.stockNames,
      presets,
      dynamicDict: state.dynamicStockDict
    });
    const dynEntry = state.dynamicStockDict?.[code];
    const market = resolved?.market || (typeof dynEntry === 'object' && dynEntry?.market ? dynEntry.market : '');
    return {
      code: resolved?.code || code,
      name: resolved?.name || BUILTIN_STOCK_NAMES?.[code] || code,
      enName: resolved?.enName || '',
      sector: resolved?.sector || '台股觀測標的',
      market,
      isKnown: Boolean(resolved?.isKnown)
    };
  }

  function getCurrentStock() {
    const meta = getStockMeta(state.selectedStockCode);
    if (meta.code === 'TAIEX') return { code: 'TAIEX', name: '台灣加權指數', enName: '', sector: '', market: 'twse' };
    return {
      code: meta.code,
      name: meta.name,
      enName: meta.enName,
      sector: meta.sector || '台股觀測標的',
      market: meta.market || ''
    };
  }

  function getIntradayQuoteUrl(code = state.selectedStockCode, market = '') {
    const normalized = String(code ?? '').trim().toUpperCase();
    if (!normalized || normalized === 'TAIEX') {
      return 'https://mis.twse.com.tw/stock/index.jsp';
    }
    const _marketHint = market; // 證交所 MIS fibest.jsp 同時支援上市（tse）與上櫃（otc）個股及 ETF 即時五檔查詢
    void _marketHint;
    return `https://mis.twse.com.tw/stock/fibest.jsp?stock=${encodeURIComponent(normalized)}`;
  }

  function resolveStockSearchInput(rawInput) {
    const text = String(rawInput ?? '').trim();
    if (!text) return null;
    if (/^(TAIEX|大盤|加權指數|台灣加權指數|臺股指數)$/i.test(text)) {
      return { code: 'TAIEX', name: '台灣加權指數', enName: '', sector: '' };
    }

    // 格式 1：「2454」、「00679B」、「2330.TW」、「2409 友達」
    const codeFirst = /^([0-9]{4,6}[A-Za-z]?)(?:\.(?:TW|TWO))?(?:[\s\-—–:：,，]+(.+))?$/i.exec(text);
    if (codeFirst) {
      const code = codeFirst[1].toUpperCase();
      const explicitName = codeFirst[2]?.trim();
      const meta = getStockMeta(code);
      return {
        code,
        name: explicitName || meta.name,
        enName: meta.enName,
        sector: meta.sector
      };
    }

    // 格式 2：「友達 2409」、「聯發科 (2454)」
    const nameFirst = /^(.+?)[\s(（]+([0-9]{4,6}[A-Za-z]?)(?:\.(?:TW|TWO))?[)）]?$/i.exec(text);
    if (nameFirst) {
      const code = nameFirst[2].toUpperCase();
      const explicitName = nameFirst[1].trim();
      const meta = getStockMeta(code);
      return {
        code,
        name: explicitName || meta.name,
        enName: meta.enName,
        sector: meta.sector
      };
    }

    // 格式 3：直接輸入中文股名或關鍵字（如「聯發科」、「元大台灣50」）
    const suggestions = search(text, 12);
    if (Array.isArray(suggestions) && suggestions.length > 0) {
      const lower = text.toLowerCase();
      const best = suggestions.find(item => item.name === text || item.name?.toLowerCase() === lower) || suggestions[0];
      const meta = getStockMeta(best.code);
      return {
        code: best.code,
        name: best.name || meta.name,
        enName: meta.enName,
        sector: best.sector || meta.sector
      };
    }

    return null;
  }

  function updateStockSuggestions(query = '') {
    const datalist = document.getElementById('stock-suggestions-list');
    if (!datalist) return;
    const trimmed = String(query ?? '').trim();
    const suggestions = trimmed
      ? search(trimmed, 12)
      : [...state.watchlist.slice(0, 6).map(item => getStockMeta(item.code)), ...search('00', 6)];
    const seen = new Set();
    const optionsHtml = [];
    for (const item of suggestions || []) {
      if (!item?.code || seen.has(item.code)) continue;
      seen.add(item.code);
      const label = formatStockLabel(item.code, item.name);
      const sector = item.sector ? ` (${item.sector})` : '';
      optionsHtml.push(`<option value="${escapeHtmlAttr(label)}">${escapeHtmlAttr(label + sector)}</option>`);
    }
    datalist.innerHTML = optionsHtml.join('');
  }

  return {
    invalidateSearch,
    isMarketIndex,
    isOfficialTrackedStock,
    isInWatchlist,
    getPresetsMap,
    displayLevel,
    getStockMeta,
    getCurrentStock,
    getIntradayQuoteUrl,
    resolveStockSearchInput,
    updateStockSuggestions
  };
}
