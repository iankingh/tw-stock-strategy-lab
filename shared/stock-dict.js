/**
 * 台股代碼對應中文名稱字典、證交所 OpenAPI／FinMind 解析與關鍵字搜尋模組。
 * 純標準 ES Module（不依賴檔案系統模組），供瀏覽器工作站與 Node 排程腳本共用。
 */

/**
 * @typedef {object} FinMindStockInfoRow
 * @property {string} [code]
 * @property {string} [stock_id]
 * @property {string} [stock_name]
 * @property {string} [industry_category]
 * @property {string} [type]
 * @property {string} [date]
 * @property {string} [name]
 * @property {string} [sector]
 * @property {string} [market]
 */

/**
 * @typedef {object} TwseStockDayAllRow
 * @property {string} [Date]
 * @property {string} [Code]
 * @property {string} [Name]
 * @property {string} [TradeVolume]
 * @property {string} [TradeValue]
 * @property {string} [OpeningPrice]
 * @property {string} [HighestPrice]
 * @property {string} [LowestPrice]
 * @property {string} [ClosingPrice]
 * @property {string} [Change]
 * @property {string} [Transaction]
 */

/**
 * @typedef {object} TwseCompanyInfoRow
 * @property {string} [公司代號]
 * @property {string} [公司簡稱]
 * @property {string} [公司名稱]
 * @property {string} [產業別]
 * @property {string} [Code]
 * @property {string} [Name]
 * @property {string} [Sector]
 * @property {string} [SecuritiesCompanyCode]
 * @property {string} [CompanyAbbreviation]
 * @property {string} [CompanyName]
 * @property {string} [SecuritiesIndustryCode]
 */

/**
 * @typedef {object} DynamicStockInfo
 * @property {string} name
 * @property {string} sector
 * @property {string} market
 */

/**
 * @typedef {object} TwseQuoteSnapshot
 * @property {string} code
 * @property {string} name
 * @property {string | null} date
 * @property {number | null} open
 * @property {number | null} high
 * @property {number | null} low
 * @property {number | null} close
 * @property {number | null} change
 * @property {number | null} volume
 */

/**
 * @typedef {object} StockMetaLike
 * @property {string} [code]
 * @property {string} [name]
 * @property {string} [enName]
 * @property {string} [sector]
 * @property {string} [market]
 */

/**
 * @typedef {object} ResolvedStockMeta
 * @property {string} code
 * @property {string} name
 * @property {string} enName
 * @property {string} sector
 * @property {string} market
 * @property {boolean} isKnown
 */

/**
 * @typedef {object} StockSuggestion
 * @property {string} code
 * @property {string} name
 * @property {string} sector
 */

/**
 * @typedef {object} StockLookupOptions
 * @property {Record<string, string | StockMetaLike> | null} [customNames]
 * @property {Record<string, string | StockMetaLike> | ReadonlyArray<StockMetaLike> | null} [presets]
 * @property {Record<string, string | DynamicStockInfo | StockMetaLike> | null} [dynamicDict]
 * @property {number} [limit]
 * @property {boolean} [includeTaiex]
 */

export { BUILTIN_STOCK_NAMES } from './stocks/names.js';
export { BUILTIN_STOCK_SECTORS } from './stocks/builtin.js';
export {
  TWSE_OPENAPI_ENDPOINTS,
  TWSE_INDUSTRY_CODE_MAP,
  resolveTwseIndustryName,
  parseTwseDate,
  parseNumericField,
  parseTwseStockDayAll,
  parseTwseCompanyInfo
} from './stocks/twse.js';
export { parseFinMindStockInfo } from './stocks/finmind.js';
export { parseStockNamesPayload, resolveStockMeta, createStockSearch, searchStockSuggestions } from './stocks/search.js';
