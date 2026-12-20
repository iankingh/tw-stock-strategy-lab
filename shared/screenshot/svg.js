import { formatToSlashDate } from '../trading-calendar.js';
import { CARD_FONT_FAMILY, CARD_MONO_FAMILY, CHART_BG } from './format.js';
/** @import { ChartCandle } from '../screenshot-card.js' */

const SVG_NS = 'http://www.w3.org/2000/svg';

/** @param {string} text @returns {string} */
function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** @param {string} dateStr @returns {string} */
function shortDateLabel(dateStr) {
  if (!dateStr) return '';
  const slash = formatToSlashDate(dateStr);
  return slash.length >= 10 ? slash.slice(5) : slash;
}

/**
 * 解析 SVG 元素之像素寬高與 viewBox，避免 Safari 未設明確像素寬高時退化為 300x150。
 * @param {any} svgElement
 * @param {{width?: number, height?: number}} options
 * @returns {{width: number, height: number, vbWidth: number, vbHeight: number}}
 */
export function resolveSvgDimensions(svgElement, options) {
  let vbWidth = 0;
  let vbHeight = 0;

  const rawViewBox =
    typeof svgElement?.getAttribute === 'function'
      ? svgElement.getAttribute('viewBox')
      : typeof svgElement?.viewBox === 'string'
        ? svgElement.viewBox
        : null;

  if (typeof rawViewBox === 'string') {
    const parts = rawViewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && Number.isFinite(parts[2]) && parts[2] > 0 && Number.isFinite(parts[3]) && parts[3] > 0) {
      vbWidth = parts[2];
      vbHeight = parts[3];
    }
  }

  if ((!vbWidth || !vbHeight) && svgElement?.viewBox?.baseVal) {
    if (Number.isFinite(svgElement.viewBox.baseVal.width) && svgElement.viewBox.baseVal.width > 0) {
      vbWidth = svgElement.viewBox.baseVal.width;
    }
    if (Number.isFinite(svgElement.viewBox.baseVal.height) && svgElement.viewBox.baseVal.height > 0) {
      vbHeight = svgElement.viewBox.baseVal.height;
    }
  }

  const rect = typeof svgElement?.getBoundingClientRect === 'function' ? svgElement.getBoundingClientRect() : null;
  const attrW = typeof svgElement?.getAttribute === 'function' ? Number(svgElement.getAttribute('width')) : NaN;
  const attrH = typeof svgElement?.getAttribute === 'function' ? Number(svgElement.getAttribute('height')) : NaN;

  const candidateW =
    (typeof options.width === 'number' && options.width > 0 ? options.width : 0) ||
    vbWidth ||
    (rect && rect.width > 0 ? rect.width : 0) ||
    (typeof svgElement?.clientWidth === 'number' && svgElement.clientWidth > 0 ? svgElement.clientWidth : 0) ||
    (Number.isFinite(attrW) && attrW > 0 ? attrW : 0) ||
    960;

  const candidateH =
    (typeof options.height === 'number' && options.height > 0 ? options.height : 0) ||
    vbHeight ||
    (rect && rect.height > 0 ? rect.height : 0) ||
    (typeof svgElement?.clientHeight === 'number' && svgElement.clientHeight > 0 ? svgElement.clientHeight : 0) ||
    (Number.isFinite(attrH) && attrH > 0 ? attrH : 0) ||
    520;

  const width = Math.max(320, Math.round(candidateW));
  const height = Math.max(220, Math.round(candidateH));
  return {
    width,
    height,
    vbWidth: vbWidth > 0 ? vbWidth : width,
    vbHeight: vbHeight > 0 ? vbHeight : height
  };
}

/**
 * 複製並強化獨立 SVG 字串：補上深色底圖、顯式 xmlns、明確像素寬高、繁中字型堆疊，並於圖上買賣點附註價格與日期。
 * @param {any} svgElement
 * @param {{
 *   width?: number,
 *   height?: number,
 *   backgroundColor?: string,
 *   chartData?: ChartCandle[],
 *   bars?: ChartCandle[],
 *   isIndex?: boolean,
 *   annotateSignals?: boolean
 * }} [options]
 * @returns {{svgString: string, width: number, height: number}}
 */
export function prepareStandaloneChartSVG(svgElement, options = {}) {
  const bg = options.backgroundColor || CHART_BG;
  const bars = options.chartData || options.bars || [];
  const isIndex = options.isIndex === true;
  const shouldAnnotate = options.annotateSignals !== false;
  const { width, height, vbWidth, vbHeight } = resolveSvgDimensions(svgElement, options);

  /** @param {number} idx @returns {ChartCandle|undefined} */
  const findBarByIndex = (idx) => bars.find((b, arrIdx) => (typeof b.index === 'number' ? b.index : arrIdx) === idx);

  // 路徑 A：標準瀏覽器 DOM 節點（具備 cloneNode 與 createElementNS）
  const ownerDoc = svgElement?.ownerDocument || globalThis.document;
  if (
    svgElement &&
    typeof svgElement === 'object' &&
    typeof svgElement.cloneNode === 'function' &&
    ownerDoc &&
    typeof ownerDoc.createElementNS === 'function'
  ) {
    const clone = svgElement.cloneNode(true);
    clone.setAttribute('xmlns', SVG_NS);
    clone.setAttribute('width', String(width));
    clone.setAttribute('height', String(height));
    clone.setAttribute('viewBox', `0 0 ${vbWidth} ${vbHeight}`);
    clone.setAttribute('font-family', CARD_FONT_FAMILY);
    if (clone.removeAttribute) clone.removeAttribute('hidden');

    // 插入深色背景底圖於最底層（緊接於 defs 之後或最前）
    const existingBg = typeof clone.querySelector === 'function' ? clone.querySelector('[data-screenshot-bg="true"]') : null;
    if (!existingBg) {
      const bgRect = ownerDoc.createElementNS(SVG_NS, 'rect');
      bgRect.setAttribute('width', '100%');
      bgRect.setAttribute('height', '100%');
      bgRect.setAttribute('fill', bg);
      bgRect.setAttribute('data-screenshot-bg', 'true');
      const firstChild = clone.firstChild;
      if (firstChild && typeof clone.insertBefore === 'function') {
        clone.insertBefore(bgRect, firstChild);
      } else if (typeof clone.appendChild === 'function') {
        clone.appendChild(bgRect);
      }
    }

    // 在圖上已標記的買賣點旁補齊清晰價格與日期標籤（支援 bars 陣列或節點自身 data-price / data-date 屬性）
    if (shouldAnnotate && typeof clone.querySelectorAll === 'function') {
      const markers = clone.querySelectorAll('[data-bar-index]');
      for (const marker of markers) {
        const idx = Number(marker.getAttribute('data-bar-index'));
        const bar = Number.isInteger(idx) ? findBarByIndex(idx) : undefined;
        const ruleAttr = marker.getAttribute('data-rule') || bar?.rule || '';
        const priceNum = bar?.close ?? Number(marker.getAttribute('data-price'));
        const dateRaw = bar?.date || marker.getAttribute('data-date') || '';
        if (!ruleAttr || !Number.isFinite(priceNum) || priceNum <= 0) continue;

        const priceStr = isIndex
          ? priceNum.toLocaleString('zh-TW', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : priceNum.toFixed(2);
        const roundedPriceStr = Math.round(priceNum).toLocaleString('zh-TW');
        const sDate = shortDateLabel(dateRaw);
        const existingText = String(marker.textContent || '');
        const hasPriceAlready = existingText.includes(priceStr) || existingText.includes(priceNum.toFixed(1)) || existingText.includes(roundedPriceStr);
        const hasDateAlready = !sDate || existingText.includes(sDate);
        if (hasPriceAlready && hasDateAlready) continue;

        const textNode = typeof marker.querySelector === 'function' ? marker.querySelector('text') : null;
        const rawX = Number(textNode?.getAttribute('x') ?? marker.getAttribute('cx') ?? vbWidth / 2);
        const rawY = Number(textNode?.getAttribute('y') ?? marker.getAttribute('cy') ?? vbHeight / 2);
        const isBuy = String(ruleAttr).startsWith('B');
        const labelText = hasPriceAlready ? sDate : (sDate ? `${priceStr} · ${sDate}` : priceStr);
        const boxW = Math.max(46, labelText.length * 6.2 + 10);
        const clampedX = Math.min(vbWidth - boxW / 2 - 8, Math.max(boxW / 2 + 8, rawX));
        const preferredY = rawY + (isBuy ? 18 : -22);
        const flippedY = rawY + (isBuy ? -22 : 18);
        const noteY = preferredY >= 20 && preferredY <= vbHeight - 40
          ? preferredY
          : Math.min(vbHeight - 40, Math.max(20, flippedY));

        if (marker.tagName && marker.tagName.toLowerCase() === 'g' && typeof marker.appendChild === 'function') {
          const pill = ownerDoc.createElementNS(SVG_NS, 'rect');
          pill.setAttribute('x', String(Number((clampedX - boxW / 2).toFixed(1))));
          pill.setAttribute('y', String(Number((noteY - 10).toFixed(1))));
          pill.setAttribute('width', String(Number(boxW.toFixed(1))));
          pill.setAttribute('height', '14');
          pill.setAttribute('rx', '3');
          pill.setAttribute('fill', '#0f172a');
          pill.setAttribute('fill-opacity', '0.92');
          pill.setAttribute('stroke', isBuy ? '#f87171' : '#34d399');
          pill.setAttribute('stroke-width', '0.8');
          pill.setAttribute('data-signal-annotation', 'true');

          const txt = ownerDoc.createElementNS(SVG_NS, 'text');
          txt.setAttribute('x', String(Number(clampedX.toFixed(1))));
          txt.setAttribute('y', String(Number((noteY).toFixed(1))));
          txt.setAttribute('fill', '#f8fafc');
          txt.setAttribute('font-size', '9.5');
          txt.setAttribute('font-family', CARD_MONO_FAMILY);
          txt.setAttribute('text-anchor', 'middle');
          txt.setAttribute('data-signal-annotation', 'true');
          txt.textContent = labelText;

          marker.appendChild(pill);
          marker.appendChild(txt);
        }
      }
    }

    let serialized = '';
    if (typeof globalThis.XMLSerializer === 'function') {
      serialized = new globalThis.XMLSerializer().serializeToString(clone);
    } else if (typeof clone.outerHTML === 'string') {
      serialized = clone.outerHTML;
    }
    if (serialized) {
      if (!serialized.includes('xmlns="http://www.w3.org/2000/svg"')) {
        serialized = serialized.replace('<svg', `<svg xmlns="${SVG_NS}"`);
      }
      return { svgString: serialized, width, height };
    }
  }

  // 路徑 B：字串或簡易測試樁環境（無完整 DOM 方法時安全合成）
  let innerContent = '';
  if (typeof svgElement === 'string') {
    const match = /<svg[^>]*>([\s\S]*?)<\/svg>/i.exec(svgElement);
    innerContent = match ? match[1] : svgElement;
  } else if (svgElement && typeof svgElement.innerHTML === 'string') {
    innerContent = svgElement.innerHTML;
  }

  if (shouldAnnotate && innerContent.includes('data-bar-index=')) {
    innerContent = innerContent.replace(
      /<g([^>]*\bdata-bar-index="(\d+)"[^>]*)>([\s\S]*?)<\/g>/g,
      (fullMatch, attrs, idxStr, groupBody) => {
        const idx = Number(idxStr);
        const bar = Number.isInteger(idx) ? findBarByIndex(idx) : undefined;
        const ruleMatch = /\bdata-rule="([^"]+)"/.exec(attrs);
        const priceMatch = /\bdata-price="([^"]+)"/.exec(attrs);
        const dateMatch = /\bdata-date="([^"]+)"/.exec(attrs);
        const ruleAttr = ruleMatch ? ruleMatch[1] : (bar?.rule || '');
        const priceNum = bar?.close ?? (priceMatch ? Number(priceMatch[1]) : NaN);
        const dateRaw = bar?.date || (dateMatch ? dateMatch[1] : '');
        if (!ruleAttr || !Number.isFinite(priceNum) || priceNum <= 0) return fullMatch;

        const priceStr = isIndex
          ? priceNum.toLocaleString('zh-TW', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : priceNum.toFixed(2);
        const roundedPriceStr = Math.round(priceNum).toLocaleString('zh-TW');
        const sDate = shortDateLabel(dateRaw);
        const hasPriceAlready = groupBody.includes(priceStr) || groupBody.includes(priceNum.toFixed(1)) || groupBody.includes(roundedPriceStr);
        const hasDateAlready = !sDate || groupBody.includes(sDate);
        if (hasPriceAlready && hasDateAlready) return fullMatch;

        const xMatch = /<text[^>]*\bx="([0-9.]+)"/.exec(groupBody);
        const yMatch = /<text[^>]*\by="([0-9.]+)"/.exec(groupBody);
        const rawX = xMatch ? Number(xMatch[1]) : vbWidth / 2;
        const rawY = yMatch ? Number(yMatch[1]) : vbHeight / 2;
        const isBuy = String(ruleAttr).startsWith('B');
        const labelText = hasPriceAlready ? sDate : (sDate ? `${priceStr} · ${sDate}` : priceStr);
        const boxW = Math.max(46, labelText.length * 6.2 + 10);
        const clampedX = Math.min(vbWidth - boxW / 2 - 8, Math.max(boxW / 2 + 8, rawX));
        const preferredY = rawY + (isBuy ? 18 : -22);
        const flippedY = rawY + (isBuy ? -22 : 18);
        const noteY = preferredY >= 20 && preferredY <= vbHeight - 40
          ? preferredY
          : Math.min(vbHeight - 40, Math.max(20, flippedY));
        const stroke = isBuy ? '#f87171' : '#34d399';
        const extra =
          `<rect x="${(clampedX - boxW / 2).toFixed(1)}" y="${(noteY - 10).toFixed(1)}" width="${boxW.toFixed(1)}" height="14" rx="3" fill="#0f172a" fill-opacity="0.92" stroke="${stroke}" stroke-width="0.8" data-signal-annotation="true" />` +
          `<text x="${clampedX.toFixed(1)}" y="${noteY.toFixed(1)}" fill="#f8fafc" font-size="9.5" font-family="${escapeXml(CARD_MONO_FAMILY)}" text-anchor="middle" data-signal-annotation="true">${escapeXml(labelText)}</text>`;
        return `<g${attrs}>${groupBody}${extra}</g>`;
      }
    );
  }

  const bgMarkup = innerContent.includes('data-screenshot-bg="true"')
    ? ''
    : `<rect width="100%" height="100%" fill="${escapeXml(bg)}" data-screenshot-bg="true"/>`;

  const svgString =
    `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${vbWidth} ${vbHeight}" ` +
    `font-family="${escapeXml(CARD_FONT_FAMILY)}">${bgMarkup}${innerContent}</svg>`;

  return { svgString, width, height };
}
