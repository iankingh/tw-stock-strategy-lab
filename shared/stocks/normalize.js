import stockDefaults from '../../data/stock-defaults.json' with { type: 'json' };
import stockList from '../../data/tracked-stocks.json' with { type: 'json' };
import { validDate } from '../trading-calendar.js';
import { resolveStockMeta } from './search.js';
import { cleanCode } from './builtin.js';
/** @import { TrackedStockEntry, TrackedStockInput, TaiexTrackingConfig } from '../tracked-stocks.js' */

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
  const cleaned = cleanCode(rawCode);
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
export function parseEnabledFlag(rawEnabled) {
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
export function parseTrackingDate(rawDate, label = '啟用') {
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

/**
 * 依 `code` 去重並過濾 `TAIEX`，保留首次出現順序並以較後出現的設定覆蓋同代號項目。
 * @param {ReadonlyArray<TrackedStockEntry>} entries
 * @returns {TrackedStockEntry[]}
 */
export function deduplicateStocks(entries) {
  /** @type {Map<string, TrackedStockEntry>} */
  const byCode = new Map();
  for (const entry of entries) {
    if (entry.code === 'TAIEX') continue;
    byCode.set(entry.code, entry);
  }
  return [...byCode.values()];
}
