import { chartLayout } from './layout.js';
import { drawPriceLayers, drawMacd } from './layers.js';
import { drawRuleMarkers } from './markers.js';
import { GRANVILLE_RULES_INFO, chartPadRight, indexChartPadRight, colors } from '../core/constants.js';
import { formatIndicator, formatPercent, dailyChangeColor } from '../core/format.js';

export function createChartView({ state, window, document, stockInfo, candleInfo }) {
  function getChartPadRight() {
    return stockInfo.isMarketIndex() ? indexChartPadRight : chartPadRight;
  }

  function renderMainChartSVG() {
    const stock = stockInfo.getCurrentStock();
    const chartData = state.chartData;
    const activeCandle = candleInfo.getActiveCandle();
    const currentBarIndex = state.currentBarIndex;

    // 更新圖表頂部 HUD 狀態列
    const hud = document.getElementById('chart-top-hud');
    const svgEl = document.getElementById('main-strategy-svg');
    svgEl.hidden = !activeCandle;
    const expandButton = document.getElementById('chart-expand');
    expandButton.disabled = !activeCandle && expandButton.getAttribute('aria-pressed') !== 'true';
    const navigation = document.getElementById('chart-navigation');
    navigation.hidden = !activeCandle;
    if (activeCandle) {
      const prevBtn = navigation.querySelector?.('[data-day-step="-1"]');
      const nextBtn = navigation.querySelector?.('[data-day-step="1"]');
      if (prevBtn) prevBtn.disabled = activeCandle.index === 0;
      if (nextBtn) nextBtn.disabled = activeCandle.index === chartData.length - 1;
    }
    if (!activeCandle) {
      hud.replaceChildren?.();
      svgEl.replaceChildren?.();
      return;
    }
    const badgeStyle = activeCandle.isForecast
      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
      : 'bg-sky-500/20 text-sky-300 border-sky-500/40';
    const activeDeltaText = candleInfo.formatCandleDelta(activeCandle);

    hud.innerHTML = `
    <div class="flex flex-wrap items-center gap-2.5">
      <span data-stock-heading class="hidden font-sans font-bold text-white text-sm md:inline"></span>
      <span class="px-2.5 py-1 rounded-md bg-amber-500/20 border border-amber-500/50 text-amber-300 font-bold flex items-center gap-1.5 shadow-sm">
        ${activeCandle.dateWithDay || activeCandle.date}
      </span>
      <span class="px-2 py-0.5 rounded border font-sans text-[11px] font-medium ${badgeStyle}">${candleInfo.getCandleSourceLabel(activeCandle)}</span>
      <span>開 <strong class="text-slate-200">${stockInfo.displayLevel(activeCandle.open)}</strong></span>
      <span>高 <strong class="text-slate-200">${stockInfo.displayLevel(activeCandle.high)}</strong></span>
      <span>低 <strong class="text-slate-200">${stockInfo.displayLevel(activeCandle.low)}</strong></span>
      <span>收 <strong style="color:${dailyChangeColor(activeCandle.changePct)}">${stockInfo.displayLevel(activeCandle.close)}</strong> <strong class="font-mono" style="color:${dailyChangeColor(activeCandle.changePct)}">${activeDeltaText}</strong></span>
    </div>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
      ${state.selectedBarDate ? '<span class="text-amber-300">已鎖定日期</span>' : ''}
      ${activeCandle.rule ? `<span class="font-semibold text-slate-100">${GRANVILLE_RULES_INFO[activeCandle.rule].shortLabel}</span>` : ''}
      <span style="color:${colors.ma20}">MA${state.maPeriod}: <strong>${stockInfo.displayLevel(activeCandle.ma20)}</strong></span>
      ${state.maPeriod !== 60 ? `<span style="color:${colors.ma60}">MA60: <strong>${stockInfo.displayLevel(activeCandle.ma60)}</strong></span>` : ''}
      ${state.filters.bollinger ? `<span class="text-blue-400">BB(${state.bbStd}σ): ${activeCandle.bbLower === null ? '—' : `${stockInfo.displayLevel(activeCandle.bbLower)} ～ ${stockInfo.displayLevel(activeCandle.bbUpper)}`}</span>` : ''}
      <span class="text-slate-300">乖離率: <strong class="${Math.abs(activeCandle.bias20) > 5 ? 'text-amber-400' : 'text-slate-200'}">${formatPercent(activeCandle.bias20)}</strong></span>
    </div>
  `;

    const stockHeading = hud.querySelector?.('[data-stock-heading]');
    if (stockHeading) stockHeading.textContent = stock.name && stock.name !== stock.code ? `${stock.code} (${stock.name})` : stock.code;

    const isIndex = stockInfo.isMarketIndex();
    const layout = chartLayout({
      chartData, currentBarIndex, filters: state.filters, isIndex, padRight: getChartPadRight(),
      width: Math.max(240, svgEl.clientWidth || 1000), viewportHeight: window.innerHeight,
      expanded: document.getElementById('chart-panel').classList.contains?.('expanded')
    });
    const { width, compact, mainHeight, totalHeight, padLeft, padRight,
      getX, getY, xTicks, yTicks, todayX, forecastWidth } = layout;
    svgEl.setAttribute?.('viewBox', `0 0 ${width} ${totalHeight}`);
    const lastBar = chartData.at(-1);
    const hasForecast = lastBar.isForecast;

    const svgParts = [];

    // Defs
    svgParts.push(`
    <defs>
      <linearGradient id="bbFillGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.16" />
        <stop offset="50%" stop-color="#3b82f6" stop-opacity="0.06" />
        <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.16" />
      </linearGradient>
      <linearGradient id="forecastBgGrad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.09" />
        <stop offset="100%" stop-color="#f59e0b" stop-opacity="0.17" />
      </linearGradient>
    </defs>
  `);

    // 今日基準與未來 2 個月預測區背景
    if (hasForecast) svgParts.push(`
    <g>
      <rect x="${todayX}" y="20" width="${forecastWidth}" height="${mainHeight - 36}" fill="url(#forecastBgGrad)" />
      <line x1="${todayX}" y1="20" x2="${todayX}" y2="${totalHeight - 34}" stroke="#38bdf8" stroke-width="1.8" stroke-dasharray="5,4" />
      <text x="${padLeft}" y="14" fill="#7dd3fc" font-size="11" font-weight="bold">${state.chartMode === 'FULL_CYCLE' ? '示範走勢' : '歷史行情'}</text>
      <text x="${width - padRight - 5}" y="14" fill="#fbbf24" font-size="11" font-weight="bold" text-anchor="end">未來情境模擬</text>
    </g>
  `);

    // 保留每條格線，避免刻度文字被選取價格遮住一半。
    const activePriceY = getY(activeCandle.close);
    yTicks.forEach((t) => {
      svgParts.push(`<line x1="${padLeft}" y1="${t.y}" x2="${width - padRight}" y2="${t.y}" stroke="#1e293b" stroke-width="1" />`);
      if (Math.abs(t.y - activePriceY) >= 18) {
        svgParts.push(`<text x="${width - padRight + 8}" y="${t.y + 4}" fill="#94a3b8" font-size="${compact ? 12 : 11}" font-family="monospace">${t.value}</text>`);
      }
    });
    svgParts.push(`<text x="${width - 12}" y="16" fill="#cbd5e1" font-size="11" font-weight="bold" text-anchor="end">${stockInfo.isMarketIndex() ? '指數（點）' : '股價 (TWD)'}</text>`);

    drawPriceLayers(svgParts, layout, state, activeCandle);
    if (state.filters.granville) drawRuleMarkers(svgParts, layout, state, activeCandle, isIndex);
    if (state.filters.macd) drawMacd(svgParts, layout, chartData, activeCandle, isIndex);

    // 底部不重疊 X 軸時間刻度
    svgParts.push(`<line x1="${padLeft}" y1="${totalHeight - 34}" x2="${width - padRight}" y2="${totalHeight - 34}" stroke="#334155" stroke-width="1" />`);
    const activeX = getX(activeCandle.index);
    const pillWidth = compact ? 128 : 136;
    const clampedPillX = Math.min(width - padRight - pillWidth / 2, Math.max(padLeft + pillWidth / 2, activeX));
    xTicks.forEach((tick) => {
      if (Math.abs(tick.x - clampedPillX) < 110) return;
      svgParts.push(`
      <g>
        <line x1="${tick.x}" y1="${totalHeight - 34}" x2="${tick.x}" y2="${totalHeight - 28}" stroke="${tick.isToday ? '#38bdf8' : '#64748b'}" stroke-width="${tick.isToday ? '1.8' : '1'}" />
        <text x="${tick.x}" y="${totalHeight - 12}" fill="${tick.isToday ? '#38bdf8' : '#94a3b8'}" font-size="11" font-weight="${tick.isToday ? 'bold' : 'normal'}" font-family="monospace" text-anchor="middle">${tick.date}</text>
      </g>
    `);
    });

    // 互動十字線 + 底部黃金膠囊日期 YYYY/MM/DD (週X)
    const pricePillWidth = padRight - 4;
    svgParts.push(`
    <g pointer-events="none">
      <line x1="${activeX}" y1="20" x2="${activeX}" y2="${totalHeight - 34}" stroke="#fbbf24" stroke-width="1.2" stroke-dasharray="3,3" />
      <line x1="${padLeft}" y1="${activePriceY}" x2="${width - padRight}" y2="${activePriceY}" stroke="#fbbf24" stroke-width="1.2" stroke-dasharray="3,3" />
      <rect x="${width - padRight + 2}" y="${activePriceY - 10}" width="${pricePillWidth}" height="20" rx="4" fill="#f59e0b" />
      <text x="${width - padRight + 2 + pricePillWidth / 2}" y="${activePriceY + 4}" fill="#0f172a" font-size="${compact ? 12 : 11}" font-weight="bold" font-family="monospace" text-anchor="middle">${activeCandle.close.toFixed(2)}</text>

      <rect x="${clampedPillX - pillWidth / 2 - 4}" y="${totalHeight - 32}" width="${pillWidth + 8}" height="28" rx="6" fill="#0f172a" />
      <rect x="${clampedPillX - pillWidth / 2}" y="${totalHeight - 29}" width="${pillWidth}" height="22" rx="5" fill="#f59e0b" stroke="#fef08a" stroke-width="1.2" />
      <text x="${clampedPillX}" y="${totalHeight - 14}" fill="#0f172a" font-size="${compact ? 12 : 11}" font-weight="bold" font-family="monospace" text-anchor="middle">${activeCandle.dateWithDay || activeCandle.date}</text>
    </g>
  `);

    svgEl.innerHTML = svgParts.join('');
  }

  return { getChartPadRight, renderMainChartSVG };
}
