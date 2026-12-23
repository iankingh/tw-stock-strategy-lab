import { DEFAULT_TAIEX_CONFIG, normalizeStockEntry, deduplicateStocks } from './normalize.js';
import { parseTrackedStocksConfig } from './config.js';
/** @import { TrackedStockInput, TrackedStocksConfig } from '../tracked-stocks.js' */

/**
 * 處理單一 CSV 儲存格轉義。
 * @param {string | number | boolean | null | undefined} value
 * @returns {string}
 */
export function escapeCSVCell(value) {
  if (value === null || value === undefined) return '';
  const raw = String(value);
  const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(raw) && !/^[+-]?\d+(?:\.\d+)?$/.test(raw)
    ? `'${raw}`
    : raw;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * 匯出可直接用於正式追蹤的兩欄清單。
 * @param {Array<{ code: string, name: string }>} entries
 * @param {string} format
 */
export function serializeStockList(entries, format) {
  const stocks = entries.map(({ code, name }) => ({ code, name }));
  if (format === 'json') return JSON.stringify(stocks, null, 2) + '\n';
  const rows = stocks.map(({ code, name }) => [code, name].map(escapeCSVCell).join(','));
  return ['code,name', ...rows].join('\n') + '\n';
}

/**
 * 將觀察／追蹤個股陣列序列化為標準 CSV 字串。
 * @param {ReadonlyArray<TrackedStockInput>} entries
 * @returns {string}
 */
export function serializeTrackedStocksCSV(entries) {
  const normalized = deduplicateStocks(entries.map(item => normalizeStockEntry(item)));
  const header = 'code,name,enName,sector,startDate,enabled,basePrice,peakPrice,dipPrice,endDate';
  const lines = [header];
  for (const item of normalized) {
    lines.push([
      item.code,
      item.name,
      item.enName,
      item.sector,
      item.startDate,
      item.enabled ? 'true' : 'false',
      item.basePrice ?? '',
      item.peakPrice ?? '',
      item.dipPrice ?? '',
      item.endDate ?? ''
    ].map(escapeCSVCell).join(','));
  }
  return lines.join('\n') + '\n';
}

/**
 * 將觀察／追蹤個股陣列（或完整設定物件）序列化為標準 JSON 字串。
 * @param {ReadonlyArray<TrackedStockInput> | TrackedStocksConfig} entriesOrConfig
 * @returns {string}
 */
export function serializeTrackedStocksJSON(entriesOrConfig) {
  const config = Array.isArray(entriesOrConfig)
    ? {
        version: 1,
        taiex: { ...DEFAULT_TAIEX_CONFIG },
        stocks: deduplicateStocks(entriesOrConfig.map(item => normalizeStockEntry(item)))
      }
    : parseTrackedStocksConfig(/** @type {Record<string, unknown>} */ (entriesOrConfig));
  return JSON.stringify(config, null, 2) + '\n';
}
