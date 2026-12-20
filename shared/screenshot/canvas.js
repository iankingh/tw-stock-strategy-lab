import { formatToSlashDate } from '../trading-calendar.js';
import { CARD_FONT_FAMILY, CARD_MONO_FAMILY, CHART_BG, formatPriceLevel } from './format.js';
import { resolveSvgDimensions, prepareStandaloneChartSVG } from './svg.js';
import { normalizeStrategyCardPayload } from './payload.js';
import { drawBox, loadSvgImage, canvasToPngBlob } from './drawing.js';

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
