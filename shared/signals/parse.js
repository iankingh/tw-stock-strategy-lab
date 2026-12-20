/** @param {number} value @returns {number} */
export function round2(value) {
  const rounded = Number(value.toFixed(2));
  return rounded === 0 ? 0 : rounded;
}

/**
 * 將各式台灣／西元日期字串正規化為 YYYY-MM-DD。
 * @param {unknown} input
 * @returns {string|null}
 */
export function normalizeDateString(input) {
  if (typeof input !== 'string' && typeof input !== 'number') return null;
  const raw = String(input).trim();
  if (!raw || raw === '-' || raw === '--') return null;

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(raw);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  const compactMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
  if (compactMatch) {
    return `${compactMatch[1]}-${compactMatch[2]}-${compactMatch[3]}`;
  }

  // 民國年格式（如 115/11/27）
  const rocMatch = /^(\d{2,3})[-/](\d{1,2})[-/](\d{1,2})$/.exec(raw);
  if (rocMatch) {
    const year = Number(rocMatch[1]) + 1911;
    return `${year}-${rocMatch[2].padStart(2, '0')}-${rocMatch[3].padStart(2, '0')}`;
  }

  return null;
}

/**
 * 安全解析期貨報表數值（過濾 "-"、"--"、空字串、千分位與漲跌箭頭符號）。
 * @param {unknown} rawVal
 * @returns {number|null}
 */
export function parseMarketNumber(rawVal) {
  if (typeof rawVal === 'number') {
    return Number.isFinite(rawVal) ? rawVal : null;
  }
  if (typeof rawVal !== 'string') return null;
  const trimmed = rawVal.trim();
  if (!trimmed || trimmed === '-' || trimmed === '--' || trimmed === 'N/A' || trimmed === '---') {
    return null;
  }
  const negativeArrow = trimmed.includes('▼') || trimmed.includes('跌');
  const cleaned = trimmed
    .replace(/[▲△▼▽漲跌+%$,\s]/g, '')
    .trim();
  if (!cleaned || cleaned === '-' || cleaned === '+') return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return null;
  if (negativeArrow && parsed > 0) return -parsed;
  return parsed;
}
