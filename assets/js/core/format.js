import { colors } from './constants.js';

export function sanitizeFilenamePart(value) {
  return String(value ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '') || 'stock';
}

export function formatStockLabel(code, name) {
  return name && name !== code ? `${code} ${name}` : String(code ?? '');
}

export function formatStockFilePrefix(code, name) {
  const safeCode = sanitizeFilenamePart(code);
  const safeName = name && name !== code ? sanitizeFilenamePart(name) : '';
  return safeName && safeName !== safeCode ? `${safeCode}_${safeName}` : safeCode;
}

export function safeNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function escapeHtmlAttr(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function formatIndicator(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

export function formatPercent(value) {
  return Number.isFinite(value) ? `${value > 0 ? '+' : ''}${formatIndicator(value)}%` : '—';
}

export function dailyChangeColor(changePct) {
  return changePct > 0 ? colors.up : changePct < 0 ? colors.down : '#e2e8f0';
}
