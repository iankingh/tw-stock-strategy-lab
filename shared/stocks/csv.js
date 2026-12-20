import { normalizeStockCode } from './normalize.js';
/** @import { TrackedStockEntry } from '../tracked-stocks.js' */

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
 * 先將有表頭與無表頭的 CSV 轉成欄位物件，後續與 JSON 陣列共用驗證和去重流程。
 * @param {string} text
 * @returns {Record<string, unknown>[]}
 */
export function parseStockRows(text) {
  const rows = parseCSVCells(text);
  if (!rows.length) return [];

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

  const records = [];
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
    records.push(record);
  }
  return records;
}
