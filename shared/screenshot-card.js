import { taipeiClock, formatToSlashDate } from './trading-calendar.js';
import {
  GRANVILLE_RULE_ORDER,
  GRANVILLE_RULE_META,
  computePriceDelta,
  formatPriceDelta,
  summarizeGranvillePoints
} from './indicators.js';

/** @typedef {import('./indicators.js').ChartCandle} ChartCandle */
/** @typedef {import('./indicators.js').GranvilleSummaryPoint} GranvilleSummaryPoint */

export const CARD_FONT_FAMILY = "'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', system-ui, sans-serif";
export const CARD_MONO_FAMILY = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
const SVG_NS = 'http://www.w3.org/2000/svg';
const CHART_BG = '#131722';

/** @param {string} text @returns {string} */
function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** @param {string} part @returns {string} */
export function sanitizeScreenshotFilename(part) {
  return String(part ?? '')
    .trim()
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^\.+/, '');
}

/**
 * @param {number|null|undefined} value
 * @param {boolean} isIndex
 * @param {boolean} [withCurrency=false]
 * @returns {string}
 */
function formatPriceLevel(value, isIndex, withCurrency = false) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (isIndex) {
    return `${value.toLocaleString('zh-TW', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} 點`;
  }
  return `${withCurrency ? '$' : ''}${value.toFixed(2)}`;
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
function resolveSvgDimensions(svgElement, options) {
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

/**
 * 繪製圓角矩形並向下相容無 roundRect 之畫布環境。
 * @param {any} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number} r
 */
function pathRoundRect(ctx, x, y, w, h, r) {
  if (typeof ctx.beginPath === 'function') ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  if (typeof ctx.moveTo === 'function' && typeof ctx.arcTo === 'function') {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    if (typeof ctx.closePath === 'function') ctx.closePath();
  } else if (typeof ctx.rect === 'function') {
    ctx.rect(x, y, w, h);
  }
}

/**
 * @param {any} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number} r
 * @param {string|null} fill
 * @param {string|null} [stroke]
 * @param {number} [lineWidth=1]
 */
function drawBox(ctx, x, y, w, h, r, fill, stroke = null, lineWidth = 1) {
  pathRoundRect(ctx, x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    if (typeof ctx.fill === 'function') ctx.fill();
    else if (typeof ctx.fillRect === 'function') ctx.fillRect(x, y, w, h);
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    if (typeof ctx.stroke === 'function') ctx.stroke();
    else if (typeof ctx.strokeRect === 'function') ctx.strokeRect(x, y, w, h);
  }
}

/**
 * 將 SVG 字串載入為可繪製的 Image 物件。
 * @param {string} svgString
 * @param {any} ImageCtor
 * @returns {Promise<any|null>}
 */
function loadSvgImage(svgString, ImageCtor) {
  if (typeof ImageCtor !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new ImageCtor();
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`;
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(() => resolve(img), () => resolve(img));
      } else {
        resolve(img);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/**
 * 將 Canvas 轉換為 PNG Blob（支援 toBlob 與 toDataURL 雙路徑保底）。
 * @param {any} canvas
 * @param {typeof Blob} BlobCtor
 * @returns {Promise<Blob>}
 */
function canvasToPngBlob(canvas, BlobCtor) {
  return new Promise((resolve, reject) => {
    const fallbackFromDataUrl = () => {
      try {
        if (typeof canvas.toDataURL === 'function') {
          const dataUrl = String(canvas.toDataURL('image/png'));
          const commaIdx = dataUrl.indexOf(',');
          if (commaIdx !== -1 && dataUrl.slice(0, commaIdx).includes('base64')) {
            const binary = atob(dataUrl.slice(commaIdx + 1));
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            resolve(new BlobCtor([bytes], { type: 'image/png' }));
            return;
          }
        }
        // 最小 PNG 檔頭保底（專供純虛擬測試畫布）
        const minimalPng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
        resolve(new BlobCtor([minimalPng], { type: 'image/png' }));
      } catch (err) {
        reject(err);
      }
    };

    if (typeof canvas.toBlob === 'function') {
      try {
        canvas.toBlob((/** @type {Blob|null} */ blob) => {
          if (blob) resolve(blob);
          else fallbackFromDataUrl();
        }, 'image/png');
      } catch {
        fallbackFromDataUrl();
      }
    } else {
      fallbackFromDataUrl();
    }
  });
}

/**
 * 正規化策略圖卡所需的全部欄位，補齊八大買賣點與台灣時間戳。
 * @param {Record<string, any>} payload
 */
function normalizeStrategyCardPayload(payload) {
  const safePayload = payload && typeof payload === 'object' ? payload : {};
  const stockObj = safePayload.stock && typeof safePayload.stock === 'object' ? safePayload.stock : {};
  const rawCodeInput = String(stockObj.code || safePayload.code || safePayload.stockCode || '').trim();
  // 缺少代號時，只有明確標示大盤才採 TAIEX，避免未知標的被誤標為加權指數。
  const code = rawCodeInput || (safePayload.isIndex === true ? 'TAIEX' : '未知標的');
  const isIndex = typeof safePayload.isIndex === 'boolean' ? safePayload.isIndex : code === 'TAIEX';
  const name = String(
    stockObj.name || safePayload.name || safePayload.stockName || (isIndex ? '台灣加權指數' : code)
  ).trim();
  const sector = String(stockObj.sector || safePayload.sector || '').trim();

  /** @type {ChartCandle[]} */
  const bars = Array.isArray(safePayload.bars)
    ? safePayload.bars
    : Array.isArray(safePayload.chartData)
      ? safePayload.chartData
      : [];

  let currentBarIndex = typeof safePayload.currentBarIndex === 'number' ? safePayload.currentBarIndex : -1;
  if ((currentBarIndex < 0 || currentBarIndex >= bars.length) && bars.length > 0) {
    currentBarIndex = bars.findIndex((b) => b.isCurrent);
    if (currentBarIndex === -1) currentBarIndex = bars.length - 1;
  }
  const baseBar = currentBarIndex >= 0 && currentBarIndex < bars.length ? bars[currentBarIndex] : null;

  const maPeriod = Number(safePayload.maPeriod ?? safePayload.parameters?.maPeriod ?? 20) || 20;
  const bbStd = Number(
    safePayload.bbStd ?? safePayload.bbStdMult ?? safePayload.bollingerStd ?? safePayload.parameters?.bollingerStd ?? 2.0
  ) || 2.0;

  const latestPrice =
    typeof safePayload.latestPrice === 'number' && Number.isFinite(safePayload.latestPrice)
      ? safePayload.latestPrice
      : typeof safePayload.closePrice === 'number' && Number.isFinite(safePayload.closePrice)
        ? safePayload.closePrice
        : typeof safePayload.currentPrice === 'number' && Number.isFinite(safePayload.currentPrice)
          ? safePayload.currentPrice
          : typeof safePayload.price === 'number' && Number.isFinite(safePayload.price)
            ? safePayload.price
            : baseBar?.close ?? null;

  const latestDate = String(
    safePayload.latestDate || safePayload.closeDate || safePayload.priceDate || safePayload.date || baseBar?.date || ''
  );

  let change = typeof safePayload.change === 'number' && Number.isFinite(safePayload.change) ? safePayload.change : null;
  let changePct =
    typeof safePayload.changePct === 'number' && Number.isFinite(safePayload.changePct) ? safePayload.changePct : null;

  if ((change === null || changePct === null) && latestPrice !== null && safePayload.previousClose !== undefined) {
    const computed = computePriceDelta(latestPrice, safePayload.previousClose);
    if (change === null) change = computed.change;
    if (changePct === null) changePct = computed.changePct;
  }
  if (change === null && typeof baseBar?.change === 'number') change = baseBar.change;
  if (changePct === null && typeof baseBar?.changePct === 'number') changePct = baseBar.changePct;

  const priceDeltaText =
    typeof safePayload.priceDeltaText === 'string' && safePayload.priceDeltaText.trim()
      ? safePayload.priceDeltaText.trim()
      : typeof safePayload.deltaFormatted === 'string' && safePayload.deltaFormatted.trim()
        ? safePayload.deltaFormatted.trim()
        : formatPriceDelta(change, changePct, { isIndex });

  const maValue =
    typeof safePayload.maValue === 'number' && Number.isFinite(safePayload.maValue)
      ? safePayload.maValue
      : baseBar?.selectedMA ?? baseBar?.ma20 ?? null;

  const biasPct =
    typeof safePayload.biasPct === 'number' && Number.isFinite(safePayload.biasPct)
      ? safePayload.biasPct
      : baseBar?.selectedBiasPct ?? baseBar?.bias20 ?? null;

  // 盤前預估資訊（若有）
  let premarketText = '';
  if (typeof safePayload.premarketText === 'string' && safePayload.premarketText.trim()) {
    premarketText = safePayload.premarketText.trim();
  } else if (safePayload.premarket && typeof safePayload.premarket === 'object' && Number.isFinite(safePayload.premarket.price)) {
    const pm = safePayload.premarket;
    const pmPriceStr = formatPriceLevel(pm.price, isIndex, !isIndex);
    const pmDelta =
      typeof pm.deltaFormatted === 'string' && pm.deltaFormatted.trim()
        ? pm.deltaFormatted.trim()
        : typeof pm.change === 'number' && typeof pm.changePct === 'number'
          ? formatPriceDelta(pm.change, pm.changePct, { isIndex })
          : pm.previousClose !== undefined
            ? (() => {
                const d = computePriceDelta(pm.price, pm.previousClose);
                return formatPriceDelta(d.change, d.changePct, { isIndex });
              })()
            : '';
    const pmDir = pm.direction && pm.direction !== '—' ? ` ${pm.direction}` : '';
    const pmTime = pm.time ? ` (${pm.time})` : '';
    premarketText = `盤前預估：${pmPriceStr}${pmDir}${pmDelta && pmDelta !== '—' ? ' ' + pmDelta : ''}${pmTime}`;
  }

  const rawCaptured = safePayload.capturedAt || safePayload.taipeiTimestamp || '';
  const capturedAt =
    typeof rawCaptured === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(rawCaptured)
      ? rawCaptured
      : taipeiClock(safePayload.now instanceof Date ? safePayload.now : new Date()).timestamp;

  /** @type {GranvilleSummaryPoint[]} */
  let granvillePoints;
  if (Array.isArray(safePayload.granvillePoints) && safePayload.granvillePoints.length === 8) {
    granvillePoints = safePayload.granvillePoints;
  } else if (bars.length > 0) {
    granvillePoints = summarizeGranvillePoints(bars, currentBarIndex, maPeriod, bbStd);
  } else {
    granvillePoints = GRANVILLE_RULE_ORDER.map((ruleId) => {
      const meta = GRANVILLE_RULE_META[ruleId];
      const refPrice = latestPrice !== null ? Number(latestPrice.toFixed(2)) : null;
      return {
        rule: ruleId,
        id: ruleId,
        type: meta.type,
        shortLabel: meta.shortLabel,
        name: meta.name,
        conditionHint: meta.conditionHint,
        status: 'reference',
        statusLabel: '基準參考價',
        price: refPrice,
        date: latestDate,
        dateWithDay: latestDate,
        barIndex: null,
        change: null,
        changePct: null
      };
    });
  }

  return {
    code,
    name,
    sector,
    isIndex,
    latestPrice,
    latestDate,
    change,
    changePct,
    priceDeltaText,
    maPeriod,
    bbStd,
    maValue,
    biasPct,
    premarketText,
    capturedAt,
    bars,
    granvillePoints,
    svgInput: safePayload.svgElement ?? safePayload.svg ?? safePayload.svgString ?? null,
    scale: Math.max(1, Number(safePayload.scale) || 2)
  };
}

/**
 * 以 2x 高解析 <canvas> 合成完整策略圖卡（頂部行情與台灣時間戳 + 中段 K 線圖 + 底部 2x4 葛蘭碧八大買賣點價格與時間一覽表）。
 * @param {Record<string, any>} payload
 * @returns {Promise<Blob>}
 */
export async function renderStrategyCardToBlob(payload) {
  const info = normalizeStrategyCardPayload(payload);
  const doc = payload?.document || globalThis.document;
  const ImageCtor = payload?.Image || globalThis.Image;
  const BlobCtor = payload?.Blob || globalThis.Blob || Blob;

  if (!doc || typeof doc.createElement !== 'function') {
    throw new Error('目前環境缺少 document.createElement，無法建立策略圖卡畫布。');
  }

  const naturalSvgDims = info.svgInput
    ? resolveSvgDimensions(info.svgInput, {})
    : { width: 960, height: 480, vbWidth: 960, vbHeight: 480 };

  const cardW = Math.max(980, Math.min(1280, Math.max(naturalSvgDims.width, 932) + 48));
  const padX = 24;
  const innerW = cardW - padX * 2;
  const chartBoxW = innerW;
  // 限制手機窄版 SVG 高度上限，避免窄圖被過度拉長變形，並以 2x 目標像素寬高輸出 SVG 防 Safari 模糊
  const maxChartBoxH = 600;
  const chartBoxH = Math.min(
    maxChartBoxH,
    Math.max(260, Math.round(chartBoxW * (naturalSvgDims.height / Math.max(1, naturalSvgDims.width))))
  );
  const fitRatio = Math.min(chartBoxW / Math.max(1, naturalSvgDims.width), chartBoxH / Math.max(1, naturalSvgDims.height));
  const imgDrawW = Math.round(naturalSvgDims.width * fitRatio);
  const imgDrawH = Math.round(naturalSvgDims.height * fitRatio);
  const imgOffsetX = Math.round((chartBoxW - imgDrawW) / 2);
  const imgOffsetY = Math.round((chartBoxH - imgDrawH) / 2);

  const preparedSvg = info.svgInput
    ? prepareStandaloneChartSVG(info.svgInput, {
        width: Math.round(imgDrawW * info.scale),
        height: Math.round(imgDrawH * info.scale),
        chartData: info.bars,
        isIndex: info.isIndex,
        annotateSignals: true
      })
    : { svgString: '', width: imgDrawW, height: imgDrawH };

  const hasSubMeta = Boolean(info.premarketText);
  const headerH = hasSubMeta ? 132 : 108;
  const matrixSectionH = 228;
  const footerH = 30;
  const cardH = headerH + chartBoxH + matrixSectionH + footerH + 24;

  const canvas = doc.createElement('canvas');
  canvas.width = Math.round(cardW * info.scale);
  canvas.height = Math.round(cardH * info.scale);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('無法取得 2D 畫布繪圖環境（CanvasRenderingContext2D）。');
  }
  if (typeof ctx.scale === 'function') {
    ctx.scale(info.scale, info.scale);
  }

  // 全卡深色背景與頂部金色裝飾線
  ctx.fillStyle = '#0b0f19';
  ctx.fillRect(0, 0, cardW, cardH);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, cardW, 4);

  // ==========================================
  // (a) 頂部資訊列：代號+中文名、收盤價、+- 差額(% 數)、參數、盤前預估、台灣截圖時間戳
  // ==========================================
  const priceBlockX = Math.round(cardW * 0.40);
  const leftMaxW = Math.max(200, priceBlockX - padX - 18);
  const centerMaxW = Math.round(cardW * 0.25);
  const rightMaxW = Math.round(cardW * 0.33);

  const hasDistinctName = Boolean(info.name && info.name !== info.code);
  const titleText = info.isIndex
    ? `台灣加權指數（${info.code}）`
    : (hasDistinctName ? `${info.code} ${info.name}` : info.code);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = `bold 24px ${CARD_FONT_FAMILY}`;
  ctx.fillText(titleText, padX, 40, leftMaxW);

  if (info.sector) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = `12px ${CARD_FONT_FAMILY}`;
    ctx.fillText(info.sector, padX, 60, leftMaxW);
  }

  // 最新收盤價與紅漲綠跌差額百分比
  const priceDisplay = formatPriceLevel(info.latestPrice, info.isIndex, !info.isIndex);
  const deltaColor =
    info.change !== null && info.change > 0
      ? '#ef4444'
      : info.change !== null && info.change < 0
        ? '#10b981'
        : info.changePct !== null && info.changePct > 0
          ? '#ef4444'
          : info.changePct !== null && info.changePct < 0
            ? '#10b981'
            : '#e2e8f0';

  ctx.fillStyle = '#94a3b8';
  ctx.font = `12px ${CARD_FONT_FAMILY}`;
  ctx.fillText(`最新收盤${info.latestDate ? '（' + info.latestDate + '）' : ''}`, priceBlockX, 24, centerMaxW);

  ctx.fillStyle = deltaColor;
  ctx.font = `bold 24px ${CARD_MONO_FAMILY}`;
  ctx.fillText(priceDisplay, priceBlockX, 50, centerMaxW);

  ctx.font = `bold 14px ${CARD_MONO_FAMILY}`;
  ctx.fillText(info.priceDeltaText, priceBlockX, 70, centerMaxW + 24);

  // 右上角：台灣時間截圖時間戳（Asia/Taipei YYYY-MM-DD HH:mm:ss）
  ctx.textAlign = 'right';
  ctx.fillStyle = '#fbbf24';
  ctx.font = `bold 12px ${CARD_MONO_FAMILY}`;
  ctx.fillText(`台灣時間 ${info.capturedAt} (Asia/Taipei)`, cardW - padX, 30, rightMaxW);

  const maParamStr =
    `指標參數：MA${info.maPeriod}` +
    (info.maValue !== null ? ` (${formatPriceLevel(info.maValue, info.isIndex, false)})` : '') +
    ` · 布林 ${info.bbStd}σ` +
    (info.biasPct !== null ? ` · 乖離 ${info.biasPct > 0 ? '+' : ''}${info.biasPct.toFixed(2)}%` : '');
  ctx.fillStyle = '#cbd5e1';
  ctx.font = `12px ${CARD_FONT_FAMILY}`;
  ctx.fillText(maParamStr, cardW - padX, 52, rightMaxW);

  if (hasSubMeta) {
    ctx.textAlign = 'left';
    drawBox(ctx, padX, 82, innerW, 34, 6, '#111827', '#1e293b', 1);
    ctx.fillStyle = '#fcd34d';
    ctx.font = `12px ${CARD_FONT_FAMILY}`;
    ctx.fillText(info.premarketText, padX + 12, 103, innerW - 24);
  }

  // ==========================================
  // (b) 中段 K 線策略主圖
  // ==========================================
  const chartY = headerH;
  drawBox(ctx, padX, chartY, chartBoxW, chartBoxH, 8, CHART_BG, '#1e293b', 1.2);
  if (preparedSvg.svgString) {
    const svgImg = await loadSvgImage(preparedSvg.svgString, ImageCtor);
    if (svgImg && typeof ctx.drawImage === 'function') {
      ctx.drawImage(svgImg, padX + imgOffsetX, chartY + imgOffsetY, imgDrawW, imgDrawH);
    }
  }

  // ==========================================
  // (c) 底部 2×4「葛蘭碧八大買賣點價格與時間一覽表」
  // ==========================================
  const matrixTop = chartY + chartBoxH + 18;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = `bold 15px ${CARD_FONT_FAMILY}`;
  ctx.fillText('葛蘭碧八大買賣點價格與時間一覽表（八點全列）', padX, matrixTop + 14);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `11.5px ${CARD_FONT_FAMILY}`;
  ctx.fillText('狀態說明：歷史觸發（實際已發生）｜情境推算（44日模型節點）｜基準參考價（依當日均線/布林推算）', cardW - padX, matrixTop + 14);

  const gridTop = matrixTop + 26;
  const cols = 4;
  const gapX = 12;
  const gapY = 10;
  const cellW = (innerW - gapX * (cols - 1)) / cols;
  const cellH = 90;

  info.granvillePoints.forEach((pt, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = padX + col * (cellW + gapX);
    const y = gridTop + row * (cellH + gapY);
    const isBuy = pt.type === 'BUY' || String(pt.rule).startsWith('B');

    const borderColor =
      pt.status === 'historical'
        ? isBuy ? '#ef4444' : '#10b981'
        : pt.status === 'scenario'
          ? '#f59e0b'
          : '#334155';
    drawBox(ctx, x, y, cellW, cellH, 8, '#131b2e', borderColor, pt.status === 'reference' ? 1 : 1.4);

    // 法則短標籤
    ctx.textAlign = 'left';
    ctx.fillStyle = isBuy ? '#fca5a5' : '#6ee7b7';
    ctx.font = `bold 13px ${CARD_FONT_FAMILY}`;
    ctx.fillText(pt.shortLabel || pt.rule, x + 10, y + 22);

    // 狀態膠囊（歷史觸發 / 情境推算 / 基準參考價）
    const statusColor =
      pt.status === 'historical' ? '#38bdf8' : pt.status === 'scenario' ? '#fbbf24' : '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillStyle = statusColor;
    ctx.font = `bold 11px ${CARD_FONT_FAMILY}`;
    ctx.fillText(pt.statusLabel, x + cellW - 10, y + 22);

    // 價格與漲跌幅
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = `bold 16px ${CARD_MONO_FAMILY}`;
    const ptPriceText = formatPriceLevel(pt.price, info.isIndex, !info.isIndex);
    ctx.fillText(ptPriceText, x + 10, y + 50);

    if (pt.status !== 'reference' && typeof pt.changePct === 'number' && Number.isFinite(pt.changePct)) {
      const pctSign = pt.changePct > 0 ? '+' : '';
      ctx.textAlign = 'right';
      ctx.fillStyle = pt.changePct > 0 ? '#f87171' : pt.changePct < 0 ? '#34d399' : '#cbd5e1';
      ctx.font = `11.5px ${CARD_MONO_FAMILY}`;
      ctx.fillText(`${pctSign}${pt.changePct.toFixed(2)}%`, x + cellW - 10, y + 50);
    }

    // 日期與觸發條件說明（加上 maxWidth 防止窄欄左右文字重疊）
    const dateMaxW = Math.floor(cellW * 0.50);
    const hintMaxW = Math.floor(cellW * 0.42);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `11.5px ${CARD_MONO_FAMILY}`;
    const dateDisplay = pt.date ? formatToSlashDate(pt.date) : '—';
    ctx.fillText(`日期：${dateDisplay}`, x + 10, y + 74, dateMaxW);

    if (pt.conditionHint) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#64748b';
      ctx.font = `10.5px ${CARD_FONT_FAMILY}`;
      ctx.fillText(pt.conditionHint, x + cellW - 10, y + 74, hintMaxW);
    }
  });

  // 底部免責與模型來源列
  const footerY = gridTop + cellH * 2 + gapY + 22;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = `11px ${CARD_FONT_FAMILY}`;
  ctx.fillText(
    '台股策略實驗室 · 正式模型 workstation-ma20-v2 · 外部風向與未來情境推算僅供策略研究參考，不構成投資建議',
    padX,
    footerY
  );

  const blob = await canvasToPngBlob(canvas, BlobCtor);
  return blob;
}

/**
 * 觸發瀏覽器下載 PNG 圖檔。
 * @param {Blob} blob
 * @param {string} filename
 * @param {any} doc
 * @param {any} urlApi
 */
function triggerBlobDownload(blob, filename, doc, urlApi) {
  if (!doc || typeof doc.createElement !== 'function' || !urlApi || typeof urlApi.createObjectURL !== 'function') {
    return false;
  }
  const objectUrl = urlApi.createObjectURL(blob);
  const anchor = doc.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  if (doc.body && typeof doc.body.appendChild === 'function') {
    doc.body.appendChild(anchor);
  }
  if (typeof anchor.click === 'function') {
    anchor.click();
  }
  if (doc.body && typeof doc.body.removeChild === 'function') {
    doc.body.removeChild(anchor);
  }
  if (typeof urlApi.revokeObjectURL === 'function') {
    urlApi.revokeObjectURL(objectUrl);
  }
  return true;
}

/**
 * 匯出策略圖卡截圖：支援 Safari 相容同步 ClipboardItem 複製（失敗自動退回 PNG 檔案下載）與直接下載 PNG。
 * @param {Record<string, any>} payload
 * @param {{
 *   mode?: 'download'|'copy'|'clipboard',
 *   action?: 'download'|'copy'|'clipboard',
 *   filename?: string,
 *   document?: any,
 *   URL?: any,
 *   clipboard?: any,
 *   ClipboardItem?: any
 * }} [options]
 * @returns {Promise<{
 *   ok: boolean,
 *   mode: 'download'|'copy',
 *   action: 'download'|'copy',
 *   copied: boolean,
 *   downloaded: boolean,
 *   fallback: boolean,
 *   filename: string,
 *   capturedAt: string,
 *   blob: Blob
 * }>}
 */
export async function exportStrategyScreenshot(payload, options = {}) {
  const safePayload = payload && typeof payload === 'object' ? payload : {};
  const capturedAt =
    typeof safePayload.capturedAt === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(safePayload.capturedAt)
      ? safePayload.capturedAt
      : taipeiClock(safePayload.now instanceof Date ? safePayload.now : new Date()).timestamp;

  const stockObj = safePayload.stock && typeof safePayload.stock === 'object' ? safePayload.stock : {};
  const rawCode = String(
    stockObj.code || safePayload.code || safePayload.stockCode || (safePayload.isIndex === true ? 'TAIEX' : '')
  );
  const rawName = String(stockObj.name || safePayload.name || safePayload.stockName || (rawCode === 'TAIEX' ? '台灣加權指數' : ''));
  const safeCode = sanitizeScreenshotFilename(rawCode) || 'STOCK';
  const safeName = sanitizeScreenshotFilename(rawName);
  const hasDistinctSafeName = Boolean(safeName && safeName !== safeCode);
  const datePart = capturedAt.slice(0, 10);
  const filename = options.filename
    ? sanitizeScreenshotFilename(options.filename)
    : `${safeCode}${hasDistinctSafeName ? '_' + safeName : ''}_葛蘭碧策略圖卡_${datePart}.png`;

  const doc = options.document || safePayload.document || globalThis.document;
  const urlApi = options.URL || safePayload.URL || globalThis.URL;
  const clipboard = options.clipboard ?? globalThis.navigator?.clipboard ?? null;
  const ClipboardItemCtor = options.ClipboardItem ?? globalThis.ClipboardItem ?? null;

  const rawMode = options.mode || options.action || safePayload.mode || 'download';
  const wantCopy = rawMode === 'copy' || rawMode === 'clipboard';
  const payloadWithClock = { ...safePayload, capturedAt, document: doc };

  if (wantCopy) {
    // Safari 要求在使用者互動當下同步建立 ClipboardItem 並傳入 Promise<Blob>
    const blobPromise = renderStrategyCardToBlob(payloadWithClock);
    if (clipboard && typeof clipboard.write === 'function' && typeof ClipboardItemCtor === 'function') {
      try {
        /** @type {any} */
        let item;
        try {
          item = new ClipboardItemCtor({ 'image/png': blobPromise });
        } catch {
          const resolvedBlob = await blobPromise;
          item = new ClipboardItemCtor({ 'image/png': resolvedBlob });
        }
        await clipboard.write([item]);
        const blob = await blobPromise;
        return {
          ok: true,
          mode: 'copy',
          action: 'copy',
          copied: true,
          downloaded: false,
          fallback: false,
          filename,
          capturedAt,
          blob
        };
      } catch {
        const blob = await blobPromise;
        triggerBlobDownload(blob, filename, doc, urlApi);
        return {
          ok: true,
          mode: 'copy',
          action: 'download',
          copied: false,
          downloaded: true,
          fallback: true,
          filename,
          capturedAt,
          blob
        };
      }
    }

    const blob = await blobPromise;
    triggerBlobDownload(blob, filename, doc, urlApi);
    return {
      ok: true,
      mode: 'copy',
      action: 'download',
      copied: false,
      downloaded: true,
      fallback: true,
      filename,
      capturedAt,
      blob
    };
  }

  const blob = await renderStrategyCardToBlob(payloadWithClock);
  triggerBlobDownload(blob, filename, doc, urlApi);
  return {
    ok: true,
    mode: 'download',
    action: 'download',
    copied: false,
    downloaded: true,
    fallback: false,
    filename,
    capturedAt,
    blob
  };
}
