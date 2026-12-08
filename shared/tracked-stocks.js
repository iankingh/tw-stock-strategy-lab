import stockDefaults from '../data/stock-defaults.json' with { type: 'json' };
import stockList from '../data/tracked-stocks.json' with { type: 'json' };
import { validDate } from './trading-calendar.js';
import { resolveStockMeta } from './stock-dict.js';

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

/** @type {Readonly<TaiexTrackingConfig>} */
export const DEFAULT_TAIEX_CONFIG = Object.freeze({
  code: 'TAIEX', name: '台灣加權指數', enName: 'TAIEX', sector: '大盤加權指數',
  startDate: '2026-11-27', enabled: true
});

/** @type {Map<string, Partial<TrackedStockEntry>>} */
const defaultsByCode = new Map(Object.entries(stockDefaults));

/** @type {ReadonlyArray<Readonly<TrackedStockEntry>>} */
export const DEFAULT_TRACKED_STOCKS = Object.freeze(stockList.map(item => Object.freeze(normalizeStockEntry(item))));

/**
 * 正規化並驗證台股／ETF 代號或 `TAIEX`。無效時回傳空字串。
 * @param {unknown} rawCode
 * @returns {string}
 */
export function normalizeStockCode(rawCode) {
  const cleaned = String(rawCode ?? '').trim().replace(/\.(TW|TWO)$/i, '').toUpperCase();
  if (cleaned === 'TAIEX') return 'TAIEX';
  return /^\d{4,6}[A-Z]?$/.test(cleaned) ? cleaned : '';
}

/**
 * 解析可選正數價格欄位。
 * @param {unknown} rawValue
 * @param {number | null} fallback
 * @returns {number | null}
 */
function parseOptionalPrice(rawValue, fallback) {
  if (rawValue === undefined || rawValue === null) return fallback;
  const text = String(rawValue).replaceAll(',', '').trim();
  if (text === '' || text === '-' || text === 'null') return fallback;
  const num = Number(text);
  return Number.isFinite(num) && num > 0 ? Number(num.toFixed(2)) : fallback;
}

/**
 * 解析啟用狀態（預設為 `true`）。
 * @param {unknown} rawEnabled
 * @returns {boolean}
 */
function parseEnabledFlag(rawEnabled) {
  if (rawEnabled === undefined || rawEnabled === null) return true;
  if (typeof rawEnabled === 'boolean') return rawEnabled;
  if (typeof rawEnabled === 'number') return rawEnabled !== 0;
  const normalized = String(rawEnabled).trim().toLowerCase();
  if (normalized === '') return true;
  if (['false', '0', 'no', 'n', 'off', '停用', '否', '關閉'].includes(normalized)) return false;
  if (['true', '1', 'yes', 'y', 'on', '啟用', '是', '開啟'].includes(normalized)) return true;
  return Boolean(rawEnabled);
}

/**
 * 解析並驗證選填追蹤日期（支援 `YYYY-MM-DD` 或 `YYYY/MM/DD`）。
 * @param {unknown} rawDate
 * @param {string} [label]
 * @returns {string}
 */
function parseTrackingDate(rawDate, label = '啟用') {
  const text = String(rawDate ?? '').trim().replaceAll('/', '-');
  if (!text || text === '-' || text === 'null') return '';
  if (!validDate(text)) {
    throw new Error(`無效的${label}日期：${String(rawDate)}`);
  }
  return text;
}

/**
 * 正規化單筆追蹤股票設定項目。
 * @param {TrackedStockInput} raw
 * @returns {TrackedStockEntry}
 */
export function normalizeStockEntry(raw) {
  if (typeof raw === 'string') {
    return normalizeStockEntry({ code: raw });
  }
  if (!raw || typeof raw !== 'object') {
    throw new Error('無效的股票設定項目');
  }
  const obj = /** @type {Record<string, unknown>} */ (raw);
  const rawCode = obj.code ?? obj.stock_id ?? obj.symbol ?? obj['股票代號'] ?? obj['證券代號'] ?? obj['代號'] ?? obj['代碼'];
  const code = normalizeStockCode(rawCode);
  if (!code) {
    throw new Error(`無效的股票代號：${String(rawCode ?? '')}`);
  }

  const preset = defaultsByCode.get(code);
  const meta = resolveStockMeta(code, { presets: stockList });

  const rawName = String(obj.name ?? obj.stock_name ?? obj['中文名稱'] ?? obj['股票名稱'] ?? obj['名稱'] ?? '').trim();
  const rawEnName = String(obj.enName ?? obj.en_name ?? obj['英文名稱'] ?? '').trim();
  const rawSector = String(obj.sector ?? obj.industry_category ?? obj['產業分類'] ?? obj['產業'] ?? '').trim();
  const rawStartDate = obj.startDate ?? obj.start_date ?? obj['啟用日'] ?? obj['起算日'] ?? obj['開始日期'];
  const startDate = parseTrackingDate(rawStartDate ?? preset?.startDate);
  const endDate = parseTrackingDate(obj.endDate ?? obj.end_date ?? obj['最後追蹤日'], '最後追蹤');
  if (startDate && endDate && endDate < startDate) {
    throw new Error(`最後追蹤日早於啟用日：${code}`);
  }
  const rawEnabled = obj.enabled ?? obj.active ?? obj['啟用'] ?? obj['是否啟用'] ?? obj['狀態'];

  return {
    code,
    name: rawName || meta.name || code,
    enName: rawEnName || preset?.enName || meta.enName || '',
    sector: rawSector || preset?.sector || meta.sector || '台股觀測標的',
    startDate,
    ...(endDate ? { endDate } : {}),
    enabled: parseEnabledFlag(rawEnabled),
    basePrice: parseOptionalPrice(obj.basePrice ?? obj.base_price ?? obj['基準價'], preset?.basePrice ?? null),
    peakPrice: parseOptionalPrice(obj.peakPrice ?? obj.peak_price ?? obj['高點價'], preset?.peakPrice ?? null),
    dipPrice: parseOptionalPrice(obj.dipPrice ?? obj.dip_price ?? obj['低點價'], preset?.dipPrice ?? null)
  };
}

/** @type {Readonly<Record<string, keyof TrackedStockEntry>>} */
const CSV_HEADER_ALIASES = Object.freeze({
  code: 'code',
  stock_id: 'code',
  symbol: 'code',
  id: 'code',
  '股票代號': 'code',
  '證券代號': 'code',
  '股票代碼': 'code',
  '代號': 'code',
  '代碼': 'code',
  name: 'name',
  stock_name: 'name',
  title: 'name',
  '中文名稱': 'name',
  '股票名稱': 'name',
  '證券名稱': 'name',
  '名稱': 'name',
  '股名': 'name',
  enname: 'enName',
  en_name: 'enName',
  englishname: 'enName',
  '英文名稱': 'enName',
  '英文名': 'enName',
  sector: 'sector',
  category: 'sector',
  industry: 'sector',
  industry_category: 'sector',
  '產業分類': 'sector',
  '產業': 'sector',
  '類別': 'sector',
  '分類': 'sector',
  startdate: 'startDate',
  start_date: 'startDate',
  since: 'startDate',
  '啟用日': 'startDate',
  '起算日': 'startDate',
  '開始日期': 'startDate',
  '追蹤起日': 'startDate',
  enddate: 'endDate',
  end_date: 'endDate',
  '最後追蹤日': 'endDate',
  enabled: 'enabled',
  active: 'enabled',
  '啟用': 'enabled',
  '是否啟用': 'enabled',
  '狀態': 'enabled',
  baseprice: 'basePrice',
  base_price: 'basePrice',
  '基準價': 'basePrice',
  peakprice: 'peakPrice',
  peak_price: 'peakPrice',
  '高點價': 'peakPrice',
  dipprice: 'dipPrice',
  dip_price: 'dipPrice',
  '低點價': 'dipPrice'
});

/**
 * 解析 CSV 字串為二維欄位陣列（支援雙引號跳脫與 CRLF）。
 * @param {string} csv
 * @returns {string[][]}
 */
function parseCSVCells(csv) {
  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let row = [];
  let field = '';
  let quoted = false;
  let closed = false;

  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (quoted) {
      if (ch !== '"') {
        field += ch;
      } else if (csv[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
      continue;
    }
    if (ch === ',' || ch === '\n' || ch === '\r') {
      row.push(field);
      if (ch !== ',') {
        if (row.length > 1 || field.trim() !== '') rows.push(row);
        row = [];
        if (ch === '\r' && csv[i + 1] === '\n') i++;
      }
      field = '';
      closed = false;
    } else if (ch === '"' && !field && !closed) {
      quoted = true;
    } else if (closed || ch === '"') {
      throw new Error('CSV 引號格式不正確');
    } else {
      field += ch;
    }
  }
  if (quoted) throw new Error('CSV 引號未閉合');
  if (field.trim() !== '' || closed || row.length > 0) {
    rows.push([...row, field]);
  }
  return rows.filter(r => !r[0]?.trim().startsWith('#'));
}

/**
 * 依 `code` 去重並過濾 `TAIEX`，保留首次出現順序並以較後出現的設定覆蓋同代號項目。
 * @param {ReadonlyArray<TrackedStockEntry>} entries
 * @returns {TrackedStockEntry[]}
 */
function deduplicateStocks(entries) {
  /** @type {Map<string, TrackedStockEntry>} */
  const byCode = new Map();
  for (const entry of entries) {
    if (entry.code === 'TAIEX') continue;
    byCode.set(entry.code, entry);
  }
  return [...byCode.values()];
}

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

    const rows = parseCSVCells(trimmed);
    if (rows.length === 0) {
      return { version: 1, taiex, stocks: [] };
    }

    const firstRow = rows[0];
    const mappedHeaders = firstRow.map(cell => {
      const key = cell.trim().toLowerCase();
      const rawKey = cell.trim();
      return CSV_HEADER_ALIASES[key] ?? CSV_HEADER_ALIASES[rawKey] ?? null;
    });

    /** @type {Array<keyof TrackedStockEntry | null>} */
    let columnKeys;
    /** @type {string[][]} */
    let dataRows;

    if (mappedHeaders.includes('code')) {
      columnKeys = mappedHeaders;
      dataRows = rows.slice(1);
    } else if (normalizeStockCode(firstRow[0])) {
      // 支援無表頭簡寫 CSV：代號,名稱,產業分類,啟用日,啟用
      columnKeys = ['code', 'name', 'sector', 'startDate', 'enabled', 'basePrice', 'peakPrice', 'dipPrice'];
      dataRows = rows;
    } else {
      throw new Error('CSV 表頭缺少股票代號（code／股票代號）欄位');
    }

    for (const cells of dataRows) {
      if (cells.every(c => c.trim() === '')) continue;
      /** @type {Record<string, unknown>} */
      const record = {};
      for (let i = 0; i < columnKeys.length; i++) {
        const col = columnKeys[i];
        if (col && i < cells.length) {
          record[col] = cells[i];
        }
      }
      const entry = normalizeStockEntry(record);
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

    return {
      version: 1,
      taiex,
      stocks: deduplicateStocks(parsedEntries)
    };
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

/**
 * 處理單一 CSV 儲存格轉義。
 * @param {string | number | boolean | null | undefined} value
 * @returns {string}
 */
export function escapeCSVCell(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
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

/**
 * 依指定交易日回傳當日應納入追蹤／稽核的股票代號清單（含已達啟用日的大盤 `TAIEX`）。
 * 回傳啟用且指定交易日在追蹤期間內的標的，包含啟用日與最後追蹤日。
 *
 * @param {TrackedStocksConfig | ReadonlyArray<TrackedStockInput>} configOrEntries
 * @param {string} dateStr
 * @param {string | null} [taiexStartDate='2026-11-27']
 * @returns {string[]}
 */
export function activeTrackedCodesForDate(configOrEntries, dateStr, taiexStartDate) {
  const normalizedDate = String(dateStr ?? '').trim().replaceAll('/', '-');
  if (!validDate(normalizedDate)) return [];

  /** @type {TrackedStockEntry[]} */
  let normalizedStocks;
  /** @type {TaiexTrackingConfig | null} */
  let taiexConfig = null;

  if (Array.isArray(configOrEntries)) {
    normalizedStocks = configOrEntries.map(item => normalizeStockEntry(item));
  } else {
    const cfg = /** @type {TrackedStocksConfig | null | undefined} */ (configOrEntries);
    const stocks = (cfg?.stocks ?? []).map(item => normalizeStockEntry(item));
    const retired = (cfg?.retiredStocks ?? [])
      .map(item => normalizeStockEntry(item))
      .filter(entry => Boolean(entry.endDate) && normalizedDate <= /** @type {string} */ (entry.endDate));
    normalizedStocks = retired.length ? [...retired, ...stocks].sort((a, b) => a.code.localeCompare(b.code)) : stocks;
    taiexConfig = cfg?.taiex ?? null;
  }

  const taiexEnabled = taiexConfig ? taiexConfig.enabled !== false : true;
  const effectiveTaiexStart = taiexStartDate !== undefined
    ? taiexStartDate
    : (taiexConfig?.startDate ?? '2026-11-27');

  /** @type {string[]} */
  const activeCodes = [];
  /** @type {Set<string>} */
  const seen = new Set();

  for (const entry of normalizedStocks) {
    if (entry.code === 'TAIEX') continue;
    if (entry.enabled === false) continue;
    if (entry.startDate && normalizedDate < entry.startDate) continue;
    if (entry.endDate && normalizedDate > entry.endDate) continue;
    if (!seen.has(entry.code)) {
      seen.add(entry.code);
      activeCodes.push(entry.code);
    }
  }

  if (taiexEnabled && effectiveTaiexStart && normalizedDate >= effectiveTaiexStart) {
    activeCodes.push('TAIEX');
  }

  return activeCodes;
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
