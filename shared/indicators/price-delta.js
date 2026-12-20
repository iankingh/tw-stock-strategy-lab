/** @param {number} value @returns {number} */
export function round2(value) {
  const rounded = Number(value.toFixed(2));
  return rounded === 0 ? 0 : rounded;
}

/**
 * 計算漲跌差額與漲跌幅百分比，嚴格防範 null / 非正數昨收陷阱。
 * @param {number|null|undefined} price
 * @param {number|null|undefined} previousClose
 * @returns {{change: number|null, changePct: number|null}}
 */
export function computePriceDelta(price, previousClose) {
  if (
    typeof price !== 'number' ||
    typeof previousClose !== 'number' ||
    !Number.isFinite(price) ||
    !Number.isFinite(previousClose) ||
    previousClose <= 0
  ) {
    return { change: null, changePct: null };
  }
  const rawChange = price - previousClose;
  const rawPct = (rawChange / previousClose) * 100;
  return {
    change: round2(rawChange),
    changePct: round2(rawPct)
  };
}

/**
 * 格式化漲跌差額與百分比字串（大盤顯示「點」且絕不含 $ 號）。
 * @param {number|null|undefined} change
 * @param {number|null|undefined} changePct
 * @param {{isIndex?: boolean}} [options]
 * @returns {string}
 */
export function formatPriceDelta(change, changePct, options = {}) {
  if (
    typeof change !== 'number' ||
    typeof changePct !== 'number' ||
    !Number.isFinite(change) ||
    !Number.isFinite(changePct)
  ) {
    return '—';
  }
  const c = round2(change);
  const p = round2(changePct);
  const changePrefix = c > 0 ? '+' : c < 0 ? '-' : '';
  const pctPrefix = p > 0 ? '+' : p < 0 ? '-' : '';
  const changeText = `${changePrefix}${Math.abs(c).toFixed(2)}${options.isIndex === true ? ' 點' : ''}`;
  const pctText = `${pctPrefix}${Math.abs(p).toFixed(2)}%`;
  return `${changeText} (${pctText})`;
}
