import { cleanCode } from './builtin.js';
/** @import { FinMindStockInfoRow, DynamicStockInfo } from '../stock-dict.js' */

/**
 * 計算市場別同日優先序：上市櫃（`twse` / `tpex`）優先於興櫃（`emerging`）。
 * @param {string} market
 * @returns {number}
 */
function marketPriority(market) {
  if (market === 'twse') return 4;
  if (market === 'tpex') return 3;
  if (market === 'emerging') return 2;
  return market ? 1 : 0;
}

/**
 * 解析 FinMind `TaiwanStockInfo` 回傳資料列，依最新 `date`（同日優先 `twse`/`tpex`，次之 `emerging`）去重。
 * @param {ReadonlyArray<FinMindStockInfoRow> | null | undefined} rows
 * @returns {Record<string, DynamicStockInfo>}
 */
export function parseFinMindStockInfo(rows) {
  /** @type {Record<string, DynamicStockInfo>} */
  const dict = {};
  if (!Array.isArray(rows)) return dict;

  /** @type {Map<string, { date: string, rank: number, info: DynamicStockInfo }>} */
  const bestByCode = new Map();

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const code = cleanCode(row.stock_id ?? row.code);
    const name = String(row.stock_name ?? row.name ?? '').trim();
    if (!code || !name) continue;

    const sector = String(row.industry_category ?? row.sector ?? '').trim();
    const market = String(row.type ?? row.market ?? '').trim().toLowerCase();
    const date = String(row.date ?? '').trim();
    const rank = marketPriority(market);

    const existing = bestByCode.get(code);
    const shouldReplace = !existing ||
      date > existing.date ||
      (date === existing.date && rank > existing.rank) ||
      (date === existing.date && rank === existing.rank && !existing.info.sector && Boolean(sector));

    if (shouldReplace) {
      bestByCode.set(code, {
        date,
        rank,
        info: { name, sector, market }
      });
    }
  }

  for (const [code, entry] of bestByCode.entries()) {
    dict[code] = entry.info;
  }
  return dict;
}
