import * as calendar from '../../shared/trading-calendar.js';

/**
 * 依收盤價序列建立測試用歷史 K 棒陣列。
 * @param {number[]} closes
 * @param {Partial<Record<number, {open?:number, high?:number, low?:number, source?:string, isForecast?:boolean, rule?:string|null}>>} [overrides]
 */
export function buildBars(closes, overrides = {}) {
  return closes.map((close, idx) => {
    const ov = overrides[idx] || {};
    const open = ov.open ?? close;
    const high = ov.high ?? Math.max(open, close);
    const low = ov.low ?? Math.min(open, close);
    return {
      index: idx,
      date: calendar.shiftDate('2026-08-03', idx).replaceAll('-', '/'),
      open,
      high,
      low,
      close,
      volume: 12000,
      rule: ov.rule ?? null,
      paPattern: null,
      source: ov.source ?? 'finmind',
      isCurrent: idx === closes.length - 1,
      isForecast: ov.isForecast ?? false
    };
  });
}
