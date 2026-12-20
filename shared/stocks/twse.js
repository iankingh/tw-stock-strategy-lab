import { BUILTIN_STOCK_SECTORS, cleanCode } from './builtin.js';
/** @import { TwseStockDayAllRow, TwseCompanyInfoRow, DynamicStockInfo, TwseQuoteSnapshot } from '../stock-dict.js' */

/**
 * 證交所官方免金鑰 OpenAPI 端點常數。
 * @type {Readonly<{ stockDayAll: string, companyInfo: string, miIndex: string, fmtqik: string }>}
 */
export const TWSE_OPENAPI_ENDPOINTS = Object.freeze({
  stockDayAll: 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL',
  companyInfo: 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L',
  miIndex: 'https://openapi.twse.com.tw/v1/exchangeReport/MI_INDEX',
  fmtqik: 'https://openapi.twse.com.tw/v1/exchangeReport/FMTQIK'
});

/**
 * 證交所／櫃買中心標準產業別代碼對照表。
 * @type {Readonly<Record<string, string>>}
 */
export const TWSE_INDUSTRY_CODE_MAP = Object.freeze({
  '01': '水泥工業',
  '02': '食品工業',
  '03': '塑膠工業',
  '04': '紡織纖維',
  '05': '電機機械',
  '06': '電器電纜',
  '07': '化學生技醫療',
  '08': '玻璃陶瓷',
  '09': '造紙工業',
  '10': '鋼鐵工業',
  '11': '橡膠工業',
  '12': '汽車工業',
  '13': '電子工業',
  '14': '建材營造業',
  '15': '航運業',
  '16': '觀光餐旅',
  '17': '金融保險業',
  '18': '貿易百貨業',
  '19': '綜合',
  '20': '其他業',
  '21': '化學工業',
  '22': '生技醫療業',
  '23': '油電燃氣業',
  '24': '半導體業',
  '25': '電腦及週邊設備業',
  '26': '光電業',
  '27': '通信網路業',
  '28': '電子零組件業',
  '29': '電子通路業',
  '30': '資訊服務業',
  '31': '其他電子業',
  '32': '文化創意業',
  '33': '農業科技業',
  '34': '電子商務',
  '35': '綠能環保',
  '36': '數位雲端',
  '37': '運動休閒',
  '38': '居家生活',
  '80': '管理股票',
  '91': '存託憑證'
});

/**
 * 解析產業別代碼或文字（支援證交所二碼產業代碼如 `'24'` -> `'半導體業'`）。
 * @param {unknown} rawSector
 * @param {string} [code]
 * @returns {string}
 */
export function resolveTwseIndustryName(rawSector, code = '') {
  const text = String(rawSector ?? '').trim();
  if (text && Object.hasOwn(TWSE_INDUSTRY_CODE_MAP, text)) {
    return TWSE_INDUSTRY_CODE_MAP[text] ?? text;
  }
  if (text && /^\d+$/.test(text)) {
    const padded = text.padStart(2, '0');
    if (Object.hasOwn(TWSE_INDUSTRY_CODE_MAP, padded)) {
      return TWSE_INDUSTRY_CODE_MAP[padded] ?? text;
    }
  }
  if (text && text !== '-' && text !== '－') return text;
  if (code && Object.hasOwn(BUILTIN_STOCK_SECTORS, code)) {
    return BUILTIN_STOCK_SECTORS[code] ?? '';
  }
  if (code.startsWith('00')) return 'ETF';
  return '';
}

/**
 * 將證交所民國日期（如 `1151201`、`115/12/01`）或西元日期（`20261201`、`2026-12-01`）轉為 ISO `YYYY-MM-DD`。
 * @param {unknown} rawDate
 * @returns {string | null}
 */
export function parseTwseDate(rawDate) {
  const text = String(rawDate ?? '').trim();
  if (!text) return null;
  const isoMatch = /^(\d{4})[-/]?(\d{2})[-/]?(\d{2})$/.exec(text);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  const rocMatch = /^(\d{2,3})[-/]?(\d{2})[-/]?(\d{2})$/.exec(text);
  if (rocMatch) {
    const year = Number(rocMatch[1]) + 1911;
    return `${year}-${rocMatch[2]}-${rocMatch[3]}`;
  }
  return null;
}

/**
 * 解析價格或成交量數值字串（容忍千分位逗號、`--`、空字串）。
 * @param {unknown} rawVal
 * @param {boolean} [allowZero]
 * @returns {number | null}
 */
function parseNumericField(rawVal, allowZero = false) {
  if (rawVal === undefined || rawVal === null) return null;
  const cleaned = String(rawVal).replaceAll(',', '').trim();
  if (!cleaned || cleaned === '--' || cleaned === '-' || cleaned === '---') return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  if (allowZero ? num < 0 : num <= 0) return null;
  return num;
}

/**
 * 解析證交所漲跌價差字串（如 `"+15.0000"`、`"-3.2000"`、`" 0.0000"`、`"X0.00"` 除權息不比較）。
 * @param {unknown} rawChange
 * @returns {number | null}
 */
function parseTwseChange(rawChange) {
  if (rawChange === undefined || rawChange === null) return null;
  const cleaned = String(rawChange).replaceAll(',', '').trim();
  if (!cleaned || cleaned === '--' || cleaned === '-' || /^[Xx]/.test(cleaned)) {
    return null;
  }
  const normalized = cleaned.replace(/^▲/, '+').replace(/^▼/, '-').replace(/\s+/g, '');
  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  return Number(num.toFixed(4));
}

/**
 * 解析證交所 `STOCK_DAY_ALL` 回傳陣列，同時產出中文名稱字典與最新收盤快照。
 * @param {ReadonlyArray<TwseStockDayAllRow | Record<string, unknown>> | null | undefined} rows
 * @returns {{ dict: Record<string, DynamicStockInfo>, quotes: Record<string, TwseQuoteSnapshot> }}
 */
export function parseTwseStockDayAll(rows) {
  /** @type {Record<string, DynamicStockInfo>} */
  const dict = {};
  /** @type {Record<string, TwseQuoteSnapshot>} */
  const quotes = {};
  if (!Array.isArray(rows)) return { dict, quotes };

  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const row = /** @type {Record<string, unknown>} */ (raw);
    const code = cleanCode(row.Code ?? row.code ?? row.SecuritiesCompanyCode);
    const name = String(row.Name ?? row.name ?? row.CompanyName ?? '').trim();
    if (!code || !name) continue;

    const market = row.SecuritiesCompanyCode ? 'tpex' : 'twse';
    const sector = resolveTwseIndustryName(row.Sector ?? row.sector ?? '', code);
    dict[code] = { name, sector, market };

    const date = parseTwseDate(row.Date ?? row.date);
    const open = parseNumericField(row.OpeningPrice ?? row.Open ?? row.open);
    const high = parseNumericField(row.HighestPrice ?? row.High ?? row.high);
    const low = parseNumericField(row.LowestPrice ?? row.Low ?? row.low);
    const close = parseNumericField(row.ClosingPrice ?? row.Close ?? row.close);
    const change = parseTwseChange(row.Change ?? row.change);
    const volume = parseNumericField(row.TradeVolume ?? row.TradingShares ?? row.volume, true);

    quotes[code] = {
      code,
      name,
      date,
      open,
      high,
      low,
      close,
      change,
      volume
    };
  }

  return { dict, quotes };
}

/**
 * 解析證交所 `opendata/t187ap03_L`（或櫃買公司基本資料）回傳陣列，擷取公司簡稱與中文產業別。
 * @param {ReadonlyArray<TwseCompanyInfoRow | Record<string, unknown>> | null | undefined} rows
 * @param {string} [defaultMarket='twse']
 * @returns {Record<string, DynamicStockInfo>}
 */
export function parseTwseCompanyInfo(rows, defaultMarket = 'twse') {
  /** @type {Record<string, DynamicStockInfo>} */
  const dict = {};
  if (!Array.isArray(rows)) return dict;

  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const row = /** @type {Record<string, unknown>} */ (raw);
    const code = cleanCode(row['公司代號'] ?? row.Code ?? row.SecuritiesCompanyCode ?? row.code);
    const name = String(
      row['公司簡稱'] ?? row.CompanyAbbreviation ?? row.Name ?? row.name ?? row['公司名稱'] ?? row.CompanyName ?? ''
    ).trim();
    if (!code || !name) continue;

    const rawIndustry = row['產業別'] ?? row.Sector ?? row.SecuritiesIndustryCode ?? row.sector ?? '';
    const sector = resolveTwseIndustryName(rawIndustry, code);
    const market = String(row.market ?? (row.SecuritiesCompanyCode ? 'tpex' : defaultMarket)).trim().toLowerCase() || defaultMarket;
    dict[code] = { name, sector, market };
  }

  return dict;
}
