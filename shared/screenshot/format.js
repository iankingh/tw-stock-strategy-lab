export const CARD_FONT_FAMILY = "'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', system-ui, sans-serif";
export const CARD_MONO_FAMILY = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

export const CHART_BG = '#131722';

/**
 * @param {number|null|undefined} value
 * @param {boolean} isIndex
 * @param {boolean} [withCurrency=false]
 * @returns {string}
 */
export function formatPriceLevel(value, isIndex, withCurrency = false) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (isIndex) {
    return `${value.toLocaleString('zh-TW', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} 點`;
  }
  return `${withCurrency ? '$' : ''}${value.toFixed(2)}`;
}
