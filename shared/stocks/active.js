import { validDate } from '../trading-calendar.js';
import { normalizeStockEntry } from './normalize.js';
/** @import { TrackedStockEntry, TrackedStockInput, TaiexTrackingConfig, TrackedStocksConfig } from '../tracked-stocks.js' */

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
