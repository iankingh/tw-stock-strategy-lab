/**
 * 集中式觀察與排程追蹤股票設定解析、正規化、CSV/JSON 序列化與交易日啟用篩選模組。
 * 純標準 ES Module（不依賴檔案系統模組），供瀏覽器工作站與 Node 排程腳本共用。
 */

/**
 * @typedef {object} TrackedStockEntry
 * @property {string} code
 * @property {string} name
 * @property {string} enName
 * @property {string} sector
 * @property {string} startDate
 * @property {string} [endDate]
 * @property {boolean} enabled
 * @property {number | null} basePrice
 * @property {number | null} peakPrice
 * @property {number | null} dipPrice
 */

/**
 * @typedef {object} TaiexTrackingConfig
 * @property {string} code
 * @property {string} name
 * @property {string} enName
 * @property {string} sector
 * @property {string} startDate
 * @property {boolean} enabled
 */

/**
 * @typedef {object} TrackedStocksConfig
 * @property {number} version
 * @property {TaiexTrackingConfig} taiex
 * @property {TrackedStockEntry[]} stocks
 * @property {TrackedStockEntry[]} [retiredStocks]
 */

/**
 * @typedef {Record<string, unknown> | TrackedStockEntry | string} TrackedStockInput
 */

export {
  DEFAULT_TAIEX_CONFIG,
  DEFAULT_TRACKED_STOCKS,
  normalizeStockCode,
  normalizeStockEntry
} from './stocks/normalize.js';
export { parseTrackedStocksConfig, parseTrackedStocksText, resolveTrackingConfig } from './stocks/config.js';
export {
  escapeCSVCell,
  serializeStockList,
  serializeTrackedStocksCSV,
  serializeTrackedStocksJSON
} from './stocks/serialization.js';
export { activeTrackedCodesForDate } from './stocks/active.js';
