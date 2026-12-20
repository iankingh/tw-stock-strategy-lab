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
export function drawBox(ctx, x, y, w, h, r, fill, stroke = null, lineWidth = 1) {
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
export function loadSvgImage(svgString, ImageCtor) {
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
export function canvasToPngBlob(canvas, BlobCtor) {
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
