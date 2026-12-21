import { BUILTIN_STOCK_NAMES } from './names.js';
import { BUILTIN_STOCK_SECTORS, BUILTIN_TPEX_CODES, cleanCode } from './builtin.js';
import { resolveTwseIndustryName } from './twse.js';
/** @import { DynamicStockInfo, StockMetaLike, ResolvedStockMeta, StockSuggestion, StockLookupOptions } from '../stock-dict.js' */

/**
 * 相容解析 `data/tw-stock-names.json` 靜態檔內容（支援字串或物件、`{ stocks: {...} }` 或扁平映射）。
 * @param {unknown} payload
 * @returns {Record<string, DynamicStockInfo>}
 */
export function parseStockNamesPayload(payload) {
  /** @type {Record<string, DynamicStockInfo>} */
  const dict = {};
  if (!payload) return dict;

  /** @type {unknown} */
  let root = payload;
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed) return dict;
    try {
      root = JSON.parse(trimmed);
    } catch {
      return dict;
    }
  }
  if (!root || typeof root !== 'object' || Array.isArray(root)) return dict;

  const container = /** @type {Record<string, unknown>} */ (root);
  const stocksObj = (container.stocks && typeof container.stocks === 'object' && !Array.isArray(container.stocks))
    ? /** @type {Record<string, unknown>} */ (container.stocks)
    : (container.dict && typeof container.dict === 'object' && !Array.isArray(container.dict))
      ? /** @type {Record<string, unknown>} */ (container.dict)
      : container;

  for (const [rawKey, rawVal] of Object.entries(stocksObj)) {
    if (rawKey === 'updatedAt' || rawKey === 'source' || rawKey === 'version') continue;
    const code = cleanCode(rawKey);
    if (!code) continue;

    if (typeof rawVal === 'string') {
      const name = rawVal.trim();
      if (!name) continue;
      dict[code] = {
        name,
        sector: resolveTwseIndustryName('', code),
        market: BUILTIN_TPEX_CODES.has(code) ? 'tpex' : 'twse'
      };
      continue;
    }

    if (rawVal && typeof rawVal === 'object') {
      const item = /** @type {Record<string, unknown>} */ (rawVal);
      const name = String(item.name ?? item.stock_name ?? '').trim();
      if (!name) continue;
      const sector = resolveTwseIndustryName(item.sector ?? item.industry_category ?? '', code);
      const market = String(item.market ?? item.type ?? (BUILTIN_TPEX_CODES.has(code) ? 'tpex' : 'twse')).trim().toLowerCase();
      dict[code] = { name, sector, market };
    }
  }

  return dict;
}

/**
 * 從字串或物件結構抽取 `{ name, enName, sector, market }`。
 * @param {string | StockMetaLike | DynamicStockInfo | undefined | null} entry
 * @returns {{ name: string, enName: string, sector: string, market: string }}
 */
function unpackMeta(entry) {
  if (!entry) return { name: '', enName: '', sector: '', market: '' };
  if (typeof entry === 'string') return { name: entry.trim(), enName: '', sector: '', market: '' };
  return {
    name: String(entry.name ?? '').trim(),
    enName: 'enName' in entry ? String(entry.enName ?? '').trim() : '',
    sector: String(entry.sector ?? '').trim(),
    market: 'market' in entry ? String(entry.market ?? '').trim().toLowerCase() : ''
  };
}

/**
 * 自物件字典或陣列中依股票代號查詢對應欄位。
 * @param {Record<string, string | StockMetaLike | DynamicStockInfo> | ReadonlyArray<StockMetaLike> | null | undefined} source
 * @param {string} code
 * @returns {{ name: string, enName: string, sector: string, market: string }}
 */
function lookupFromSource(source, code) {
  if (!source) return { name: '', enName: '', sector: '', market: '' };
  if (Array.isArray(source)) {
    const found = source.find(item => item && cleanCode(item.code) === code);
    return unpackMeta(found);
  }
  const mapRecord = /** @type {Record<string, string | StockMetaLike | DynamicStockInfo>} */ (source);
  if (Object.hasOwn(mapRecord, code)) {
    return unpackMeta(mapRecord[code]);
  }
  return { name: '', enName: '', sector: '', market: '' };
}

/**
 * 合併自訂名稱、預設清單、動態證交所／FinMind 字典與內建字典，解析完整股票顯示資訊。
 * @param {string} code
 * @param {StockLookupOptions} [options]
 * @returns {ResolvedStockMeta}
 */
export function resolveStockMeta(code, options = {}) {
  const normalized = cleanCode(code);
  if (normalized === 'TAIEX') {
    return {
      code: 'TAIEX',
      name: '台灣加權指數',
      enName: 'TAIEX',
      sector: '大盤加權指數',
      market: 'twse',
      isKnown: true
    };
  }

  const custom = lookupFromSource(options.customNames, normalized);
  const preset = lookupFromSource(options.presets, normalized);
  const dynamic = lookupFromSource(options.dynamicDict, normalized);
  const hasBuiltin = Object.hasOwn(BUILTIN_STOCK_NAMES, normalized);
  const builtinName = hasBuiltin ? (BUILTIN_STOCK_NAMES[normalized] ?? '') : '';
  const builtinSector = Object.hasOwn(BUILTIN_STOCK_SECTORS, normalized) ? (BUILTIN_STOCK_SECTORS[normalized] ?? '') : '';
  const builtinMarket = hasBuiltin ? (BUILTIN_TPEX_CODES.has(normalized) ? 'tpex' : 'twse') : '';

  const foundName = [custom.name, preset.name, dynamic.name, builtinName].find(name => name && name !== normalized);
  const enName = custom.enName || preset.enName || dynamic.enName || '';
  const sector = custom.sector || preset.sector || dynamic.sector || builtinSector || '台股觀測標的';
  const market = custom.market || preset.market || dynamic.market || builtinMarket || '';

  return {
    code: normalized,
    name: foundName || normalized,
    enName,
    sector,
    market,
    isKnown: Boolean(foundName)
  };
}

/**
 * 將來源集合中的所有股票代號匯入候選池。
 * @param {Set<string>} pool
 * @param {Record<string, unknown> | ReadonlyArray<StockMetaLike> | null | undefined} source
 */
function collectCodes(pool, source) {
  if (!source) return;
  if (Array.isArray(source)) {
    for (const item of source) {
      const c = cleanCode(item?.code);
      if (c && c !== 'TAIEX') pool.add(c);
    }
    return;
  }
  for (const key of Object.keys(source)) {
    const c = cleanCode(key);
    if (c && c !== 'TAIEX') pool.add(c);
  }
}

/**
 * 依部分股票代號或中文名稱關鍵字（如 `台積`、`友達`、`0050`、`2409 友達`）反查建議清單。
 * @param {string} query
 * @param {StockLookupOptions} [options]
 * @returns {StockSuggestion[]}
 */
export function searchStockSuggestions(query, options = {}) {
  return createStockSearch(options)(query, options.limit);
}

/** 只在來源更新時重建名稱與排序優先權。
 * @param {StockLookupOptions} [options]
 */
export function createStockSearch(options = {}) {
  /** @type {Set<string>} */
  const codes = new Set(Object.keys(BUILTIN_STOCK_NAMES));
  collectCodes(codes, options.presets);
  collectCodes(codes, options.customNames);
  collectCodes(codes, options.dynamicDict);
  if (options.includeTaiex) codes.add('TAIEX');

  /** @type {Set<string>} */
  const priorityCodes = new Set();
  collectCodes(priorityCodes, options.presets);
  collectCodes(priorityCodes, options.customNames);

  /** @type {Array<StockSuggestion & {priority:number, nameLower:string, enLower:string}>} */
  const index = [];
  for (const code of codes) {
    const meta = resolveStockMeta(code, options);
    if (!meta.isKnown) continue;
    const priority = priorityCodes.has(code) ? 2 : (Object.hasOwn(BUILTIN_STOCK_NAMES, code) ? 1 : 0);
    index.push({ code, name: meta.name, sector: meta.sector, priority,
      nameLower: meta.name.toLowerCase(), enLower: meta.enName.toLowerCase() });
  }
  /** @param {string} query @param {number} [limit] */
  return function search(query, limit = 10) {
    const rawQuery = String(query ?? '').trim();
    if (!rawQuery) return [];

    const maxResults = typeof limit === 'number' && Number.isFinite(limit) && limit > 0
      ? Math.floor(limit)
      : 10;

    // 支援「2409 友達」或「2330.TW」等複合輸入格式
    const cleanedFull = rawQuery.replace(/\.(TW|TWO)$/i, '').trim();
    const tokens = cleanedFull.split(/\s+/).filter(Boolean);
    const qUpper = cleanedFull.toUpperCase();
    const qLower = cleanedFull.toLowerCase();
    const firstTokenUpper = (tokens[0] ?? '').replace(/\.(TW|TWO)$/i, '').toUpperCase();
    const secondToken = tokens.slice(1).join(' ');

    /** @type {Array<{ score: number, priority: number, item: StockSuggestion }>} */
    const matches = [];

    for (const { code, name, sector, priority, nameLower, enLower } of index) {
      let score = 0;
      if (code === qUpper || (tokens.length > 1 && code === firstTokenUpper && (!secondToken || name.includes(secondToken)))) {
        score = 100;
      } else if (name === cleanedFull || nameLower === qLower) {
        score = 95;
      } else if (code.startsWith(qUpper)) {
        score = 80;
      } else if (name.startsWith(cleanedFull) || nameLower.startsWith(qLower)) {
        score = 72;
      } else if (name.includes(cleanedFull) || nameLower.includes(qLower)) {
        score = 62;
      } else if (enLower && (enLower === qLower || enLower.startsWith(qLower))) {
        score = 52;
      } else if (code.includes(qUpper)) {
        score = 45;
      } else if (enLower && enLower.includes(qLower)) {
        score = 35;
      }

      if (score > 0) {
        matches.push({
          score,
          priority,
          item: { code, name, sector }
        });
      }
    }

    matches.sort((a, b) =>
      b.score - a.score ||
      b.priority - a.priority ||
      a.item.code.length - b.item.code.length ||
      a.item.code.localeCompare(b.item.code)
    );

    return matches.slice(0, maxResults).map(entry => entry.item);
  };
}
