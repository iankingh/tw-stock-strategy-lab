import { taipeiClock } from '../trading-calendar.js';
import { renderStrategyCardToBlob } from './canvas.js';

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
    const timer = setTimeout(() => urlApi.revokeObjectURL(objectUrl), 1000);
    /** @type {any} */ (timer)?.unref?.();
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
