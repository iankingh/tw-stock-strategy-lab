import {
  DEFAULT_TAIEX_CONFIG,
  DEFAULT_TRACKED_STOCKS,
  parseEnabledFlag,
  parseTrackingDate,
  normalizeStockEntry,
  deduplicateStocks
} from './normalize.js';
import { parseStockRows } from './csv.js';
/** @import { TrackedStockEntry, TrackedStockInput, TaiexTrackingConfig, TrackedStocksConfig } from '../tracked-stocks.js' */

/**
 * 解析設定文字或物件為完整 `{ version, taiex, stocks }` 設定結構。
 * @param {string | TrackedStocksConfig | Record<string, unknown> | ReadonlyArray<TrackedStockInput>} input
 * @returns {TrackedStocksConfig}
 */
export function parseTrackedStocksConfig(input) {
  /** @type {TaiexTrackingConfig} */
  let taiex = { ...DEFAULT_TAIEX_CONFIG };
  /** @type {TrackedStockEntry[]} */
  const parsedEntries = [];

  if (typeof input === 'string') {
    const trimmed = input.replace(/^\uFEFF/, '').trim();
    if (!trimmed) {
      return { version: 1, taiex, stocks: [] };
    }
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const parsedJson = /** @type {Record<string, unknown> | ReadonlyArray<TrackedStockInput>} */ (JSON.parse(trimmed));
      return parseTrackedStocksConfig(parsedJson);
    }

    return parseTrackedStocksConfig(parseStockRows(trimmed));
  }

  if (Array.isArray(input)) {
    for (const raw of input) {
      const entry = normalizeStockEntry(raw);
      if (entry.code === 'TAIEX') {
        taiex = {
          code: 'TAIEX',
          name: entry.name || DEFAULT_TAIEX_CONFIG.name,
          enName: entry.enName || DEFAULT_TAIEX_CONFIG.enName,
          sector: entry.sector || DEFAULT_TAIEX_CONFIG.sector,
          startDate: entry.startDate || DEFAULT_TAIEX_CONFIG.startDate,
          enabled: entry.enabled
        };
      } else {
        parsedEntries.push(entry);
      }
    }
    return { version: 1, taiex, stocks: deduplicateStocks(parsedEntries) };
  }

  if (!input || typeof input !== 'object') {
    throw new Error('無效的追蹤股票設定格式');
  }

  const obj = /** @type {Record<string, unknown>} */ (input);
  if (obj.taiex && typeof obj.taiex === 'object') {
    const rawTaiex = /** @type {Record<string, unknown>} */ (obj.taiex);
    taiex = {
      code: 'TAIEX',
      name: String(rawTaiex.name ?? DEFAULT_TAIEX_CONFIG.name).trim() || DEFAULT_TAIEX_CONFIG.name,
      enName: String(rawTaiex.enName ?? DEFAULT_TAIEX_CONFIG.enName).trim() || DEFAULT_TAIEX_CONFIG.enName,
      sector: String(rawTaiex.sector ?? DEFAULT_TAIEX_CONFIG.sector).trim() || DEFAULT_TAIEX_CONFIG.sector,
      startDate: parseTrackingDate(rawTaiex.startDate ?? DEFAULT_TAIEX_CONFIG.startDate) || DEFAULT_TAIEX_CONFIG.startDate,
      enabled: parseEnabledFlag(rawTaiex.enabled)
    };
  }

  const rawList = obj.stocks ?? obj.trackedStocks ?? obj.items;
  if (!Array.isArray(rawList)) {
    throw new Error('JSON 追蹤清單缺少 stocks 陣列');
  }

  for (const raw of rawList) {
    const entry = normalizeStockEntry(raw);
    if (entry.code === 'TAIEX') {
      taiex = {
        code: 'TAIEX',
        name: entry.name || taiex.name,
        enName: entry.enName || taiex.enName,
        sector: entry.sector || taiex.sector,
        startDate: entry.startDate || taiex.startDate,
        enabled: entry.enabled
      };
    } else {
      parsedEntries.push(entry);
    }
  }

  const version = typeof obj.version === 'number' && Number.isFinite(obj.version) ? obj.version : 1;
  /** @type {TrackedStockEntry[] | undefined} */
  let retiredStocks;
  if (Array.isArray(obj.retiredStocks)) {
    retiredStocks = obj.retiredStocks
      .map(item => normalizeStockEntry(/** @type {TrackedStockInput} */ (item)))
      .filter(entry => entry.code !== 'TAIEX');
  }
  return {
    version,
    taiex,
    stocks: deduplicateStocks(parsedEntries),
    ...(retiredStocks ? { retiredStocks } : {})
  };
}

/**
 * 自動辨識並解析 JSON（`{ stocks: [...] }` 或 `[...]`）或 CSV 文字，回傳正規化後的個股陣列。
 * @param {string} text
 * @returns {TrackedStockEntry[]}
 */
export function parseTrackedStocksText(text) {
  return parseTrackedStocksConfig(text).stocks;
}

/** @param {string | null} jsonText @param {string | null} csvText */
export function resolveTrackingConfig(jsonText, csvText) {
  const baseConfig = jsonText?.trim()
    ? parseTrackedStocksConfig(jsonText)
    : { version: 1, taiex: { ...DEFAULT_TAIEX_CONFIG }, stocks: DEFAULT_TRACKED_STOCKS.map(item => ({ ...item })) };

  if (csvText?.trim()) {
    const csvConfig = parseTrackedStocksConfig(csvText);
    const csvHasExplicitTaiex = /(?:^|\r?\n)\s*"?TAIEX"?\s*(?:,|$)/i.test(csvText);
    return {
      version: baseConfig.version,
      taiex: csvHasExplicitTaiex ? csvConfig.taiex : baseConfig.taiex,
      stocks: csvConfig.stocks,
      ...(baseConfig.retiredStocks ? { retiredStocks: baseConfig.retiredStocks } : {})
    };
  }
  return baseConfig;
}
