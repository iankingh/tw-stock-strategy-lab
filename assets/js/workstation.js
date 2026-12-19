import * as calendar from '../../shared/trading-calendar.js';
import { forecastClosePath } from '../../shared/forecast-model.js';
import { computeTechnicalIndicators, applyBaselineRule, computePriceDelta, formatPriceDelta, scoreGranvilleRule, summarizeGranvillePoints, GRANVILLE_RULE_ORDER } from '../../shared/indicators.js';
import { parseCSVToJSON } from '../../shared/data-parser.js';
import { direction, isDirection } from '../../shared/daily-model.js';
import { findPremarketRecord } from '../../shared/premarket.js';
import { activeTrackedCodesForDate, resolveTrackingConfig, DEFAULT_TRACKED_STOCKS, normalizeStockEntry, parseTrackedStocksText, serializeStockList, serializeTrackedStocksJSON, escapeCSVCell } from '../../shared/tracked-stocks.js';
import { BUILTIN_STOCK_NAMES, TWSE_OPENAPI_ENDPOINTS, parseFinMindStockInfo, parseTwseStockDayAll, parseStockNamesPayload, resolveStockMeta, searchStockSuggestions } from '../../shared/stock-dict.js';
import { exportStrategyScreenshot } from '../../shared/screenshot-card.js';
import { EXTERNAL_SIGNAL_LINKS, parseTrumpCodeReport, parseTxNightSummary } from '../../shared/external-signals.js';

// ==========================================
// 1. 台灣日期、交易日曆與安全儲存工具
// ==========================================
const FORECAST_SESSIONS = 44;
const CALENDAR_UNAVAILABLE = '證交所日曆涵蓋的交易日不足，暫停產生模擬。';
const STORAGE_KEYS = {
  watchlist: 'tw_strategy_watchlist_v1',
  customNames: 'tw_strategy_custom_names_v1',
  stockDict: 'tw_strategy_finmind_dict_v1'
};
const STOCK_DICT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function getSafeStorage() {
  try {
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

function sanitizeFilenamePart(value) {
  return String(value ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '') || 'stock';
}

function formatStockLabel(code, name) {
  return name && name !== code ? `${code} ${name}` : String(code ?? '');
}

function formatStockFilePrefix(code, name) {
  const safeCode = sanitizeFilenamePart(code);
  const safeName = name && name !== code ? sanitizeFilenamePart(name) : '';
  return safeName && safeName !== safeCode ? `${safeCode}_${safeName}` : safeCode;
}

function safeNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function queryAll(selector) {
  return typeof document.querySelectorAll === 'function' ? document.querySelectorAll(selector) : [];
}

function todayInTaipei() {
  return calendar.taipeiClock().date;
}

function collectTradingDates(start, count, direction) {
  const dates = [];
  for (let date = start; dates.length < count; date = calendar.shiftDate(date, direction)) {
    const isOpen = calendar.isTradingDate(date);
    if (isOpen === null) return [];
    if (isOpen) dates.push(date.replaceAll('-', '/'));
  }
  return dates;
}

function futureTradingDates(latestDate) {
  const today = todayInTaipei();
  const latest = latestDate?.replaceAll('/', '-');
  const start = !latest
    ? calendar.shiftDate(today, 1)
    : latest < today
      ? today
      : calendar.shiftDate(latest, 1);
  return collectTradingDates(start, FORECAST_SESSIONS, 1);
}

// ==========================================
// 2. 葛蘭碧八大買賣點與預設台股資料庫
// ==========================================
const GRANVILLE_RULES_INFO = {
  B1: {
    id: 'B1',
    type: 'BUY',
    name: '買點 1 (B1)：突破走平/翻揚均線',
    shortLabel: 'B1 突破買點',
    granvilleDesc: '均線從下降逐漸走平並開始翻揚，股價從均線下方帶量突破均線之上，為長線多頭趨勢起點。',
    paTrigger: '等待收盤出現「帶量長紅突破K線」或「看漲吞噬」再進場。'
  },
  B2: {
    id: 'B2',
    type: 'BUY',
    name: '買點 2 (B2)：回測上揚均線不破',
    shortLabel: 'B2 回測買點',
    granvilleDesc: '股價位於上揚均線之上，拉回時在均線附近獲得支撐，隨後再度上漲。',
    paTrigger: '切勿直接掛單接刀！等待均線處收出「長下影線錘頭線 (Hammer)」再扣板機。'
  },
  B3: {
    id: 'B3',
    type: 'BUY',
    name: '買點 3 (B3)：假跌破上揚均線 (洗盤)',
    shortLabel: 'B3 假跌破買點',
    granvilleDesc: '股價急跌短暫跌破依然維持上揚趨勢的均線，但隨即強勢站回均線之上，屬於主力誘空洗盤。',
    paTrigger: '跌破後 1~3 日內出現「破底翻長紅K」或「晨星」強勢站回均線。'
  },
  B4: {
    id: 'B4',
    type: 'BUY',
    name: '買點 4 (B4)：負乖離過大 (搶反彈)',
    shortLabel: 'B4 負乖離搶反彈',
    granvilleDesc: '股價暴跌遠離下彎均線，負乖離率過大且跌出布林通道下軌，隨時會產生向均線靠攏的技術性反彈。',
    paTrigger: '布林下軌外出現「長下影線錘頭線」，屬於逆勢短線單，反彈至均線即獲利。'
  },
  S1: {
    id: 'S1',
    type: 'SELL',
    name: '賣點 1 (S1)：跌破走平/下彎均線',
    shortLabel: 'S1 跌破賣點',
    granvilleDesc: '均線在高檔從上升逐漸走平並開始下彎，股價從均線上方帶量跌破均線，代表多頭結束、空頭趨勢確立。',
    paTrigger: '長黑K棒實體貫穿均線（斷頭鍘刀）或高檔「看跌吞噬」，果斷離場。'
  },
  S2: {
    id: 'S2',
    type: 'SELL',
    name: '賣點 2 (S2)：反彈受阻下彎均線',
    shortLabel: 'S2 反彈受阻賣點',
    granvilleDesc: '股價位於下彎均線之下，跌深反彈至均線附近無法突破再度回落，為空頭市場典型的「逃命波」。',
    paTrigger: '觸碰下彎均線時收出「流星線 (長上影線)」或「墓碑線」。'
  },
  S3: {
    id: 'S3',
    type: 'SELL',
    name: '賣點 3 (S3)：假突破下彎均線 (誘多)',
    shortLabel: 'S3 假突破賣點',
    granvilleDesc: '股價短暫突破仍在下彎的均線，但因均線助跌力道強勁，隨即又跌回均線之下，屬於空頭誘多陷阱。',
    paTrigger: '突破隔日立刻出現「烏雲罩頂」或「長黑吞噬」跌回均線之下。'
  },
  S4: {
    id: 'S4',
    type: 'SELL',
    name: '賣點 4 (S4)：正乖離過大 (短線過熱)',
    shortLabel: 'S4 正乖離過大',
    granvilleDesc: '股價連續急漲遠離上揚的均線，正乖離率過大且衝出布林上軌，隨時面臨獲利回吐拉回修正。',
    paTrigger: '高檔出現「流星線」或「十字變盤線」，持有者分批獲利了結，空手者嚴禁追高。'
  }
};

const initialTrackedEntries = DEFAULT_TRACKED_STOCKS.map(entry => normalizeStockEntry(entry));
const STOCK_PRESETS = Object.fromEntries(initialTrackedEntries.map(entry => [entry.code, entry]));

function trackingDateForWatchlist() {
  const { date, hour } = calendar.taipeiClock();
  let day = hour >= 17 ? calendar.shiftDate(date, 1) : date;
  while (!(calendar.isTradingDate(day) ?? calendar.isWeekday(day))) day = calendar.shiftDate(day, 1);
  return day;
}

function officialStockEntries(entries) {
  const active = new Set(activeTrackedCodesForDate(entries, trackingDateForWatchlist(), null));
  return entries.filter(entry => active.has(entry.code));
}

// ==========================================
// 3. 全域應用程式狀態 (State)
// ==========================================
const state = {
  selectedStockCode: 'TAIEX',
  stockNames: {},
  dynamicStockDict: {},
  finMindDictSavedAt: 0,
  stockDictLoading: false,
  staticNamesLoaded: false,
  twseLatestQuotes: {},
  twseSnapshotLoaded: false,
  officialStocks: initialTrackedEntries.map(entry => ({ ...entry })),
  officialCodeSet: new Set(['TAIEX', ...officialStockEntries(initialTrackedEntries).map(e => e.code)]),
  watchlist: officialStockEntries(initialTrackedEntries).map(entry => ({ ...entry })),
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
  chartData: [],
  currentBarIndex: 55
};

const chartPadLeft = 16;
const chartPadRight = 68;
const indexChartPadRight = 76;

function getChartPadRight() {
  return isMarketIndex() ? indexChartPadRight : chartPadRight;
}

// 台股慣例為紅漲綠跌。
const colors = {
  up: '#ef4444',
  upBg: 'rgba(239, 68, 68, 0.16)',
  upBorder: '#f87171',
  down: '#10b981',
  downBg: 'rgba(16, 185, 129, 0.16)',
  downBorder: '#34d399',
  ma20: '#f59e0b',
  ma60: '#38bdf8',
  bbBand: '#60a5fa'
};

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

initPersistedState();

function isMarketIndex() {
  return state.selectedStockCode === 'TAIEX';
}

function isOfficialTrackedStock(code = state.selectedStockCode) {
  return state.officialCodeSet.has(code);
}

function isInWatchlist(code = state.selectedStockCode) {
  return code === 'TAIEX' || state.watchlist.some(item => item.code === code && item.enabled !== false);
}

function getPresetsMap() {
  const map = { ...STOCK_PRESETS };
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
  const suggestions = searchStockSuggestions(text, {
    customNames: state.stockNames,
    presets: getPresetsMap(),
    dynamicDict: state.dynamicStockDict,
    limit: 12
  });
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
    ? searchStockSuggestions(trimmed, {
        customNames: state.stockNames,
        presets: getPresetsMap(),
        dynamicDict: state.dynamicStockDict,
        limit: 12
      })
    : [
        ...state.watchlist.slice(0, 6).map(item => getStockMeta(item.code)),
        ...searchStockSuggestions('00', {
          customNames: state.stockNames,
          presets: getPresetsMap(),
          dynamicDict: state.dynamicStockDict,
          limit: 6
        })
      ];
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

function escapeHtmlAttr(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

// ==========================================
// 3b. 觀察清單設定載入、管理與 FinMind 全表快取
// ==========================================
async function loadTrackedStocksConfig() {
  if (typeof fetch !== 'function') return state.officialStocks;
  try {
    const readConfig = async path => {
      const response = await fetch(path, { cache: 'no-cache' });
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
    const entries = officialStockEntries(config.stocks);
    state.officialCodeSet = new Set(entries.map(entry => entry.code));
    if (config.taiex.enabled) state.officialCodeSet.add('TAIEX');
    for (const entry of config.stocks) STOCK_PRESETS[entry.code] = { ...entry };
    if (!state.hasCustomWatchlist) state.watchlist = entries.map(entry => ({ ...entry }));
    refreshWatchlistUI();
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
      storageSet(STORAGE_KEYS.stockDict, JSON.stringify({
        savedAt: now,
        finMindSavedAt: state.finMindDictSavedAt || 0,
        dict: state.dynamicStockDict
      }));
    }
    renderPresetButtons();
    renderWatchlistModal();
    renderSummaryBanner();
    renderMainChartSVG();
    updateStockSuggestions(document.getElementById('custom-stock-input')?.value ?? '');
    updateWatchlistCodePreview();
  }
  return updated > 0;
}

async function loadStaticStockNames() {
  if (typeof fetch !== 'function' || typeof parseStockNamesPayload !== 'function') return state.dynamicStockDict;
  try {
    const response = await fetch('./data/tw-stock-names.json', { cache: 'no-cache' });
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
        renderPresetButtons();
        renderWatchlistModal();
        renderSummaryBanner();
        renderMainChartSVG();
        updateStockSuggestions(document.getElementById('custom-stock-input')?.value ?? '');
        updateWatchlistCodePreview();
      }
    }
  } catch {}
  return state.dynamicStockDict;
}

async function loadTwseOpenApiSnapshot() {
  if (typeof fetch !== 'function' || typeof parseTwseStockDayAll !== 'function') return null;
  const endpoint = TWSE_OPENAPI_ENDPOINTS?.stockDayAll || 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL';
  try {
    const response = await fetch(endpoint, {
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
    if (state.chartMode === 'FULL_CYCLE') {
      rebuildAndRenderAll();
    } else {
      renderSummaryBanner();
    }
    return parsed;
  } catch {
    return null;
  }
}

async function loadFinMindStockDict() {
  if (state.stockDictLoading || typeof fetch !== 'function') return state.dynamicStockDict;
  const cachedRaw = storageGet(STORAGE_KEYS.stockDict);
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
    const response = await fetch(`https://api.finmindtrade.com/api/v4/data?${params}`, {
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

function persistWatchlist() {
  state.hasCustomWatchlist = true;
  storageSet(STORAGE_KEYS.watchlist, serializeTrackedStocksJSON(state.watchlist));
  storageSet(STORAGE_KEYS.customNames, JSON.stringify(state.stockNames));
}

function refreshWatchlistUI({ keepRows = false, forceModal = false } = {}) {
  renderPresetButtons();
  if (!keepRows) renderWatchlistModal({ force: forceModal });
  renderSummaryBanner();
  renderPremarketSummary();
  updateStockSuggestions();
}

function addWatchlistStock(rawCodeOrName, customName = '') {
  const resolved = resolveStockSearchInput(rawCodeOrName);
  if (!resolved) {
    return { ok: false, message: '請輸入有效的台股代號或中文股名（如 2454、聯發科、0050）。' };
  }
  if (resolved.code === 'TAIEX') {
    return { ok: false, message: '大盤（TAIEX）已固定保留於導覽列首項。' };
  }
  const trimmedCustom = String(customName ?? '').trim();
  const finalName = trimmedCustom || resolved.name || resolved.code;
  if (finalName && finalName !== resolved.code) {
    state.stockNames[resolved.code] = finalName;
  }

  const existing = state.watchlist.find(item => item.code === resolved.code);
  if (existing) {
    existing.name = finalName;
    existing.enabled = true;
    persistWatchlist();
    refreshWatchlistUI();
    return { ok: true, code: resolved.code, name: finalName, updated: true };
  }

  const preset = STOCK_PRESETS[resolved.code];
  let entry;
  try {
    entry = normalizeStockEntry({
      code: resolved.code,
      name: finalName,
      enName: resolved.enName || preset?.enName || '',
      sector: resolved.sector || preset?.sector || '自選觀測標的',
      startDate: preset?.startDate || todayInTaipei(),
      enabled: true,
      basePrice: preset?.basePrice ?? null,
      peakPrice: preset?.peakPrice ?? null,
      dipPrice: preset?.dipPrice ?? null
    });
  } catch {
    return { ok: false, message: `代號 ${resolved.code} 格式暫不支援加入觀察清單。` };
  }
  state.watchlist.push(entry);
  persistWatchlist();
  refreshWatchlistUI();
  return { ok: true, code: resolved.code, name: finalName, updated: false };
}

function updateWatchlistStockName(code, newName) {
  const target = state.watchlist.find(item => item.code === code);
  const trimmed = String(newName ?? '').trim();
  if (trimmed) {
    state.stockNames[code] = trimmed;
    if (target) target.name = trimmed;
  } else {
    delete state.stockNames[code];
    if (target) target.name = '';
    const fallback = getStockMeta(code).name;
    if (target) target.name = fallback;
  }
  persistWatchlist();
  // 改名時不能移除正在接收下一次點擊或 Tab 焦點的列。
  refreshWatchlistUI({ keepRows: true });
  renderMainChartSVG();
}

function moveWatchlistStock(code, step) {
  const idx = state.watchlist.findIndex(item => item.code === code);
  const nextIdx = idx + step;
  if (idx === -1 || nextIdx < 0 || nextIdx >= state.watchlist.length) return false;
  const [moved] = state.watchlist.splice(idx, 1);
  state.watchlist.splice(nextIdx, 0, moved);
  persistWatchlist();
  refreshWatchlistUI({ forceModal: true });
  return true;
}

function removeWatchlistStock(code) {
  const before = state.watchlist.length;
  state.watchlist = state.watchlist.filter(item => item.code !== code);
  if (state.watchlist.length === before) return false;
  persistWatchlist();
  refreshWatchlistUI({ forceModal: true });
  return true;
}

function parseWatchlistImport(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return { ok: false, message: '請提供 CSV 或 JSON 觀察清單內容。' };
  let parsed = [];
  try {
    parsed = parseTrackedStocksText(raw).filter(item => item.code !== 'TAIEX');
  } catch {
    return { ok: false, message: '解析失敗，請檢查 CSV 表頭或 JSON 語法是否正確。' };
  }
  if (!parsed.length) {
    return { ok: false, message: '未找到有效的股票代號，請確認格式（例如：2454,聯發科）。' };
  }
  return { ok: true, entries: parsed };
}

function applyWatchlistImport(entries, mode = 'merge') {
  const keep = mode === 'merge' ? state.watchlist : [];
  const existing = new Set(keep.map(item => item.code));
  const additions = entries.filter(item => !existing.has(item.code)).map(entry => {
    const name = entry.name && entry.name !== entry.code ? entry.name : getStockMeta(entry.code).name;
    if (name && name !== entry.code) state.stockNames[entry.code] = name;
    return { ...entry, name };
  });
  state.watchlist = [...keep, ...additions];
  persistWatchlist();
  refreshWatchlistUI();
  return state.watchlist.length;
}

let importRequest = 0;
let importPreview = null;

function previewWatchlistImport(text, source) {
  const result = parseWatchlistImport(text);
  if (!result.ok) return setWatchlistFeedback(result.message);
  const existing = new Set(state.watchlist.map(item => item.code));
  const added = result.entries.filter(item => !existing.has(item.code)).length;
  importPreview = { entries: result.entries, source };
  document.getElementById('import-count').textContent =
    `目前 ${existing.size} 檔，匯入 ${result.entries.length} 檔。合併將新增 ${added} 檔，共 ${existing.size + added} 檔。`;
  document.getElementById('import-preview').showModal();
}

function finishWatchlistImport(mode) {
  if (!importPreview) return;
  const { entries, source } = importPreview;
  if (mode === 'replace' && !window.confirm(`確定用這 ${entries.length} 檔取代目前的個人清單？原有排序及名稱將被覆蓋。`)) return;
  document.getElementById('import-preview').close();
  importPreview = null;
  if (mode === 'cancel') return;
  const count = applyWatchlistImport(entries, mode);
  if (source === 'text') document.getElementById('watchlist-import-textarea').value = '';
  setWatchlistFeedback(`已${mode === 'merge' ? '合併' : '取代'}清單，目前共 ${count} 檔。`);
}

function exportWatchlistFile(format) {
  const isCsv = format === 'csv';
  const presets = getPresetsMap();
  const entries = state.watchlist.filter(item => item.enabled !== false)
    .map(item => ({ code: item.code, name: getStockMeta(item.code, presets).name }));
  const body = (isCsv ? '\uFEFF' : '') + serializeStockList(entries, format);
  const mime = isCsv ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
  const filename = isCsv ? 'tracked-stocks.csv' : 'tracked-stocks.json';
  triggerBlobDownload(new Blob([body], { type: mime }), filename);
  showToast(`已匯出觀察清單（${filename}）！`);
}

function resetWatchlistToDefault() {
  state.hasCustomWatchlist = false;
  state.stockNames = {};
  storageRemove(STORAGE_KEYS.watchlist);
  storageRemove(STORAGE_KEYS.customNames);
  state.watchlist = officialStockEntries(state.officialStocks).map(entry => ({ ...entry }));
  refreshWatchlistUI();
  renderMainChartSVG();
}

function setWatchlistFeedback(message) {
  const el = document.getElementById('watchlist-feedback');
  if (!el) return;
  el.hidden = !message;
  el.textContent = message || '';
}

function updateWatchlistCodePreview(rawInput) {
  const codeInput = document.getElementById('watchlist-add-code');
  const nameInput = document.getElementById('watchlist-add-name');
  const previewEl = document.getElementById('watchlist-code-preview');
  const query = rawInput !== undefined ? String(rawInput) : String(codeInput?.value ?? '');
  const trimmed = query.trim();
  if (!trimmed) {
    if (nameInput) nameInput.placeholder = '自訂中文名稱（選填）';
    if (previewEl) {
      previewEl.hidden = true;
      previewEl.textContent = '';
    }
    return;
  }
  const resolved = resolveStockSearchInput(trimmed);
  if (resolved && resolved.code !== 'TAIEX' && resolved.name && resolved.name !== resolved.code) {
    if (nameInput) nameInput.placeholder = `自動帶入：${resolved.name}`;
    if (previewEl) {
      previewEl.hidden = false;
      const sectorTag = resolved.sector && resolved.sector !== '台股觀測標的' ? ` · ${resolved.sector}` : '';
      previewEl.textContent = `對應中文股名：${resolved.code} ${resolved.name}${sectorTag}`;
    }
  } else if (resolved && resolved.code === 'TAIEX') {
    if (nameInput) nameInput.placeholder = '大盤已固定保留於首項';
    if (previewEl) {
      previewEl.hidden = false;
      previewEl.textContent = '台灣加權指數（TAIEX）已固定列於導覽列首顆按鈕。';
    }
  } else {
    if (nameInput) nameInput.placeholder = '請輸入自訂中文名稱';
    if (previewEl) {
      previewEl.hidden = false;
      previewEl.textContent = resolved?.code
        ? `代號 ${resolved.code}：尚未查得內建中文名稱，可於右側輸入自訂股名`
        : '尚未匹配到對應代號或中文股名';
    }
  }
}

function openWatchlistModal() {
  const modal = document.getElementById('watchlist-modal');
  if (!modal) return;
  setWatchlistFeedback('');
  updateWatchlistCodePreview();
  modal.hidden = false;
  modal.showModal?.();
  renderWatchlistModal({ force: true });
  document.getElementById('watchlist-add-code')?.focus?.();
}

function closeWatchlistModal() {
  const preview = document.getElementById('import-preview');
  if (preview?.open) preview.close?.();
  importPreview = null;
  const modal = document.getElementById('watchlist-modal');
  if (!modal || modal.hidden) return;
  modal.close?.();
  modal.hidden = true;
  importRequest++;
  document.getElementById('open-watchlist-btn')?.focus?.();
}

function renderWatchlistModal({ force = false } = {}) {
  const listEl = document.getElementById('watchlist-items-list');
  if (!listEl) return;
  const modal = document.getElementById('watchlist-modal');
  if (!force) {
    if (modal && (modal.hidden === true || modal.open === false)) return;
    const activeEl = document.activeElement;
    if (activeEl && listEl.contains?.(activeEl)) return;
  }
  if (!state.watchlist.length) {
    listEl.innerHTML = '<p class="rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-xs text-slate-400">目前個人自選清單為空（導覽列仍顯示大盤與預設排程標的）。可於上方新增自選股票，或點選「重設回預設清單」。</p>';
    return;
  }
  const presets = getPresetsMap();
  listEl.innerHTML = state.watchlist
    .map((item, idx) => {
      const displayName = getStockMeta(item.code, presets).name;
      const officialBadge = state.officialCodeSet.has(item.code)
        ? '<span class="shrink-0 whitespace-nowrap rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300">預設排程</span>'
        : '<span class="shrink-0 whitespace-nowrap rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">自選</span>';
      return `
        <div class="flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-xs md:flex-row md:items-center md:px-3">
          <div class="flex min-w-0 flex-1 items-center gap-2">
            <button type="button" data-stock="${escapeHtmlAttr(item.code)}"
              class="shrink-0 rounded bg-slate-800 px-2 py-1 font-mono font-bold text-amber-300 hover:bg-slate-700">${escapeHtmlAttr(item.code)}</button>
            <input type="text" value="${escapeHtmlAttr(displayName)}" data-watchlist-name="${escapeHtmlAttr(item.code)}"
              aria-label="${escapeHtmlAttr(item.code)} 中文名稱"
              class="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100" />
            ${officialBadge}
          </div>
          <div class="flex items-center justify-end gap-2">
            <button type="button" data-watchlist-move="-1" data-watchlist-code="${escapeHtmlAttr(item.code)}"
              ${idx === 0 ? 'disabled' : ''} aria-label="上移 ${escapeHtmlAttr(item.code)}" class="chart-button min-w-11 px-2 text-xs">↑</button>
            <button type="button" data-watchlist-move="1" data-watchlist-code="${escapeHtmlAttr(item.code)}"
              ${idx === state.watchlist.length - 1 ? 'disabled' : ''} aria-label="下移 ${escapeHtmlAttr(item.code)}" class="chart-button min-w-11 px-2 text-xs">↓</button>
            <button type="button" data-watchlist-remove="${escapeHtmlAttr(item.code)}"
              aria-label="刪除 ${escapeHtmlAttr(item.code)}" class="chart-button border-rose-500/40 px-2 text-xs text-rose-300 hover:bg-rose-500/15">刪除</button>
          </div>
        </div>
      `;
    })
    .join('');
}

// ==========================================
// 4. K 線形態偵測與技術指標 + 未來 2 個月預測演算法
// ==========================================
function enrichCandlesWithIndicatorsAndForecast(rawCandles, maPeriod, bbStdMult, manualPrice, index = false) {
  const futureDates = rawCandles.length >= maPeriod ? futureTradingDates(rawCandles.at(-1).date) : [];
  const forecastCount = futureDates.length;
  const historyBars = rawCandles.map((c, idx) => ({
    index: idx,
    date: c.date,
    open: Number(c.open.toFixed(2)),
    high: Number(c.high.toFixed(2)),
    low: Number(c.low.toFixed(2)),
    close: Number(c.close.toFixed(2)),
    volume: c.volume,
    rule: null,
    paPattern: null,
    divergence: null,
    source: index ? 'twse' : (c.isTwseOpenApi ? 'twse' : 'finmind'),
    isTwseOpenApi: Boolean(c.isTwseOpenApi),
    twseChange: safeNumber(c.twseChange),
    isCurrent: idx === rawCandles.length - 1,
    isForecast: false
  }));

  const lastBar = historyBars[historyBars.length - 1];
  if (manualPrice !== undefined) {
    lastBar.close = manualPrice;
    lastBar.high = Math.max(lastBar.high, manualPrice);
    lastBar.low = Math.min(lastBar.low, manualPrice);
    lastBar.source = 'manual';
  }
  const forecastBars = [];
  const forecastCloses = forecastCount ? forecastClosePath(
    historyBars.map((bar) => bar.close), forecastCount, maPeriod
  ) : [];

  for (let f = 1; f <= forecastCount; f++) {
    const dateStr = futureDates[f - 1];
    let rule = null;
    let paPattern = null;

    if (f === 11) {
      rule = 'B2';
      paPattern = '預設情境點 B2（回測均線示意）';
    } else if (f === 31) {
      rule = 'B3';
      paPattern = '預設情境點 B3（回測支撐示意）';
    } else if (f === 41) {
      rule = 'S4';
      paPattern = '預設情境點 S4（正乖離示意）';
    }

    const prevClose = f === 1 ? lastBar.close : forecastBars[f - 2].close;
    const close = forecastCloses[f - 1];
    const span = close * 0.014;
    let open = Number(((prevClose + close) / 2 + (f % 2 === 0 ? -span * 0.28 : span * 0.28)).toFixed(2));
    let high = Number((Math.max(open, close) + span * 0.75).toFixed(2));
    let low = Number((Math.min(open, close) - span * 0.75).toFixed(2));

    if (rule === 'B2' || rule === 'B3') {
      open = Number((close - close * 0.008).toFixed(2));
      low = Number((open - close * 0.03).toFixed(2));
      high = Number((close + close * 0.004).toFixed(2));
    } else if (rule === 'S4') {
      open = Number((close - close * 0.006).toFixed(2));
      high = Number((close + close * 0.03).toFixed(2));
      low = Number((open - close * 0.005).toFixed(2));
    }

    forecastBars.push({
      index: historyBars.length + f - 1,
      date: dateStr,
      open,
      high,
      low,
      close,
      volume: Math.round((lastBar.volume || 45000) * (f <= 11 ? 0.75 : 1.18)),
      rule,
      paPattern,
      divergence: null,
      source: 'forecast',
      isPresetScenario: rule !== null,
      isCurrent: false,
      isForecast: true
    });
  }

  const allBars = [...historyBars, ...forecastBars];
  computeTechnicalIndicators(allBars, maPeriod, bbStdMult);

  if (historyBars.length === 1 && historyBars[0].isTwseOpenApi && Number.isFinite(historyBars[0].twseChange)) {
    const firstBar = allBars[0];
    const delta = computePriceDelta(firstBar.close, firstBar.close - historyBars[0].twseChange);
    if (delta.change !== null && delta.changePct !== null) {
      firstBar.change = delta.change;
      firstBar.changePct = delta.changePct;
    }
  }

  applyBaselineRule(allBars[historyBars.length - 1]);
  return allBars.slice(Math.max(0, historyBars.length - 56)).map((bar, index) => ({ ...bar, index }));
}

function generateDemoDataset(code, maPeriod, bbStdMult, manualPrice) {
  const seedPrice = ((parseInt(code, 10) || 2330) % 85) + 18;
  const realClose = latestCloseForStock(todayInTaipei(), code)?.price ?? null;
  const presetCandidate = getPresetsMap()[code];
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
  const pastDates = collectTradingDates(todayInTaipei(), historyCount + warmupCount, -1).reverse();
  if (!pastDates.length) return [];
  const allDates = [...pastDates, ...futureTradingDates()];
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

// ==========================================
// 5. 取得並驗證歷史日 K 與外部風向參考
// ==========================================
async function loadIndexBars() {
  const response = await fetch('data/taiex.json', { cache: 'no-cache', signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('無法載入證交所日 K：HTTP ' + response.status);
  return response.json();
}

async function loadStockBars(params) {
  const response = await fetch(`https://api.finmindtrade.com/api/v4/data?${params}`, {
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
      await loadTwseOpenApiSnapshot();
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

async function loadExternalSignals() {
  if (typeof fetch !== 'function') return;
  const timeoutSignal = () => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined);

  state.externalSignals.trumpStatus = 'loading';
  state.externalSignals.txStatus = 'loading';
  renderExternalSignalsPanel();

  const trumpTask = (async () => {
    try {
      const res = await fetch(EXTERNAL_SIGNAL_LINKS.trumpCodeReportJson, { signal: timeoutSignal() });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const parsed = parseTrumpCodeReport(json);
      state.externalSignals.trump = parsed;
      state.externalSignals.trumpStatus = parsed ? 'ready' : 'unavailable';
    } catch {
      state.externalSignals.trumpStatus = 'unavailable';
    }
    renderExternalSignalsPanel();
  })();

  const txTask = (async () => {
    try {
      let summary = null;
      try {
        const res = await fetch(EXTERNAL_SIGNAL_LINKS.taifexOpenApi, { signal: timeoutSignal() });
        if (res.ok) {
          summary = parseTxNightSummary(await res.json());
        }
      } catch {}

      if (!summary || !Number.isFinite(summary.close)) {
        const startDate = calendar.shiftDate(todayInTaipei(), -10);
        const params = new URLSearchParams({ dataset: 'TaiwanFuturesDaily', data_id: 'TX', start_date: startDate });
        const fmRes = await fetch(`https://api.finmindtrade.com/api/v4/data?${params}`, { signal: timeoutSignal() });
        if (fmRes.ok) {
          const fmPayload = await fmRes.json();
          summary = parseTxNightSummary(fmPayload?.data ?? fmPayload);
        }
      }

      if (summary && Number.isFinite(summary.close)) {
        state.externalSignals.txNight = summary;
        state.externalSignals.txStatus = 'ready';
      } else {
        state.externalSignals.txStatus = 'unavailable';
      }
    } catch {
      state.externalSignals.txStatus = 'unavailable';
    }
    renderExternalSignalsPanel();
  })();

  await Promise.allSettled([trumpTask, txTask]);
}

function getIncidentMonths(baseDate = todayInTaipei()) {
  const currentMonth = String(baseDate ?? '').slice(0, 7) || '2026-12';
  const months = [];
  let cursor = currentMonth + '-01';
  for (let i = 0; i < 36; i++) {
    const ym = cursor.slice(0, 7);
    if (!months.includes(ym)) months.push(ym);
    if (ym <= '2026-11') break;
    cursor = calendar.shiftDate(ym + '-01', -1).slice(0, 7) + '-01';
  }
  if (!months.includes('2026-11')) months.push('2026-11');
  return months;
}

function formatIncidentCellHtml(rawCell) {
  const escaped = escapeHtmlAttr(rawCell);
  return escaped.replace(
    /\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer" class="text-sky-300 underline hover:text-sky-200">$1 ↗</a>'
  );
}

function parseIncidentsMarkdown(markdown) {
  const lines = String(markdown ?? '').split(/\r?\n/);
  let title = '';
  let note = '';
  let headers = [];
  const rows = [];

  for (const rawLine of lines) {
    const cleaned = rawLine.replace(/<!--[\s\S]*?-->/g, '').trim();
    if (!cleaned) continue;
    if (cleaned.startsWith('#')) {
      title = cleaned.replace(/^#+\s*/, '').trim();
      continue;
    }
    if (!cleaned.startsWith('|')) {
      if (!note) note = cleaned;
      continue;
    }
    const cells = cleaned
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map(c => c.trim());
    if (!cells.length || cells.every(c => /^:?-+:?$/.test(c))) continue;
    if (!headers.length) {
      headers = cells;
    } else {
      rows.push(cells);
    }
  }
  rows.sort((a, b) => b[0].localeCompare(a[0]) || (b[3] ?? '').localeCompare(a[3] ?? ''));
  return { title, note, headers, rows };
}

async function loadIncidentsReport(month) {
  const targetMonth = month || state.incidents.month || todayInTaipei().slice(0, 7);
  const reqId = ++state.incidents.requestId;
  state.incidents.month = targetMonth;
  state.incidents.status = 'loading';
  renderIncidentsModal();

  if (typeof fetch !== 'function') {
    state.incidents.status = 'error';
    renderIncidentsModal();
    return;
  }

  try {
    const [mdRes, checkRes] = await Promise.all([
      fetch(`./data/tracking-incidents/${targetMonth}.md`, { cache: 'no-cache' }),
      fetch('./data/tracking-incidents/last-check.json', { cache: 'no-cache' }).catch(() => null)
    ]);
    if (reqId !== state.incidents.requestId) return;
    if (checkRes?.ok) {
      const progress = await checkRes.json().catch(() => null);
      if (reqId !== state.incidents.requestId) return;
      state.incidents.lastCheck = calendar.validDate(progress?.lastCheck) ? progress.lastCheck : '';
    }
    if (mdRes.status === 404) {
      state.incidents.headers = [];
      state.incidents.rows = [];
      state.incidents.status = 'empty';
    } else if (!mdRes.ok) {
      throw new Error(`HTTP ${mdRes.status}`);
    } else {
      const mdText = await mdRes.text();
      if (reqId !== state.incidents.requestId) return;
      const parsed = parseIncidentsMarkdown(mdText);
      state.incidents.title = parsed.title;
      state.incidents.note = parsed.note;
      state.incidents.headers = parsed.headers;
      state.incidents.rows = parsed.rows;
      state.incidents.status = parsed.rows.length ? 'ready' : 'empty';
    }
  } catch {
    if (reqId !== state.incidents.requestId) return;
    state.incidents.status = 'error';
  }
  renderIncidentsModal();
}

function openIncidentsModal(month) {
  const modal = document.getElementById('incidents-modal');
  if (!modal) return Promise.resolve();
  modal.hidden = false;
  modal.showModal?.();
  document.getElementById('close-incidents-btn')?.focus?.();
  return loadIncidentsReport(month || state.incidents.month || todayInTaipei().slice(0, 7));
}

function closeIncidentsModal() {
  const modal = document.getElementById('incidents-modal');
  if (!modal || modal.hidden) return;
  modal.close?.();
  modal.hidden = true;
  document.getElementById('open-incidents-btn')?.focus?.();
}

function renderIncidentsModal() {
  const selectEl = document.getElementById('incidents-month-select');
  const lastCheckEl = document.getElementById('incidents-last-check');
  const statusEl = document.getElementById('incidents-status');
  const tableContainer = document.getElementById('incidents-table-container');
  if (!tableContainer) return;

  const months = getIncidentMonths(todayInTaipei());
  const activeMonth = state.incidents.month || months[0];
  if (!months.includes(activeMonth)) months.unshift(activeMonth);
  if (selectEl) {
    selectEl.innerHTML = months
      .map(m => `<option value="${escapeHtmlAttr(m)}"${m === activeMonth ? ' selected' : ''}>${escapeHtmlAttr(m)}</option>`)
      .join('');
    selectEl.value = activeMonth;
  }
  if (lastCheckEl) {
    lastCheckEl.textContent = state.incidents.lastCheck ? `最近稽核日：${state.incidents.lastCheck}` : '';
  }

  if (state.incidents.status === 'loading') {
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = `載入 ${activeMonth} 排程異常紀錄中…`;
    }
    tableContainer.innerHTML = '';
    return;
  }
  if (state.incidents.status === 'error') {
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = `無法讀取 ${activeMonth} 排程異常紀錄，請稍後再試或點右上角開啟 GitHub 原始目錄。`;
    }
    tableContainer.innerHTML = '';
    return;
  }
  if (state.incidents.status === 'empty' || !state.incidents.rows.length) {
    if (statusEl) statusEl.hidden = true;
    tableContainer.innerHTML = `<p class="p-4 text-center text-slate-400">${escapeHtmlAttr(activeMonth)} 目前尚無排程異常紀錄。</p>`;
    return;
  }

  if (statusEl) statusEl.hidden = true;
  const headers = state.incidents.headers.length
    ? state.incidents.headers
    : ['交易日或執行日', '工作', '狀態', '證據時間', '詳情'];
  const thead = headers
    .map(h => `<th class="whitespace-nowrap border-b border-slate-800 px-3 py-2 text-left font-semibold text-slate-300">${escapeHtmlAttr(h)}</th>`)
    .join('');
  const tbody = state.incidents.rows
    .map(row => {
      const tds = headers.map((_, idx) => {
        const val = row[idx] ?? '';
        if (idx === 2) {
          const badge = val.includes('已齊') || val.includes('已查到工作')
            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
            : val.includes('延遲') || val === '待命取消'
              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              : 'bg-rose-500/15 text-rose-300 border-rose-500/30';
          return `<td class="whitespace-nowrap border-b border-slate-800/70 px-3 py-2"><span class="rounded border px-1.5 py-0.5 text-[11px] font-medium ${badge}">${escapeHtmlAttr(val)}</span></td>`;
        }
        const mono = idx === 0 || idx === 3 ? ' font-mono text-slate-300 whitespace-nowrap' : ' text-slate-200';
        return `<td class="border-b border-slate-800/70 px-3 py-2${mono}">${formatIncidentCellHtml(val)}</td>`;
      }).join('');
      return `<tr class="hover:bg-slate-900/60">${tds}</tr>`;
    })
    .join('');

  tableContainer.innerHTML = `
    <table class="w-full border-collapse text-xs">
      <thead class="bg-slate-900/80">${thead}</thead>
      <tbody>${tbody}</tbody>
    </table>
  `;
}

function renderExternalSignalsPanel() {
  const trumpLink = document.getElementById('trump-code-link');
  if (trumpLink && EXTERNAL_SIGNAL_LINKS?.trumpCode) trumpLink.href = EXTERNAL_SIGNAL_LINKS.trumpCode;
  const txLink = document.getElementById('taifex-night-link');
  if (txLink && EXTERNAL_SIGNAL_LINKS?.taifexNightQuote) txLink.href = EXTERNAL_SIGNAL_LINKS.taifexNightQuote;

  // (a) Trump Code
  const trumpSummaryEl = document.getElementById('trump-code-summary');
  const trumpMetaEl = document.getElementById('trump-code-meta');
  if (trumpSummaryEl && trumpMetaEl) {
    const trump = state.externalSignals.trump;
    const details = document.getElementById('trump-details');
    details.hidden = !trump?.summary;
    document.getElementById('trump-full-summary').textContent = trump?.summary ?? '';
    if (trump && (trump.available || trump.summary || trump.direction)) {
      const dir = trump.direction && trump.direction !== '尚無訊號' ? trump.direction : '';
      trumpSummaryEl.textContent = `${dir || '方向未提供'} · ${trump.signalCount} 筆訊號`;
      const dateStr = trump.date || '';
      const confLabel = trump.confidenceLabel && trump.confidenceLabel !== '—'
        ? trump.confidenceLabel
        : (trump.confidence != null ? String(trump.confidence) : '');
      const confStr = confLabel ? ` · 信心指標 ${confLabel}` : '';
      trumpMetaEl.textContent = `Trump Code · ${dateStr || '日期未提供'}${confStr}`;
    } else if (state.externalSignals.trumpStatus === 'loading') {
      trumpSummaryEl.textContent = '載入公開報表摘要中…';
      trumpMetaEl.textContent = '';
    } else {
      trumpSummaryEl.textContent = '外部公開報表暫無即時摘要，可點右上角開啟公開觀測站檢視。';
      trumpMetaEl.textContent = '來源：trumpcode.washinmura.jp';
    }
  }

  // (b) 台股夜盤 TX 盤後
  const txSummaryEl = document.getElementById('tx-night-summary');
  const txMetaEl = document.getElementById('tx-night-meta');
  if (txSummaryEl && txMetaEl) {
    const tx = state.externalSignals.txNight;
    if (tx && Number.isFinite(tx.close)) {
      const closeFormatted = Number(tx.close).toLocaleString('zh-TW', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
      const deltaFormatted = formatPriceDelta(tx.change, tx.changePct, { isIndex: true });
      txSummaryEl.textContent = deltaFormatted !== '—'
        ? `${tx.contract || 'TX'} 收盤 ${closeFormatted} 點　${deltaFormatted}`
        : `${tx.contract || 'TX'} 收盤 ${closeFormatted} 點`;
      txSummaryEl.style.color = dailyChangeColor(tx.changePct ?? tx.change ?? 0);
      const sessionDate = tx.sessionDate || '';
      const sourceLabel = tx.sourceLabel || '台指期盤後交易時段';
      txMetaEl.textContent = sessionDate && !sourceLabel.includes(sessionDate)
        ? `所屬交易日 ${sessionDate} · ${sourceLabel}`
        : sourceLabel;
    } else if (state.externalSignals.txStatus === 'loading') {
      txSummaryEl.textContent = '載入台指期盤後參考中…';
      txSummaryEl.style.color = '#e2e8f0';
      txMetaEl.textContent = '';
    } else {
      txSummaryEl.textContent = '暫無夜盤收盤資料，可至期交所查看盤後即時行情。';
      txSummaryEl.style.color = '#cbd5e1';
      txMetaEl.textContent = '';
    }
  }
}

// ==========================================
// 6. 介面渲染與 SVG 圖表繪製核心
// ==========================================
function rebuildAndRenderAll() {
  const code = state.selectedStockCode;
  const history = state.liveCandlesMap[code];
  const manualPrice = state.manualPrices[state.chartMode][code];
  if (state.chartMode === 'FULL_CYCLE') {
    state.chartData = generateDemoDataset(code, state.maPeriod, state.bbStd, manualPrice);
  } else {
    state.chartData = history?.length
      ? enrichCandlesWithIndicatorsAndForecast(isMarketIndex() ? history.slice(-200) : history, state.maPeriod, state.bbStd, manualPrice, isMarketIndex())
      : [];
  }
  state.currentBarIndex = state.chartData.findIndex((bar) => bar.isCurrent);
  const hasData = state.currentBarIndex !== -1;
  document.getElementById('manual-price-details').hidden = !hasData;
  document.getElementById('mobile-market-home').hidden = isMarketIndex();
  for (const button of queryAll('[data-download], [data-screenshot]')) {
    button.disabled = !hasData;
  }

  renderPresetButtons();
  renderModeButtons();
  renderRuleJumpButtons();
  renderSummaryBanner();
  document.getElementById('intraday-quote-link').hidden = state.chartMode === 'FULL_CYCLE';
  renderPremarketSummary();
  renderExternalSignalsPanel();
  renderFilterButtons();
  renderChartDataSource();
  if (!state.chartData.some(bar => bar.date === state.selectedBarDate)) state.selectedBarDate = null;
  renderScenarioCards();
  renderBottomMatrix();
  renderChartSelection();
}

function renderChartDataSource() {
  const baseCandle = state.chartData[state.currentBarIndex];
  const isDemo = state.chartMode === 'FULL_CYCLE';
  const lastDate = state.liveCandlesMap[state.selectedStockCode]?.at(-1)?.date;
  const cached = state.quoteStatus === 'error' || state.quoteStatus === 'not-found';
  const provider = isMarketIndex()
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

  const unitLabel = isMarketIndex() ? '（點）' : '';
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
  return formatPriceDelta(delta.change, delta.changePct, { isIndex: isMarketIndex() });
}

function renderPresetButtons() {
  const container = document.getElementById('preset-buttons-container');
  if (!container) return;
  const presets = getPresetsMap();
  const visible = state.watchlist.filter(item => item.enabled !== false);
  const visibleCodes = new Set(visible.map(item => item.code));
  const official = state.officialStocks.filter(item => state.officialCodeSet.has(item.code) && !visibleCodes.has(item.code));
  const items = [
    { code: 'TAIEX', name: '大盤' },
    ...[...visible, ...official].map(item => ({
      code: item.code,
      name: getStockMeta(item.code, presets).name
    }))
  ];
  container.innerHTML = items
    .map((st) => {
      const isSelected = state.selectedStockCode === st.code;
      const label = st.code === 'TAIEX'
        ? '大盤'
        : (st.name && st.name !== st.code ? `${st.code} ${st.name}` : st.code);
      return `<button type="button"
        aria-pressed="${isSelected}" data-stock="${escapeHtmlAttr(st.code)}"
        class="px-2.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
          isSelected ? 'bg-amber-500 text-slate-950 shadow' : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
        }"
      >${escapeHtmlAttr(label)}</button>`;
    })
    .join('');
}

function renderRuleJumpButtons() {
  const container = document.getElementById('rule-jump-buttons');
  if (!container) return;
  const order = Array.isArray(GRANVILLE_RULE_ORDER) ? GRANVILLE_RULE_ORDER : ['B1', 'B2', 'B3', 'B4', 'S1', 'S2', 'S3', 'S4'];
  container.innerHTML = order.map(ruleId => {
    const info = GRANVILLE_RULES_INFO[ruleId];
    const color = info.type === 'BUY' ? colors.upBorder : colors.downBorder;
    return `<button type="button" data-rule-jump="${ruleId}" aria-pressed="false" class="chart-button text-xs font-semibold" style="color:${color}">
      ${info.shortLabel}
    </button>`;
  }).join('');
}

function formatIndicator(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

function formatPercent(value) {
  return Number.isFinite(value) ? `${value > 0 ? '+' : ''}${formatIndicator(value)}%` : '—';
}

function dailyChangeColor(changePct) {
  return changePct > 0 ? colors.up : changePct < 0 ? colors.down : '#e2e8f0';
}

function findRecordedClose(rows, today, code) {
  let latest = null;
  for (const row of rows) {
    const price = Number(row.actual_close);
    if (row.stock_id !== code || !/^\d{4}-\d{2}-\d{2}$/.test(row.trade_date) || row.trade_date > today ||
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
  const last = history.findLast(bar => bar.date.replaceAll('/', '-') <= today);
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
    const quoteDate = twseQuote.date && /^\d{4}-\d{2}-\d{2}$/.test(twseQuote.date) ? twseQuote.date : today;
    if (quoteDate <= today && (!latest || quoteDate > latest.date || (quoteDate === latest.date && latest.change === null))) {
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
    renderPremarketSummary();
  }

  try {
    const month = date.slice(0, 7);
    const cache = new Map();
    const fetchMonth = async monthKey => {
      const response = await fetch(`data/daily-price-tracking/${monthKey}.csv`, {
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
    const close = findRecordedClose(rows, date, code);
    if (close && (!request.close || close.date >= request.close.date)) request.close = close;
    if (!request.close) {
      const previousMonth = calendar.shiftDate(month + '-01', -1).slice(0, 7);
      const previousRows = await fetchRecords(previousMonth).catch(() => []);
      request.close = findRecordedClose(previousRows, date, code);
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
      renderPremarketSummary();
      renderSummaryBanner();
    }
  }
}

function renderPremarketResult(request) {
  const result = document.getElementById('premarket-result');
  result.hidden = !request?.record;
  if (result.hidden) return;
  const { actualClose, previousClose, record } = request;
  const ready = Number.isFinite(actualClose) && actualClose > 0;
  document.getElementById('result-pending').hidden = ready;
  document.getElementById('result-details').hidden = !ready;
  if (!ready) return;

  const error = Math.abs(actualClose - record.price);
  const change = previousClose > 0 ? actualClose - previousClose : null;
  const actualDirection = change === null ? null : direction(change);
  const known = actualDirection && isDirection(record.direction);
  const hit = document.getElementById('result-hit');
  const trend = document.getElementById('result-direction');
  document.getElementById('result-actual').textContent = displayLevel(actualClose, true);
  document.getElementById('result-error').textContent = `${displayLevel(error, true)}（${(error / actualClose * 100).toFixed(2)}%）`;
  trend.textContent = actualDirection ?? '—';
  trend.style.color = dailyChangeColor(change ?? 0);
  hit.textContent = !known ? '方向待核對' : actualDirection === record.direction ? '方向命中' : '方向未命中';
  hit.style.color = !known ? '#cbd5e1' : actualDirection === record.direction ? '#6ee7b7' : '#fcd34d';
}

function renderPremarketSummary() {
  const panel = document.getElementById('premarket-summary');
  panel.hidden = state.chartMode === 'FULL_CYCLE';
  if (panel.hidden) return;
  const request = state.premarket;
  const date = request?.date ?? todayInTaipei();
  const dateLabel = document.getElementById('premarket-date');
  dateLabel.dateTime = date;
  dateLabel.textContent = date;
  const record = request?.record;
  renderPremarketResult(request);
  const status = document.getElementById('premarket-status');
  document.getElementById('premarket-values').hidden = !record;
  status.hidden = Boolean(record);
  if (record) {
    document.getElementById('premarket-price').textContent = displayLevel(record.price, true);
    const delta = request?.delta?.change != null
      ? request.delta
      : computePriceDelta(record.price, safeNumber(request?.previousClose));
    const deltaText = formatPriceDelta(delta.change, delta.changePct, { isIndex: isMarketIndex() });
    const deltaEl = document.getElementById('premarket-delta');
    const deltaWrap = document.getElementById('premarket-delta-wrap');
    if (deltaEl) {
      deltaEl.textContent = deltaText;
      deltaEl.style.color = dailyChangeColor(delta.changePct ?? (record.direction === '漲' ? 1 : record.direction === '跌' ? -1 : 0));
    }
    if (deltaWrap) deltaWrap.hidden = deltaText === '—';

    const direction = document.getElementById('premarket-direction');
    direction.textContent = record.direction;
    direction.style.color = dailyChangeColor(record.direction === '漲' ? 1 : record.direction === '跌' ? -1 : 0);
    const time = document.getElementById('premarket-recorded');
    time.dateTime = `${date}T${record.time}+08:00`;
    time.textContent = `${record.time} 記錄（台灣）`;
  } else {
    const reqStatus = request?.status ?? 'loading';
    if (reqStatus !== 'loading' && reqStatus !== 'closed' && !isOfficialTrackedStock(state.selectedStockCode)) {
      status.textContent = '自選觀測標的（非固定排程發布 CSV；右側預測區顯示即時模型推算）';
      return;
    }
    const messages = {
      loading: '讀取今日盤前紀錄…',
      ready: calendar.taipeiClock().hour >= 9 ? '今日盤前已截止，缺少當日預測' : '今日尚無盤前預測',
      error: '盤前紀錄讀取失敗，請重新整理',
      closed: '今日休市'
    };
    status.textContent = messages[reqStatus];
  }
}

function renderSummaryBanner() {
  const stock = getCurrentStock();
  const base = state.chartData[state.currentBarIndex];
  const hasDistinctName = stock.name && stock.name !== stock.code;
  const title = isMarketIndex() ? '台灣加權指數（TAIEX）' : (hasDistinctName ? `${stock.code} ${stock.name}` : stock.code);
  document.getElementById('mobile-stock-title').textContent = title;

  document.getElementById('stock-sector-badge').textContent = stock.sector;
  document.getElementById('stock-title').textContent = title;
  document.getElementById('stock-en-name').textContent = stock.enName;

  const addBtn = document.getElementById('add-current-stock-btn');
  if (addBtn) {
    const canQuickAdd = !isMarketIndex() && !isInWatchlist(stock.code);
    addBtn.hidden = !canQuickAdd;
    if (canQuickAdd) addBtn.textContent = `＋加入觀察（${formatStockLabel(stock.code, stock.name)}）`;
  }

  const intradayLink = document.getElementById('intraday-quote-link');
  if (intradayLink) {
    intradayLink.href = getIntradayQuoteUrl(stock.code, stock.market);
    intradayLink.textContent = isMarketIndex() ? '大盤盤中行情 ↗' : `盤中行情（${formatStockLabel(stock.code, stock.name)}）↗`;
    intradayLink.title = isMarketIndex()
      ? '另開證交所基本市況報導大盤即時頁'
      : `另開證交所基本市況報導 ${formatStockLabel(stock.code, stock.name)} 五檔即時頁`;
  }

  let latest;
  if (state.chartMode === 'FULL_CYCLE') {
    if (base) {
      const baseDelta = getCandleDelta(base);
      latest = {
        price: base.close,
        date: base.date.replaceAll('/', '-'),
        change: baseDelta.change,
        changePct: baseDelta.changePct ?? base.changePct,
        source: base.isManuallyAdjusted ? '全週期示範 · 已手動校正' : '全週期示範（合成走勢）'
      };
    } else {
      latest = null;
    }
  } else {
    latest = latestCloseForStock(todayInTaipei());
  }

  const priceLabel = state.chartMode === 'FULL_CYCLE' ? '示範基準價' : '最新收盤';
  document.getElementById('today-price-label').textContent = latest ? `${priceLabel}（${latest.date}）` : priceLabel;

  const priceEl = document.getElementById('stock-current-price');
  priceEl.textContent = latest ? displayLevel(latest.price, true) : '—';
  priceEl.style.color = dailyChangeColor(latest?.changePct);

  const changeEl = document.getElementById('stock-price-change');
  if (changeEl) {
    const resolvedDelta = latest?.change != null
      ? { change: latest.change, changePct: latest.changePct }
      : (latest && Number.isFinite(latest.changePct) && latest.changePct > -100
          ? computePriceDelta(latest.price, latest.price / (1 + latest.changePct / 100))
          : { change: null, changePct: null });
    changeEl.textContent = latest
      ? formatPriceDelta(resolvedDelta.change, resolvedDelta.changePct, { isIndex: isMarketIndex() })
      : '—';
    changeEl.style.color = dailyChangeColor(resolvedDelta.changePct ?? latest?.changePct);
  }

  document.getElementById('stock-close-source').textContent = latest?.source ?? '';

  document.getElementById('ma20-label-title').textContent = `生命線 MA${state.maPeriod}`;
  document.getElementById('stock-ma20-val').textContent = displayLevel(base?.ma20);
  document.getElementById('stock-ma60-val').textContent = displayLevel(base?.ma60);
  document.getElementById('stock-ma60-summary').hidden = state.maPeriod === 60;
  document.getElementById('stock-summary-status').textContent = base
    ? `基準日乖離率 ${formatPercent(base.bias20)}`
    : '';
  document.getElementById('stock-strategy-advice').textContent =
    base?.source === 'manual' || base?.isManuallyAdjusted ? '已依校正後的基準價重新計算圖表。' : '';
  document.getElementById('manual-price-input').placeholder = base ? formatIndicator(base.close) : '';
  document.getElementById('legend-ma-period').textContent = `MA${state.maPeriod}`;
  document.getElementById('legend-bb-std').textContent = `${state.bbStd}`;
}

function renderMainChartSVG() {
  const stock = getCurrentStock();
  const chartData = state.chartData;
  const activeCandle = getActiveCandle();
  const currentBarIndex = state.currentBarIndex;

  // 更新圖表頂部 HUD 狀態列
  const hud = document.getElementById('chart-top-hud');
  const svgEl = document.getElementById('main-strategy-svg');
  svgEl.hidden = !activeCandle;
  const expandButton = document.getElementById('chart-expand');
  expandButton.disabled = !activeCandle && expandButton.getAttribute('aria-pressed') !== 'true';
  const navigation = document.getElementById('chart-navigation');
  navigation.hidden = !activeCandle;
  if (activeCandle) {
    const prevBtn = navigation.querySelector?.('[data-day-step="-1"]');
    const nextBtn = navigation.querySelector?.('[data-day-step="1"]');
    if (prevBtn) prevBtn.disabled = activeCandle.index === 0;
    if (nextBtn) nextBtn.disabled = activeCandle.index === chartData.length - 1;
  }
  if (!activeCandle) {
    hud.replaceChildren?.();
    svgEl.replaceChildren?.();
    return;
  }
  const badgeStyle = activeCandle.isForecast
    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
    : 'bg-sky-500/20 text-sky-300 border-sky-500/40';
  const activeDeltaText = formatCandleDelta(activeCandle);

  hud.innerHTML = `
    <div class="flex flex-wrap items-center gap-2.5">
      <span data-stock-heading class="hidden font-sans font-bold text-white text-sm md:inline"></span>
      <span class="px-2.5 py-1 rounded-md bg-amber-500/20 border border-amber-500/50 text-amber-300 font-bold flex items-center gap-1.5 shadow-sm">
        ${activeCandle.dateWithDay || activeCandle.date}
      </span>
      <span class="px-2 py-0.5 rounded border font-sans text-[11px] font-medium ${badgeStyle}">${getCandleSourceLabel(activeCandle)}</span>
      <span>開 <strong class="text-slate-200">${displayLevel(activeCandle.open)}</strong></span>
      <span>高 <strong class="text-slate-200">${displayLevel(activeCandle.high)}</strong></span>
      <span>低 <strong class="text-slate-200">${displayLevel(activeCandle.low)}</strong></span>
      <span>收 <strong style="color:${dailyChangeColor(activeCandle.changePct)}">${displayLevel(activeCandle.close)}</strong> <strong class="font-mono" style="color:${dailyChangeColor(activeCandle.changePct)}">${activeDeltaText}</strong></span>
    </div>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
      ${state.selectedBarDate ? '<span class="text-amber-300">已鎖定日期</span>' : ''}
      ${activeCandle.rule ? `<span class="font-semibold text-slate-100">${GRANVILLE_RULES_INFO[activeCandle.rule].shortLabel}</span>` : ''}
      <span style="color:${colors.ma20}">MA${state.maPeriod}: <strong>${displayLevel(activeCandle.ma20)}</strong></span>
      ${state.maPeriod !== 60 ? `<span style="color:${colors.ma60}">MA60: <strong>${displayLevel(activeCandle.ma60)}</strong></span>` : ''}
      ${state.filters.bollinger ? `<span class="text-blue-400">BB(${state.bbStd}σ): ${activeCandle.bbLower === null ? '—' : `${displayLevel(activeCandle.bbLower)} ～ ${displayLevel(activeCandle.bbUpper)}`}</span>` : ''}
      <span class="text-slate-300">乖離率: <strong class="${Math.abs(activeCandle.bias20) > 5 ? 'text-amber-400' : 'text-slate-200'}">${formatPercent(activeCandle.bias20)}</strong></span>
    </div>
  `;

  const stockHeading = hud.querySelector?.('[data-stock-heading]');
  if (stockHeading) stockHeading.textContent = stock.name && stock.name !== stock.code ? `${stock.code} (${stock.name})` : stock.code;

  // SVG 座標尺寸計算
  const width = Math.max(240, svgEl.clientWidth || 1000);
  const compact = width < 580;
  const expanded = document.getElementById('chart-panel').classList.contains?.('expanded');
  const mainHeight = expanded ? Math.max(260, window.innerHeight - (compact ? 420 : 380)) : compact ? 245 : 355;
  const macdHeight = state.filters.macd ? (compact ? 86 : 116) : 0;
  const bottomAxisHeight = 42;
  const totalHeight = mainHeight + macdHeight + bottomAxisHeight;
  const padLeft = chartPadLeft;
  const padRight = getChartPadRight();
  const padTop = 28;
  const padBottom = 20;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = mainHeight - padTop - padBottom;

  svgEl.setAttribute?.('viewBox', `0 0 ${width} ${totalHeight}`);

  let minPrice = Infinity;
  let maxPrice = -Infinity;
  chartData.forEach((bar) => {
    const prices = [bar.low, bar.high];
    if (state.filters.bollinger) prices.push(bar.bbLower, bar.bbUpper);
    if (state.filters.granville) prices.push(bar.ma20);
    if (state.filters.showMA60) prices.push(bar.ma60);
    const valid = prices.filter(Number.isFinite);
    minPrice = Math.min(minPrice, ...valid);
    maxPrice = Math.max(maxPrice, ...valid);
  });
  const padding = Math.max((maxPrice - minPrice) * 0.13, maxPrice * 0.005, 0.01);
  const yMin = minPrice - padding;
  const yMax = maxPrice + padding;

  const getY = (price) => padTop + plotHeight - ((price - yMin) / (yMax - yMin)) * plotHeight;
  const getX = (idx) => padLeft + ((idx + 0.5) / chartData.length) * plotWidth;

  const yTicks = [];
  for (let i = 0; i <= 6; i++) {
    const val = yMin + ((yMax - yMin) / 6) * i;
    yTicks.push({ value: val.toFixed(isMarketIndex() ? 2 : 1), y: getY(val) });
  }

  const macdTop = mainHeight + 22;
  const macdPlotHeight = macdHeight - 32;
  let maxMacd = 0.01;
  chartData.forEach((d) => {
    maxMacd = Math.max(maxMacd, Math.abs(d.dif), Math.abs(d.dea), Math.abs(d.macdHist));
  });
  maxMacd *= 1.25;
  const macdZeroY = macdTop + macdPlotHeight / 2;
  const getMacdY = (val) => macdZeroY - (val / maxMacd) * (macdPlotHeight / 2);

  // 不重疊 X 軸時間刻度
  const xTicks = [];
  let lastTickX = -999;
  const stepCount = Math.max(1, Math.ceil(chartData.length / (compact ? 3 : 6)));
  for (let i = 0; i < chartData.length; i++) {
    const x = getX(i);
    const isCandidate = i % stepCount === 0 || i === currentBarIndex || i === chartData.length - 1;
    if (isCandidate && x - lastTickX >= (compact ? 65 : 102) && x <= width - padRight - 30 && x >= padLeft + 28) {
      xTicks.push({ index: i, date: chartData[i].date, isToday: i === currentBarIndex, x });
      lastTickX = x;
    }
  }

  const todayX = getX(currentBarIndex) + plotWidth / chartData.length / 2;
  const forecastWidth = Math.max(0, width - padRight - todayX);
  const lastBar = chartData.at(-1);
  const hasForecast = lastBar.isForecast;

  let svgParts = [];

  // Defs
  svgParts.push(`
    <defs>
      <linearGradient id="bbFillGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.16" />
        <stop offset="50%" stop-color="#3b82f6" stop-opacity="0.06" />
        <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.16" />
      </linearGradient>
      <linearGradient id="forecastBgGrad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.09" />
        <stop offset="100%" stop-color="#f59e0b" stop-opacity="0.17" />
      </linearGradient>
    </defs>
  `);

  // 今日基準與未來 2 個月預測區背景
  if (hasForecast) svgParts.push(`
    <g>
      <rect x="${todayX}" y="20" width="${forecastWidth}" height="${mainHeight - 36}" fill="url(#forecastBgGrad)" />
      <line x1="${todayX}" y1="20" x2="${todayX}" y2="${totalHeight - 34}" stroke="#38bdf8" stroke-width="1.8" stroke-dasharray="5,4" />
      <text x="${padLeft}" y="14" fill="#7dd3fc" font-size="11" font-weight="bold">${state.chartMode === 'FULL_CYCLE' ? '示範走勢' : '歷史行情'}</text>
      <text x="${width - padRight - 5}" y="14" fill="#fbbf24" font-size="11" font-weight="bold" text-anchor="end">未來情境模擬</text>
    </g>
  `);

  // 保留每條格線，避免刻度文字被選取價格遮住一半。
  const activePriceY = getY(activeCandle.close);
  yTicks.forEach((t) => {
    svgParts.push(`<line x1="${padLeft}" y1="${t.y}" x2="${width - padRight}" y2="${t.y}" stroke="#1e293b" stroke-width="1" />`);
    if (Math.abs(t.y - activePriceY) >= 18) {
      svgParts.push(`<text x="${width - padRight + 8}" y="${t.y + 4}" fill="#94a3b8" font-size="${compact ? 12 : 11}" font-family="monospace">${t.value}</text>`);
    }
  });
  svgParts.push(`<text x="${width - 12}" y="16" fill="#cbd5e1" font-size="11" font-weight="bold" text-anchor="end">${isMarketIndex() ? '指數（點）' : '股價 (TWD)'}</text>`);

  const indicatorPoints = (key) => chartData.flatMap((bar, index) =>
    Number.isFinite(bar[key]) ? [`${getX(index)},${getY(bar[key])}`] : []
  );

  // 布林通道帶
  if (state.filters.bollinger) {
    const upperPts = indicatorPoints('bbUpper');
    const lowerPts = indicatorPoints('bbLower');
    if (upperPts.length > 1) {
      const polyPts = [...upperPts, ...[...lowerPts].reverse()].join(' ');
      svgParts.push(`
        <g>
          <polygon points="${polyPts}" fill="url(#bbFillGrad)" />
          <polyline fill="none" stroke="${colors.bbBand}" stroke-width="1.2" stroke-opacity="0.7" points="${upperPts.join(' ')}" />
          <polyline fill="none" stroke="${colors.bbBand}" stroke-width="1.2" stroke-opacity="0.7" points="${lowerPts.join(' ')}" />
        </g>
      `);
    }
  }

  if (state.filters.showMA60 && (state.maPeriod !== 60 || !state.filters.granville)) {
    const points = indicatorPoints('ma60');
    if (points.length > 1) {
      svgParts.push(`<polyline fill="none" stroke="${colors.ma60}" stroke-width="1.8" stroke-dasharray="4,3" points="${points.join(' ')}" />`);
    }
  }
  if (state.filters.granville) {
    const points = indicatorPoints('ma20');
    if (points.length > 1) {
      svgParts.push(`<polyline fill="none" stroke="${colors.ma20}" stroke-width="2.8" points="${points.join(' ')}" />`);
    }
  }

  // K 線 (Candlesticks)
  const candleWidth = Math.min(plotWidth / chartData.length * 0.86, Math.max(3.8, (plotWidth / chartData.length) * 0.62));
  chartData.forEach((d, i) => {
    const x = getX(i);
    const up = d.close >= d.open;
    const cColor = up ? colors.up : colors.down;
    const highY = getY(d.high);
    const lowY = getY(d.low);
    const bodyTop = getY(Math.max(d.open, d.close));
    const bodyBottom = getY(Math.min(d.open, d.close));
    const bodyH = Math.max(2.5, bodyBottom - bodyTop);
    const isSelectedRule = d.rule && d.index === activeCandle.index;

    svgParts.push('<g>');
    if (state.filters.priceAction && d.rule) {
      svgParts.push(`
        <circle cx="${x}" cy="${up ? lowY + 4 : highY - 4}" r="${isSelectedRule ? 7 : 4}"
          fill="${up ? colors.upBg : colors.downBg}"
          stroke="${isSelectedRule ? '#fbbf24' : cColor}"
          stroke-width="${isSelectedRule ? '2' : '1'}" />
      `);
    }
    svgParts.push(`
      <line x1="${x}" y1="${highY}" x2="${x}" y2="${lowY}" stroke="${cColor}" stroke-width="1.3" stroke-opacity="${d.isForecast ? 0.8 : 1}" />
      <rect x="${x - candleWidth / 2}" y="${bodyTop}" width="${candleWidth}" height="${bodyH}" fill="${cColor}" fill-opacity="${d.isForecast ? 0.76 : 1}" rx="0.8" />
    </g>`);
  });

  // 買賣點價格對齊收盤刻度，標籤只沿水平方向避讓。
  if (state.filters.granville) {
    const labels = [];
    const leaders = [];
    const markers = [];
    const signals = chartData.filter(bar => GRANVILLE_RULES_INFO[bar.rule])
      .map(bar => ({ bar, x: getX(bar.index), y: getY(bar.close) }));
    // 手機先保留基準、鎖定日與鄰近訊號，游標移動不改變排版。
    const priority = bar => {
      if (bar.index === currentBarIndex) return -2;
      if (!compact) return 0;
      if (bar.date === state.selectedBarDate) return -1;
      return Math.abs(bar.index - currentBarIndex);
    };
    signals.sort((a, b) => priority(a.bar) - priority(b.bar));
    for (const { bar, x, y } of signals) {
      const isBuy = GRANVILLE_RULES_INFO[bar.rule].type === 'BUY';
      const offset = isBuy ? 1 : -1;
      const priceText = isMarketIndex()
        ? Math.round(bar.close).toLocaleString('zh-TW')
        : bar.close.toFixed(2);
      const markerText = `${bar.rule} ${priceText}`;
      const halfWidth = Math.max(23, Math.ceil((markerText.length * 6.4 + 8) / 2));
      const minX = padLeft + halfWidth + 2;
      const maxX = width - padRight - halfWidth - 2;
      const preferredX = x + offset * (halfWidth + 8);
      const blocked = [
        ...signals.filter(point => Math.abs(point.y - y) < 14)
          .map(point => ({ left: point.x - halfWidth - 5, right: point.x + halfWidth + 5 })),
        ...labels.filter(label => Math.abs(label.y - y) < 20)
          .map(label => ({ left: label.x - label.halfWidth - halfWidth - 6, right: label.x + label.halfWidth + halfWidth + 6 }))
      ];
      const labelX = [preferredX, minX, maxX, ...blocked.flatMap(({ left, right }) => [left, right])]
        .sort((a, b) => Math.abs(a - preferredX) - Math.abs(b - preferredX))
        .find(candidate => candidate >= minX && candidate <= maxX &&
          !blocked.some(({ left, right }) => candidate > left && candidate < right));
      const color = bar.index === activeCandle.index ? '#fbbf24' : isBuy ? colors.upBorder : colors.downBorder;
      const attributes = `data-bar-index="${bar.index}" data-rule="${bar.rule}" data-price="${bar.close}" data-date="${bar.date}" class="cursor-pointer"`;
      if (labelX === undefined || (compact && labels.length >= 4)) {
        markers.push(`<circle ${attributes} cx="${x}" cy="${y}" r="4" fill="${color}" />`);
        continue;
      }
      labels.push({ x: labelX, y, halfWidth });
      const labelEdge = labelX - Math.sign(labelX - x) * halfWidth;
      leaders.push(`<line x1="${x}" y1="${y}" x2="${labelEdge}" y2="${y}" stroke="${color}" />`);
      markers.push(`
        <g ${attributes}>
          <circle cx="${x}" cy="${y}" r="3" fill="${color}" />
          <rect x="${labelX - halfWidth}" y="${y - 9}" width="${2 * halfWidth}" height="18" rx="4" fill="#0f172a" stroke="${color}" />
          <text x="${labelX}" y="${y + 4}" fill="#f8fafc" font-size="10.5" font-family="monospace" text-anchor="middle">${markerText}</text>
        </g>
      `);
    }
    svgParts.push(`<g pointer-events="none">${leaders.join('')}</g>`, ...markers);
  }

  // 下方 MACD 面板
  if (state.filters.macd) {
    const barW = (plotWidth / chartData.length) * 0.6;
    const macdBarsHtml = chartData
      .map((d, i) => {
        const x = getX(i);
        const y = getMacdY(d.macdHist);
        const barColor = d.macdHist >= 0 ? colors.up : colors.down;
        return `<rect x="${x - barW / 2}" y="${Math.min(y, macdZeroY)}" width="${barW}" height="${Math.max(1.5, Math.abs(y - macdZeroY))}" fill="${barColor}" fill-opacity="0.65" />`;
      })
      .join('');

    const difPts = chartData.map((d, i) => `${getX(i)},${getMacdY(d.dif)}`).join(' ');
    const deaPts = chartData.map((d, i) => `${getX(i)},${getMacdY(d.dea)}`).join(' ');

    svgParts.push(`
      <g>
        <line x1="${padLeft}" y1="${mainHeight}" x2="${width - padRight}" y2="${mainHeight}" stroke="#334155" stroke-width="1.5" />
        <text x="${padLeft + 6}" y="${macdTop - 4}" fill="#cbd5e1" font-size="10.5" font-weight="bold">
          MACD (12,26,9) · DIF ${isMarketIndex() ? formatIndicator(activeCandle.dif) : activeCandle.dif} / DEA ${isMarketIndex() ? formatIndicator(activeCandle.dea) : activeCandle.dea}
        </text>
        <line x1="${padLeft}" y1="${macdZeroY}" x2="${width - padRight}" y2="${macdZeroY}" stroke="#475569" stroke-width="1" stroke-dasharray="3,3" />
        <text x="${width - padRight + 8}" y="${macdZeroY + 4}" fill="#94a3b8" font-size="10" font-family="monospace">0.00</text>
        ${macdBarsHtml}
        <polyline fill="none" stroke="#e879f9" stroke-width="1.6" points="${difPts}" />
        <polyline fill="none" stroke="#38bdf8" stroke-width="1.5" points="${deaPts}" />
      </g>
    `);
  }

  // 底部不重疊 X 軸時間刻度
  svgParts.push(`<line x1="${padLeft}" y1="${totalHeight - 34}" x2="${width - padRight}" y2="${totalHeight - 34}" stroke="#334155" stroke-width="1" />`);
  const activeX = getX(activeCandle.index);
  const pillWidth = compact ? 128 : 136;
  const clampedPillX = Math.min(width - padRight - pillWidth / 2, Math.max(padLeft + pillWidth / 2, activeX));
  xTicks.forEach((tick) => {
    if (Math.abs(tick.x - clampedPillX) < 110) return;
    svgParts.push(`
      <g>
        <line x1="${tick.x}" y1="${totalHeight - 34}" x2="${tick.x}" y2="${totalHeight - 28}" stroke="${tick.isToday ? '#38bdf8' : '#64748b'}" stroke-width="${tick.isToday ? '1.8' : '1'}" />
        <text x="${tick.x}" y="${totalHeight - 12}" fill="${tick.isToday ? '#38bdf8' : '#94a3b8'}" font-size="11" font-weight="${tick.isToday ? 'bold' : 'normal'}" font-family="monospace" text-anchor="middle">${tick.date}</text>
      </g>
    `);
  });

  // 互動十字線 + 底部黃金膠囊日期 YYYY/MM/DD (週X)
  const pricePillWidth = padRight - 4;
  svgParts.push(`
    <g pointer-events="none">
      <line x1="${activeX}" y1="20" x2="${activeX}" y2="${totalHeight - 34}" stroke="#fbbf24" stroke-width="1.2" stroke-dasharray="3,3" />
      <line x1="${padLeft}" y1="${activePriceY}" x2="${width - padRight}" y2="${activePriceY}" stroke="#fbbf24" stroke-width="1.2" stroke-dasharray="3,3" />
      <rect x="${width - padRight + 2}" y="${activePriceY - 10}" width="${pricePillWidth}" height="20" rx="4" fill="#f59e0b" />
      <text x="${width - padRight + 2 + pricePillWidth / 2}" y="${activePriceY + 4}" fill="#0f172a" font-size="${compact ? 12 : 11}" font-weight="bold" font-family="monospace" text-anchor="middle">${activeCandle.close.toFixed(2)}</text>

      <rect x="${clampedPillX - pillWidth / 2 - 4}" y="${totalHeight - 32}" width="${pillWidth + 8}" height="28" rx="6" fill="#0f172a" />
      <rect x="${clampedPillX - pillWidth / 2}" y="${totalHeight - 29}" width="${pillWidth}" height="22" rx="5" fill="#f59e0b" stroke="#fef08a" stroke-width="1.2" />
      <text x="${clampedPillX}" y="${totalHeight - 14}" fill="#0f172a" font-size="${compact ? 12 : 11}" font-weight="bold" font-family="monospace" text-anchor="middle">${activeCandle.dateWithDay || activeCandle.date}</text>
    </g>
  `);

  svgEl.innerHTML = svgParts.join('');
}

function renderRightSidebar() {
  const c = getActiveCandle();
  const dateLabel = document.getElementById('checklist-date-subtitle');
  const scoreEl = document.getElementById('checklist-score-val');
  const items = document.getElementById('checklist-items-container');
  if (!c) {
    dateLabel.textContent = '';
    scoreEl.textContent = '—';
    scoreEl.className = 'text-xl font-mono font-bold text-slate-400';
    items.replaceChildren?.();
    return;
  }

  const candleDeltaText = formatCandleDelta(c);
  const deltaSuffix = candleDeltaText !== '—' ? `（${candleDeltaText}）` : '';
  dateLabel.textContent = `${c.dateWithDay || c.date}　${getCandleSourceLabel(c)}　收盤 ${displayLevel(c.close)}${isMarketIndex() ? '' : ' 元'}${deltaSuffix}`;

  const unavailable = { status: 'UNAVAILABLE', title: '資料不足', detail: `至少需要 ${state.maPeriod} 筆日 K。` };
  const bbStatus = c.isSqueeze === null ? unavailable : {
    status: c.isSqueeze ? 'WARN' : 'PASS',
    title: c.isSqueeze ? '布林通道收縮' : '布林通道未達收縮門檻',
    detail: `通道寬度 ${formatIndicator(c.bbBandwidth)}%。`
  };

  let granvilleStatus = unavailable;
  if (c.bias20 !== null) {
    const aboveAverage = c.close >= c.ma20;
    granvilleStatus = {
      status: aboveAverage ? 'PASS' : 'FAIL',
      title: `收盤位於 MA${state.maPeriod} ${aboveAverage ? '上方或持平' : '下方'}`,
      detail: `均線 ${displayLevel(c.ma20)}${isMarketIndex() ? '' : ' 元'}，乖離率 ${formatPercent(c.bias20)}。`
    };
    if (Math.abs(c.bias20) > 5.2) {
      granvilleStatus.status = 'WARN';
      granvilleStatus.title = c.bias20 > 0 ? '正乖離偏大' : '負乖離偏大';
    }
  }

  const macdStatus = c.dif >= 0
    ? { status: c.divergence === 'TOP' ? 'FAIL' : 'PASS', title: c.divergence === 'TOP' ? '警訊：MACD 出現高檔頂背離！' : `MACD 位於零軸之上 (DIF: ${c.dif})`, detail: c.divergence === 'TOP' ? '股價創高但 MACD 未創高，提防趨勢反轉 (S1)。' : '選定日的 DIF 大於或等於零。' }
    : { status: c.divergence === 'BOTTOM' ? 'PASS' : 'WARN', title: c.divergence === 'BOTTOM' ? '訊號：MACD 出現低檔底背離！' : `MACD 位於零軸之下 (DIF: ${c.dif})`, detail: '選定日的 DIF 小於零。' };

  const isBullCandle = c.close >= c.open;
  const paStatus = c.paPattern
    ? { status: c.rule?.startsWith('B') || c.autoPA?.bias === 'BULL' ? 'PASS' : 'WARN', title: c.isPresetScenario ? c.paPattern : `關鍵K線訊號：${c.paPattern}`, detail: c.isPresetScenario ? '情境模型在固定交易日安排的點位。' : '依圖中資料標記的 K 線型態。' }
    : { status: isBullCandle ? 'PASS' : 'WARN', title: isBullCandle ? '一般紅 K 棒' : '一般綠 K 棒', detail: '此根 K 線沒有標記特定型態。' };

  let score = 50;
  if (bbStatus.status === 'PASS') score += 12;
  if (granvilleStatus.status === 'PASS') score += 18;
  if (granvilleStatus.status === 'FAIL') score -= 18;
  if (macdStatus.status === 'PASS') score += 12;
  if (macdStatus.status === 'FAIL') score -= 20;
  score += scoreGranvilleRule(c.rule);
  score = Math.min(98, Math.max(25, score));

  scoreEl.className = `text-xl font-mono font-bold ${score >= 75 ? 'text-emerald-400' : score >= 55 ? 'text-amber-400' : 'text-rose-400'}`;
  if (c.ma20 === null) {
    scoreEl.className = 'text-xl font-mono font-bold text-slate-400';
    scoreEl.textContent = '—';
  } else {
    scoreEl.innerHTML = `${score} <span class="text-xs font-normal">/ 100</span>`;
  }

  const steps = [
    { step: '步驟 1. 布林通道 (環境過濾)', item: bbStatus },
    { step: '步驟 2. 葛蘭碧均線位階 (趨勢與乖離)', item: granvilleStatus },
    { step: '步驟 3. MACD 動能確認 (防假突破/背離)', item: macdStatus },
    { step: '步驟 4. Price Action (關鍵K線板機)', item: paStatus }
  ];

  items.innerHTML = steps
    .map(({ step, item }) => {
      const icon = item.status === 'PASS' ? '<span class="text-emerald-400 font-bold">✔</span>' : item.status === 'WARN' ? '<span class="text-amber-400 font-bold">⚠</span>' : item.status === 'FAIL' ? '<span class="text-rose-400 font-bold">✖</span>' : '<span class="text-slate-400">—</span>';
      return `
        <div class="flex items-start gap-2.5 py-2.5">
          <div class="mt-0.5 text-sm">${icon}</div>
          <div class="text-xs">
            <div class="text-[11px] text-slate-400 font-medium">${step}</div>
            <div class="font-bold text-slate-100 mt-0.5">${item.title}</div>
            <div class="text-slate-400 text-[11px] leading-relaxed mt-0.5">${item.detail}</div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderScenarioCards() {
  const future = state.chartData.filter(bar => bar.isForecast);
  const container = document.getElementById('scenario-cards-container');
  const title = document.getElementById('scenario-box-title');
  const demo = state.chartMode === 'FULL_CYCLE';
  title.textContent = demo ? '示範情境點' : '未來情境模擬';
  if (!future.length) {
    container.textContent = getForecastUnavailableMessage();
    return;
  }

  const baseClose = state.chartData[state.currentBarIndex]?.close;
  const points = future.filter(bar => bar.rule && (demo || bar.isPresetScenario));
  const period = document.createElement('p');
  period.className = 'text-slate-400';
  period.textContent = `${future[0].date} ～ ${future.at(-1).date}`;
  container.innerHTML = points.map(bar => {
    const delta = Number.isFinite(baseClose) ? computePriceDelta(bar.close, baseClose) : getCandleDelta(bar);
    const deltaText = formatPriceDelta(delta.change, delta.changePct, { isIndex: isMarketIndex() });
    return `
      <button type="button" data-select-bar="${bar.index}" aria-pressed="false"
        class="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700 px-3 py-1.5 text-left hover:border-amber-400">
        <span><span class="font-semibold text-slate-100">${GRANVILLE_RULES_INFO[bar.rule].shortLabel}</span>
        <span class="block font-mono text-slate-400">${bar.date}</span></span>
        <span class="text-right">
          <strong class="block font-mono text-amber-300">${displayLevel(bar.close, true)}</strong>
          <span class="block font-mono text-[11px]" style="color:${dailyChangeColor(delta.changePct)}">${deltaText}</span>
        </span>
      </button>`;
  }).join('');
  if (!points.length) container.textContent = '這段期間沒有情境點';
  container.prepend?.(period);
}

function getGranvilleSummaryPoints() {
  if (!state.chartData.length || state.currentBarIndex < 0) return [];
  return summarizeGranvillePoints(state.chartData, state.currentBarIndex, state.maPeriod, state.bbStd) || [];
}

function renderBottomMatrix() {
  const grid = document.getElementById('granville-matrix-grid');
  if (!grid) return;
  const points = getGranvilleSummaryPoints();
  const pointByRule = new Map(points.map(pt => [pt.id || pt.ruleId || pt.rule, pt]));
  const order = Array.isArray(GRANVILLE_RULE_ORDER) ? GRANVILLE_RULE_ORDER : Object.keys(GRANVILLE_RULES_INFO);

  grid.innerHTML = order
    .map((ruleId) => {
      const rule = GRANVILLE_RULES_INFO[ruleId];
      const isBuy = rule.type === 'BUY';
      const pt = pointByRule.get(ruleId);
      const hasPrice = pt && Number.isFinite(pt.price);
      const statusBadgeClass = pt?.status === 'historical'
        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
        : pt?.status === 'scenario'
          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
          : 'bg-slate-800 text-slate-300 border-slate-700';
      const statusText = pt ? `${pt.statusLabel || '基準參考價'} ${pt.date || ''}`.trim() : '載入日 K 後計算';
      const priceText = hasPrice ? displayLevel(pt.price, true) : '—';

      return `
        <button type="button" data-rule-jump="${rule.id}" aria-pressed="false"
          class="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-left hover:border-slate-600">
          <div>
            <div class="flex items-center justify-between gap-2 mb-1.5">
              <span class="text-xs font-mono font-bold px-2 py-0.5 rounded" style="background-color:${isBuy ? colors.upBg : colors.downBg}; color:${isBuy ? colors.up : colors.down}">
                ${rule.shortLabel}
              </span>
              <span class="text-slate-500 text-xs">➔</span>
            </div>
            <div class="mb-2 flex flex-wrap items-baseline justify-between gap-1 rounded-lg border border-slate-800/90 bg-slate-950/70 px-2.5 py-1.5">
              <span class="rounded border px-1.5 py-0.5 text-[10px] font-medium ${statusBadgeClass}">${statusText}</span>
              <strong class="font-mono text-sm text-amber-300">${priceText}</strong>
            </div>
            <p class="text-xs font-semibold text-slate-200">${rule.name}</p>
            <p class="text-[11px] text-slate-400 mt-1 leading-relaxed">${rule.granvilleDesc}</p>
          </div>
          <div class="mt-2.5 pt-2 border-t border-slate-800/80 text-[11px] text-amber-300/90 font-medium truncate">
            板機：${rule.paTrigger}
          </div>
        </button>
      `;
    })
    .join('');
}

// ==========================================
// 7. 互動控制、檔案匯出與策略圖卡截圖
// ==========================================
let toastTimer = null;

function showToast(message) {
  const toast = document.getElementById('toast-notification');
  const text = document.getElementById('toast-text');
  if (!toast || !text) return;
  text.textContent = message;
  toast.classList?.remove?.('hidden');
  if (typeof toast.showPopover === 'function') {
    try {
      if (toast.matches?.(':popover-open')) toast.hidePopover?.();
      toast.showPopover();
    } catch {}
  }
  if (toastTimer != null && typeof clearTimeout === 'function') {
    clearTimeout(toastTimer);
  }
  toastTimer = setTimeout(() => {
    toastTimer = null;
    if (typeof toast.hidePopover === 'function') {
      try {
        toast.hidePopover();
      } catch {}
    }
    toast.classList?.add?.('hidden');
  }, 3200);
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function setStockControls(open) {
  const controls = document.getElementById('stock-controls');
  if (controls?.dataset) controls.dataset.open = String(open);
  document.getElementById('stock-controls-toggle')?.setAttribute?.('aria-expanded', String(open));
}

function selectStock(code) {
  state.selectedStockCode = code;
  state.chartMode = 'RECENT_FORECAST';
  state.selectedBarDate = null;
  state.hoveredIndex = null;
  closeWatchlistModal();
  const toggle = document.getElementById('stock-controls-toggle');
  const returningHome = document.activeElement?.id === 'mobile-market-home';
  if (toggle?.offsetWidth && (returningHome || document.getElementById('stock-controls')?.contains?.(document.activeElement))) {
    toggle.focus?.();
  }
  setStockControls(false);
  setRuleStatus('');
  loadPremarket(code);
  fetchRealTaiwanStockData(code);
}

function renderModeButtons() {
  const activeClass = 'bg-amber-500 text-slate-950';
  const inactiveClass = 'text-slate-300 hover:text-white';
  for (const [id, mode] of [['mode-btn-forecast', 'RECENT_FORECAST'], ['mode-btn-fullcycle', 'FULL_CYCLE']]) {
    const button = document.getElementById(id);
    const active = state.chartMode === mode;
    button.className = `min-h-8 px-3 rounded text-sm font-semibold ${active ? activeClass : inactiveClass}`;
    button.setAttribute?.('aria-pressed', String(active));
  }
}

function setChartMode(mode) {
  if (state.chartMode === mode) return;
  state.chartMode = mode;
  if (mode === 'RECENT_FORECAST' && state.premarket?.date !== todayInTaipei()) loadPremarket(state.selectedStockCode);
  state.selectedBarDate = null;
  state.hoveredIndex = null;
  setRuleStatus('');
  rebuildAndRenderAll();
}

function renderFilterButtons() {
  const layers = { granville: 'granville', bollinger: 'bollinger', macd: 'macd', priceAction: 'pa' };
  for (const [key, id] of Object.entries(layers)) {
    const button = document.getElementById(`filter-btn-${id}`);
    button.setAttribute?.('aria-pressed', String(state.filters[key]));
    button.className = `chart-button ${state.filters[key] ? 'bg-slate-800 font-semibold' : 'text-slate-400'}`;
  }
  const showSeasonLine = state.filters.showMA60 && (state.maPeriod !== 60 || !state.filters.granville);
  const granvilleLegend = document.querySelector?.('[data-legend="granville"]');
  const ma60Legend = document.querySelector?.('[data-legend="ma60"]');
  const bbLegend = document.querySelector?.('[data-legend="bollinger"]');
  if (granvilleLegend) granvilleLegend.hidden = !state.filters.granville;
  if (ma60Legend) ma60Legend.hidden = !showSeasonLine;
  if (bbLegend) bbLegend.hidden = !state.filters.bollinger;
}

function toggleFilter(key) {
  state.filters[key] = !state.filters[key];
  renderFilterButtons();
  renderMainChartSVG();
}

function setRuleStatus(message) {
  const status = document.getElementById('rule-jump-status');
  status.hidden = !message;
  status.textContent = message;
}

function renderChartSelection() {
  const selected = state.chartData.find(bar => bar.date === state.selectedBarDate);
  for (const el of queryAll('[data-select-bar]')) {
    el.setAttribute?.('aria-pressed', String(selected?.index === Number(el.dataset.selectBar)));
  }
  for (const el of queryAll('[data-rule-jump]')) {
    el.setAttribute?.('aria-pressed', String(selected?.rule === el.dataset.ruleJump));
  }
  const active = getActiveCandle();
  document.getElementById('chart-selection-status').textContent = active
    ? `${selected ? '已選取' : '基準日'} ${active.dateWithDay}，收盤 ${formatIndicator(active.close)}`
    : '';
  renderMainChartSVG();
  renderRightSidebar();
}

function selectRule(ruleId, barIndex) {
  let targetBar;
  if (barIndex !== undefined && barIndex !== null) {
    targetBar = state.chartData[barIndex];
  } else {
    // 優先定位離基準日最近一次的歷史觸發點，無歷史點才跳往最近預測情境點
    targetBar = state.chartData.findLast(bar => !bar.isForecast && bar.index <= state.currentBarIndex && bar.rule === ruleId)
      || state.chartData.find(bar => bar.isForecast && bar.rule === ruleId);
  }
  if (targetBar?.rule !== ruleId) {
    const refPt = getGranvilleSummaryPoints().find(pt => (pt.id || pt.ruleId || pt.rule) === ruleId);
    const refHint = refPt && Number.isFinite(refPt.price)
      ? `（基準日 ${refPt.date} 理論參考價 ${displayLevel(refPt.price, true)}）`
      : '';
    setRuleStatus(`此圖沒有 ${ruleId} 訊號${refHint}。`);
    return;
  }
  focusBarIndex(targetBar.index, true);
}

function focusBarIndex(idx, jump = false) {
  const bar = state.chartData[idx];
  if (!bar) return;
  setRuleStatus('');
  state.selectedBarDate = bar.date;
  state.hoveredIndex = null;
  renderChartSelection();
  if (jump) {
    document.getElementById('chart-top-hud')?.scrollIntoView?.({ block: 'nearest' });
    document.getElementById('main-strategy-svg')?.focus?.({ preventScroll: true });
  }
}

function moveChartSelection(step) {
  const candle = getActiveCandle();
  if (candle) focusBarIndex(Math.min(state.chartData.length - 1, Math.max(0, candle.index + step)));
}

function resetChartSelection() {
  setRuleStatus('');
  state.selectedBarDate = null;
  state.hoveredIndex = null;
  renderChartSelection();
}

function updateIndicatorParams() {
  state.maPeriod = Number(document.getElementById('select-ma-period').value);
  state.bbStd = Number(document.getElementById('select-bb-std').value);
  state.hoveredIndex = null;
  setRuleStatus('');
  rebuildAndRenderAll();
}

// 下載 CSV 圖表資料（含漲跌差額與漲跌幅 %）
function exportChartDataCSV() {
  if (!state.chartData.length) return;
  const stock = getCurrentStock();
  const levels = isMarketIndex() ? ['開盤指數(點)', '最高指數(點)', '最低指數(點)', '收盤指數(點)'] : ['開盤價', '最高價', '最低價', '收盤價'];
  const changeColName = isMarketIndex() ? '漲跌點數' : '漲跌價差';
  const headers = ['日期(YYYY/MM/DD)', '股票代號', '股票名稱', '區間類型', ...levels, changeColName, '漲跌幅(%)', state.maPeriod === 60 ? 'MA60（選定週期）' : `MA${state.maPeriod}`, 'MA60', '布林上軌', '布林下軌', '乖離率(%)', 'MACD(DIF)', 'MACD(DEA)', '葛蘭碧買賣點', '關鍵K線(PA)'];
  const rows = state.chartData.map((d) => {
    const delta = getCandleDelta(d);
    return [
      d.date,
      stock.code,
      stock.name === stock.code ? '' : stock.name,
      getCandleSourceLabel(d),
      d.open,
      d.high,
      d.low,
      d.close,
      delta.change ?? 0,
      d.changePct,
      d.ma20,
      d.ma60,
      d.bbUpper,
      d.bbLower,
      d.bias20,
      d.dif,
      d.dea,
      d.rule || '',
      d.paPattern || ''
    ];
  });

  const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.map(escapeCSVCell).join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const filePrefix = formatStockFilePrefix(stock.code, stock.name);
  triggerBlobDownload(blob, `${filePrefix}_葛蘭碧2個月預測報表.csv`);
  showToast(`已匯出 ${formatStockLabel(stock.code, stock.name)} 完整 CSV 報表！`);
}

// 下載 JSON 策略資料
function exportStrategyJSON() {
  const base = state.chartData[state.currentBarIndex];
  if (!base) return;
  const stock = getCurrentStock();
  const last = state.chartData.at(-1);
  const history = state.chartData.slice(0, state.currentBarIndex + 1);
  const payload = {
    exportedAt: calendar.taipeiClock().iso,
    todayBaseline: base.date,
    twoMonthForecastEnd: last.isForecast ? last.date : null,
    stock: {
      ...stock,
      unit: isMarketIndex() ? '點' : '元',
      basePrice: history[0].close,
      peakPrice: Math.max(...history.map((bar) => bar.high)),
      dipPrice: Math.min(...history.map((bar) => bar.low)),
      currentPrice: base.close,
      selectedMACurrent: base.selectedMA,
      ma20Current: base.ma20,
      ma60Current: base.ma60
    },
    parameters: { maPeriod: state.maPeriod, bollingerStd: state.bbStd },
    granvillePoints: getGranvilleSummaryPoints(),
    chartData: state.chartData.map((bar) => ({ ...bar, sourceLabel: getCandleSourceLabel(bar) }))
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const safeCode = sanitizeFilenamePart(stock.code);
  triggerBlobDownload(blob, `${safeCode}_strategy_report.json`);
  showToast(`已匯出 ${formatStockLabel(stock.code, stock.name)} JSON 策略診斷報告！`);
}

function buildScreenshotPayload() {
  const base = state.chartData[state.currentBarIndex];
  if (!base) return null;
  const stock = getCurrentStock();
  const clock = calendar.taipeiClock();
  const latest = state.chartMode === 'FULL_CYCLE'
    ? {
        price: base.close,
        date: base.date.replaceAll('/', '-'),
        ...getCandleDelta(base),
        source: base.isManuallyAdjusted ? '全週期示範 · 已手動校正' : '全週期示範（合成走勢）'
      }
    : base.source === 'manual'
      ? {
          price: base.close,
          date: base.date.replaceAll('/', '-'),
          ...getCandleDelta(base),
          source: '手動校正基準價'
        }
      : (latestCloseForStock(todayInTaipei()) || {
          price: base.close,
          date: base.date.replaceAll('/', '-'),
          ...getCandleDelta(base),
          source: getCandleSourceLabel(base)
        });

  const deltaText = formatPriceDelta(latest.change, latest.changePct, { isIndex: isMarketIndex() });
  const summaryPoints = getGranvilleSummaryPoints().map(pt => {
    const id = pt.id || pt.ruleId || pt.rule;
    const info = GRANVILLE_RULES_INFO[id] || {};
    return {
      ...pt,
      id,
      ruleId: id,
      shortLabel: info.shortLabel || id,
      name: info.name || id,
      type: info.type || (String(id).startsWith('B') ? 'BUY' : 'SELL'),
      priceFormatted: displayLevel(pt.price, true)
    };
  });

  const premarketRecord = state.premarket?.code === stock.code ? state.premarket.record : null;
  const premarketDelta = premarketRecord
    ? formatPriceDelta(state.premarket.delta?.change, state.premarket.delta?.changePct, { isIndex: isMarketIndex() })
    : null;

  const filePrefix = formatStockFilePrefix(stock.code, stock.name);

  return {
    svgElement: document.getElementById('main-strategy-svg'),
    bars: state.chartData,
    currentBarIndex: state.currentBarIndex,
    stock: {
      ...stock,
      isIndex: isMarketIndex(),
      unit: isMarketIndex() ? '點' : '元'
    },
    code: stock.code,
    name: stock.name,
    isIndex: isMarketIndex(),
    closePrice: latest.price,
    priceFormatted: displayLevel(latest.price, true),
    change: latest.change,
    changePct: latest.changePct,
    deltaFormatted: deltaText,
    closeDate: latest.date,
    closeSource: latest.source,
    maPeriod: state.maPeriod,
    bbStd: state.bbStd,
    maValue: base.ma20,
    biasPct: base.bias20,
    maFormatted: displayLevel(base.ma20),
    premarket: premarketRecord
      ? {
          ...premarketRecord,
          priceFormatted: displayLevel(premarketRecord.price, true),
          deltaFormatted: premarketDelta
        }
      : null,
    capturedAt: clock.timestamp,
    taipeiTimestamp: clock.timestamp,
    granvillePoints: summaryPoints,
    filename: `${filePrefix}_葛蘭碧策略圖卡_${clock.date}.png`
  };
}

async function triggerStrategyScreenshot(mode = 'download') {
  const payload = buildScreenshotPayload();
  if (!payload) return null;
  try {
    const result = await exportStrategyScreenshot(payload, {
      mode,
      action: mode,
      copy: mode === 'copy',
      filename: payload.filename,
      document,
      URL
    });
    const label = formatStockLabel(payload.code, payload.name);
    if (mode === 'copy' && result?.copied) {
      showToast(`已複製 ${label} 策略圖卡至剪貼簿！`);
    } else {
      showToast(`已匯出 ${label} 策略圖卡（含八大買賣點）！`);
    }
    return result;
  } catch {
    showToast('截圖產生失敗，請稍後再試或改用桌面瀏覽器。');
    return null;
  }
}

// ==========================================
// 8. 事件綁定與初始化啟動
// ==========================================
function keepFocusInside(event, container) {
  const controls = Array.from(container.querySelectorAll(
    'button, input, select, textarea, a[href], summary, [tabindex="0"]'
  )).filter(el => !el.disabled && el.getClientRects().length &&
    (el.matches('summary') || !el.closest('details:not([open])')));
  const first = controls[0];
  const last = controls.at(-1);
  if (!first) return;
  const edge = event.shiftKey ? first : last;
  if (document.activeElement === edge || !container.contains(document.activeElement)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

function initChartExpansion() {
  const panel = document.getElementById('chart-panel');
  const button = document.getElementById('chart-expand');
  const fallback = document.getElementById('chart-overlay');
  const parent = panel.parentElement;
  function setExpanded(expanded) {
    panel.classList.toggle('expanded', expanded);
    button.setAttribute('aria-pressed', String(expanded));
    button.textContent = expanded ? '退出全螢幕' : '全螢幕';
    panel.scrollTop = 0;
    button.focus({ preventScroll: true });
    renderMainChartSVG();
  }
  function exit() {
    if (document.fullscreenElement === panel) {
      document.exitFullscreen();
    } else if (fallback.open) {
      fallback.close();
      parent.prepend(panel);
      setExpanded(false);
    }
  }
  button.addEventListener('click', async () => {
    if (panel.classList.contains('expanded')) return exit();
    if (document.fullscreenEnabled && panel.requestFullscreen) {
      try {
        await panel.requestFullscreen();
        return;
      } catch {
        // 內嵌瀏覽器可能拒絕全螢幕，改用佔滿視窗的對話框。
      }
    }
    fallback.append(panel);
    fallback.showModal();
    setExpanded(true);
  });
  document.addEventListener('fullscreenchange', () => {
    if (!fallback.open) setExpanded(document.fullscreenElement === panel);
  });
  fallback.addEventListener('cancel', event => {
    event.preventDefault();
    exit();
  });
  panel.addEventListener('keydown', event => {
    if (!panel.classList.contains('expanded')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      exit();
    } else if (event.key === 'Tab') keepFocusInside(event, panel);
  }, true);
  window.addEventListener('resize', () => {
    if (panel.classList.contains('expanded')) renderMainChartSVG();
  });
}

window.addEventListener('DOMContentLoaded', () => {
  initChartExpansion();
  document.getElementById('external-signals-panel').open = window.matchMedia('(min-width: 768px)').matches;
  const preview = document.getElementById('import-preview');
  preview.addEventListener('cancel', () => { importPreview = null; });
  for (const [id, close] of [['watchlist-modal', closeWatchlistModal], ['incidents-modal', closeIncidentsModal]]) {
    document.getElementById(id).addEventListener('cancel', event => {
      event.preventDefault();
      close();
    });
  }
  for (const dialog of queryAll('dialog:not(#chart-overlay)')) {
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Tab') keepFocusInside(event, dialog);
    });
  }

  document.addEventListener('click', event => {
    if (event.target?.closest?.('a[href]')) return;

    const importPreviewDialog = document.getElementById('import-preview');
    if (importPreviewDialog?.open && event.target === importPreviewDialog) {
      const rect = importPreviewDialog.getBoundingClientRect?.();
      const clickedBackdrop = !rect ||
        event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom;
      if (clickedBackdrop) {
        importPreviewDialog.close?.();
        importPreview = null;
        return;
      }
    }
    const watchlistModal = document.getElementById('watchlist-modal');
    if (watchlistModal && !watchlistModal.hidden && event.target === watchlistModal) {
      closeWatchlistModal();
      return;
    }
    const incidentsModal = document.getElementById('incidents-modal');
    if (incidentsModal && !incidentsModal.hidden && event.target === incidentsModal) {
      closeIncidentsModal();
      return;
    }

    const button = event.target.closest?.('button');
    if (!button || button.disabled) return;
    const data = button.dataset;

    if (button.id === 'open-watchlist-btn') openWatchlistModal();
    else if (button.id === 'close-watchlist-btn') closeWatchlistModal();
    else if (button.id === 'open-incidents-btn') openIncidentsModal();
    else if (button.id === 'close-incidents-btn') closeIncidentsModal();
    else if (button.id === 'add-current-stock-btn') {
      const stock = getCurrentStock();
      const res = addWatchlistStock(stock.code, stock.name);
      if (res.ok) showToast(`已將 ${formatStockLabel(res.code, res.name)} 加入觀察清單！`);
    } else if (data.watchlistMove && data.watchlistCode) {
      moveWatchlistStock(data.watchlistCode, Number(data.watchlistMove));
    } else if (data.watchlistRemove) {
      removeWatchlistStock(data.watchlistRemove);
      setWatchlistFeedback(`已從觀察清單移除 ${data.watchlistRemove}。`);
    } else if (data.watchlistAction === 'export-csv') {
      exportWatchlistFile('csv');
    } else if (data.watchlistAction === 'export-json') {
      exportWatchlistFile('json');
    } else if (data.watchlistAction === 'reset') {
      if (!window.confirm('確定重設回預設清單？個人標的、排序與自訂名稱將被清除。')) return;
      resetWatchlistToDefault();
      setWatchlistFeedback('已重設回預設觀察清單。');
      showToast('已重設回預設觀察清單！');
    } else if (data.watchlistAction === 'import-text') {
      importRequest++;
      previewWatchlistImport(document.getElementById('watchlist-import-textarea').value, 'text');
    } else if (['merge', 'replace', 'cancel'].includes(data.watchlistAction)) {
      finishWatchlistImport(data.watchlistAction);
    } else if (data.stock) selectStock(data.stock);
    else if (data.mode) setChartMode(data.mode);
    else if (data.filter) toggleFilter(data.filter);
    else if (data.dayStep) moveChartSelection(Number(data.dayStep));
    else if (data.ruleJump) selectRule(data.ruleJump);
    else if (data.selectBar) focusBarIndex(Number(data.selectBar), true);
    else if ('resetSelection' in data) resetChartSelection();
    else if (data.download === 'csv') exportChartDataCSV();
    else if (data.download === 'json') exportStrategyJSON();
    else if (data.screenshot) triggerStrategyScreenshot(data.screenshot);
  });

  document.addEventListener('change', event => {
    const target = event.target;
    if (target?.dataset?.watchlistName) {
      updateWatchlistStockName(target.dataset.watchlistName, target.value);
      target.value = getStockMeta(target.dataset.watchlistName).name;
      setWatchlistFeedback(`已更新 ${target.dataset.watchlistName} 名稱。`);
    } else if (target?.id === 'incidents-month-select') {
      loadIncidentsReport(target.value);
    }
  });

  for (const id of ['select-ma-period', 'select-bb-std']) {
    document.getElementById(id)?.addEventListener?.('change', updateIndicatorParams);
  }

  const svgEl = document.getElementById('main-strategy-svg');
  function barIndexAtPointer(event) {
    const marker = event.target.closest?.('[data-bar-index]');
    if (marker) return Number(marker.dataset.barIndex);
    const bounds = svgEl.getBoundingClientRect();
    const width = svgEl.viewBox.baseVal.width;
    const x = (event.clientX - bounds.left) * width / bounds.width;
    return Math.floor((x - chartPadLeft) / (width - chartPadLeft - getChartPadRight()) * state.chartData.length);
  }
  let hoverRafId = null;
  svgEl.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || state.selectedBarDate) return;
    const bar = state.chartData[barIndexAtPointer(event)];
    if (bar && state.hoveredIndex !== bar.index) {
      state.hoveredIndex = bar.index;
      if (typeof requestAnimationFrame === 'function') {
        if (hoverRafId === null) {
          hoverRafId = requestAnimationFrame(() => {
            hoverRafId = null;
            renderMainChartSVG();
            renderRightSidebar();
          });
        }
      } else {
        renderMainChartSVG();
        renderRightSidebar();
      }
    }
  });
  svgEl.addEventListener('pointerleave', () => {
    if (hoverRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(hoverRafId);
      hoverRafId = null;
    }
    if (state.hoveredIndex === null) return;
    state.hoveredIndex = null;
    renderMainChartSVG();
    renderRightSidebar();
  });
  svgEl.addEventListener('click', event => focusBarIndex(barIndexAtPointer(event)));
  svgEl.addEventListener('keydown', event => {
    if (event.defaultPrevented || !['ArrowLeft', 'ArrowRight', 'Home', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Home' || event.key === 'Escape') resetChartSelection();
    else moveChartSelection(event.key === 'ArrowLeft' ? -1 : 1);
  });
  let chartWidth = 0;
  if (typeof ResizeObserver !== 'undefined' && svgEl.parentElement) {
    new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width === chartWidth) return;
      chartWidth = width;
      if (width) renderMainChartSVG();
    }).observe(svgEl.parentElement);
  }

  const stockToggle = document.getElementById('stock-controls-toggle');
  stockToggle?.addEventListener?.('click', () => setStockControls(stockToggle.getAttribute('aria-expanded') !== 'true'));
  window.addEventListener('focus', () => {
    if (state.chartMode !== 'RECENT_FORECAST') return;
    const now = Date.now();
    const dateChanged = state.premarket?.date !== todayInTaipei();
    if (!dateChanged && now - lastPremarketLoadedAt < PREMARKET_FOCUS_THROTTLE_MS) return;
    loadPremarket(state.selectedStockCode, { silent: !dateChanged });
  });

  // 綁定台股搜尋表單（支援股票代號、代號＋股名、直接輸入中文股名）
  const searchInput = document.getElementById('custom-stock-input');
  document.getElementById('stock-search-form')?.addEventListener?.('submit', (e) => {
    e.preventDefault();
    const resolved = resolveStockSearchInput(searchInput.value);
    if (!resolved) {
      searchInput.setCustomValidity('請輸入有效的台股代號或中文股名，例如 2454、0050 或 聯發科。');
      searchInput.reportValidity();
      return;
    }
    selectStock(resolved.code);
    searchInput.value = '';
    updateStockSuggestions('');
  });
  searchInput?.addEventListener?.('input', (event) => {
    event.target.setCustomValidity('');
    updateStockSuggestions(event.target.value);
  });
  searchInput?.addEventListener?.('focus', (event) => {
    updateStockSuggestions(event.target.value);
  });

  // 綁定觀察清單新增表單與檔案匯入
  const wlCodeInput = document.getElementById('watchlist-add-code');
  const wlNameInput = document.getElementById('watchlist-add-name');
  wlCodeInput?.addEventListener?.('input', () => {
    updateStockSuggestions(wlCodeInput.value);
    updateWatchlistCodePreview(wlCodeInput.value);
  });
  wlCodeInput?.addEventListener?.('focus', () => {
    updateWatchlistCodePreview(wlCodeInput.value);
  });
  document.getElementById('watchlist-add-form')?.addEventListener?.('submit', (event) => {
    event.preventDefault();
    const result = addWatchlistStock(wlCodeInput?.value ?? '', wlNameInput?.value ?? '');
    setWatchlistFeedback(result.ok
      ? `已${result.updated ? '更新' : '新增'} ${formatStockLabel(result.code, result.name)}！`
      : result.message);
    if (result.ok) {
      if (wlCodeInput) wlCodeInput.value = '';
      if (wlNameInput) wlNameInput.value = '';
      updateWatchlistCodePreview('');
    }
  });
  document.getElementById('watchlist-import-file')?.addEventListener?.('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const id = ++importRequest;
    event.target.value = '';
    try {
      const text = await file.text();
      if (id === importRequest) previewWatchlistImport(text, 'file');
    } catch {
      if (id === importRequest) setWatchlistFeedback('讀取檔案失敗，請確認檔案編碼為 UTF-8。');
    }
  });

  // 綁定手動校正基準價表單
  document.getElementById('manual-price-form')?.addEventListener?.('submit', (event) => {
    event.preventDefault();
    const input = document.getElementById('manual-price-input');
    const price = Number(Number(input.value).toFixed(2));
    if (!Number.isFinite(price) || price <= 0 || state.currentBarIndex === -1) return;

    state.manualPrices[state.chartMode][state.selectedStockCode] = price;
    input.value = '';
    state.hoveredIndex = null;
    setRuleStatus('');
    rebuildAndRenderAll();
    document.getElementById('manual-price-details').open = false;
    document.querySelector?.('#manual-price-details summary')?.focus?.();
    showToast(`基準價已校正為 ${displayLevel(price, true)}。`);
  });

  updateStockSuggestions('');
  loadTrackedStocksConfig();
  loadStaticStockNames();
  loadTwseOpenApiSnapshot();
  loadFinMindStockDict();
  loadExternalSignals();
  selectStock(state.selectedStockCode);
});
