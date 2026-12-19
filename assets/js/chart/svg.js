import { GRANVILLE_RULES_INFO, chartPadLeft, chartPadRight, indexChartPadRight, colors } from '../core/constants.js';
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

    // SVG 座標尺寸計算
    const width = Math.max(240, svgEl.clientWidth || 1000);
    const compact = width < 580;
    const expanded = document.getElementById('chart-panel').classList.contains?.('expanded');
    const mainHeight = expanded ? Math.max(260, window.innerHeight - (compact ? 420 : 380)) : compact ? 245 : 355;
    const macdHeight = state.filters.macd ? (compact ? 86 : 116) : 0;
    const bottomAxisHeight = 42;
    const totalHeight = mainHeight + macdHeight + bottomAxisHeight;
    const padLeft = chartPadLeft;
    const padRight = getChartPadRight();
    const padTop = 28;
    const padBottom = 20;
    const plotWidth = width - padLeft - padRight;
    const plotHeight = mainHeight - padTop - padBottom;

    svgEl.setAttribute?.('viewBox', `0 0 ${width} ${totalHeight}`);

    let minPrice = Infinity;
    let maxPrice = -Infinity;
    chartData.forEach((bar) => {
      const prices = [bar.low, bar.high];
      if (state.filters.bollinger) prices.push(bar.bbLower, bar.bbUpper);
      if (state.filters.granville) prices.push(bar.ma20);
      if (state.filters.showMA60) prices.push(bar.ma60);
      const valid = prices.filter(Number.isFinite);
      minPrice = Math.min(minPrice, ...valid);
      maxPrice = Math.max(maxPrice, ...valid);
    });
    const padding = Math.max((maxPrice - minPrice) * 0.13, maxPrice * 0.005, 0.01);
    const yMin = minPrice - padding;
    const yMax = maxPrice + padding;

    const getY = (price) => padTop + plotHeight - ((price - yMin) / (yMax - yMin)) * plotHeight;
    const getX = (idx) => padLeft + ((idx + 0.5) / chartData.length) * plotWidth;

    const yTicks = [];
    for (let i = 0; i <= 6; i++) {
      const val = yMin + ((yMax - yMin) / 6) * i;
      yTicks.push({ value: val.toFixed(stockInfo.isMarketIndex() ? 2 : 1), y: getY(val) });
    }

    const macdTop = mainHeight + 22;
    const macdPlotHeight = macdHeight - 32;
    let maxMacd = 0.01;
    chartData.forEach((d) => {
      maxMacd = Math.max(maxMacd, Math.abs(d.dif), Math.abs(d.dea), Math.abs(d.macdHist));
    });
    maxMacd *= 1.25;
    const macdZeroY = macdTop + macdPlotHeight / 2;
    const getMacdY = (val) => macdZeroY - (val / maxMacd) * (macdPlotHeight / 2);

    // 不重疊 X 軸時間刻度
    const xTicks = [];
    let lastTickX = -999;
    const stepCount = Math.max(1, Math.ceil(chartData.length / (compact ? 3 : 6)));
    for (let i = 0; i < chartData.length; i++) {
      const x = getX(i);
      const isCandidate = i % stepCount === 0 || i === currentBarIndex || i === chartData.length - 1;
      if (isCandidate && x - lastTickX >= (compact ? 65 : 102) && x <= width - padRight - 30 && x >= padLeft + 28) {
        xTicks.push({ index: i, date: chartData[i].date, isToday: i === currentBarIndex, x });
        lastTickX = x;
      }
    }

    const todayX = getX(currentBarIndex) + plotWidth / chartData.length / 2;
    const forecastWidth = Math.max(0, width - padRight - todayX);
    const lastBar = chartData.at(-1);
    const hasForecast = lastBar.isForecast;

    let svgParts = [];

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

    const indicatorPoints = (key) => chartData.flatMap((bar, index) =>
      Number.isFinite(bar[key]) ? [`${getX(index)},${getY(bar[key])}`] : []
    );

    // 布林通道帶
    if (state.filters.bollinger) {
      const upperPts = indicatorPoints('bbUpper');
      const lowerPts = indicatorPoints('bbLower');
      if (upperPts.length > 1) {
        const polyPts = [...upperPts, ...[...lowerPts].reverse()].join(' ');
        svgParts.push(`
        <g>
          <polygon points="${polyPts}" fill="url(#bbFillGrad)" />
          <polyline fill="none" stroke="${colors.bbBand}" stroke-width="1.2" stroke-opacity="0.7" points="${upperPts.join(' ')}" />
          <polyline fill="none" stroke="${colors.bbBand}" stroke-width="1.2" stroke-opacity="0.7" points="${lowerPts.join(' ')}" />
        </g>
      `);
      }
    }

    if (state.filters.showMA60 && (state.maPeriod !== 60 || !state.filters.granville)) {
      const points = indicatorPoints('ma60');
      if (points.length > 1) {
        svgParts.push(`<polyline fill="none" stroke="${colors.ma60}" stroke-width="1.8" stroke-dasharray="4,3" points="${points.join(' ')}" />`);
      }
    }
    if (state.filters.granville) {
      const points = indicatorPoints('ma20');
      if (points.length > 1) {
        svgParts.push(`<polyline fill="none" stroke="${colors.ma20}" stroke-width="2.8" points="${points.join(' ')}" />`);
      }
    }

    // K 線 (Candlesticks)
    const candleWidth = Math.min(plotWidth / chartData.length * 0.86, Math.max(3.8, (plotWidth / chartData.length) * 0.62));
    chartData.forEach((d, i) => {
      const x = getX(i);
      const up = d.close >= d.open;
      const cColor = up ? colors.up : colors.down;
      const highY = getY(d.high);
      const lowY = getY(d.low);
      const bodyTop = getY(Math.max(d.open, d.close));
      const bodyBottom = getY(Math.min(d.open, d.close));
      const bodyH = Math.max(2.5, bodyBottom - bodyTop);
      const isSelectedRule = d.rule && d.index === activeCandle.index;

      svgParts.push('<g>');
      if (state.filters.priceAction && d.rule) {
        svgParts.push(`
        <circle cx="${x}" cy="${up ? lowY + 4 : highY - 4}" r="${isSelectedRule ? 7 : 4}"
          fill="${up ? colors.upBg : colors.downBg}"
          stroke="${isSelectedRule ? '#fbbf24' : cColor}"
          stroke-width="${isSelectedRule ? '2' : '1'}" />
      `);
      }
      svgParts.push(`
      <line x1="${x}" y1="${highY}" x2="${x}" y2="${lowY}" stroke="${cColor}" stroke-width="1.3" stroke-opacity="${d.isForecast ? 0.8 : 1}" />
      <rect x="${x - candleWidth / 2}" y="${bodyTop}" width="${candleWidth}" height="${bodyH}" fill="${cColor}" fill-opacity="${d.isForecast ? 0.76 : 1}" rx="0.8" />
    </g>`);
    });

    // 買賣點價格對齊收盤刻度，標籤只沿水平方向避讓。
    if (state.filters.granville) {
      const labels = [];
      const leaders = [];
      const markers = [];
      const signals = chartData.filter(bar => GRANVILLE_RULES_INFO[bar.rule])
        .map(bar => ({ bar, x: getX(bar.index), y: getY(bar.close) }));
      // 手機先保留基準、鎖定日與鄰近訊號，游標移動不改變排版。
      const priority = bar => {
        if (bar.index === currentBarIndex) return -2;
        if (!compact) return 0;
        if (bar.date === state.selectedBarDate) return -1;
        return Math.abs(bar.index - currentBarIndex);
      };
      signals.sort((a, b) => priority(a.bar) - priority(b.bar));
      for (const { bar, x, y } of signals) {
        const isBuy = GRANVILLE_RULES_INFO[bar.rule].type === 'BUY';
        const offset = isBuy ? 1 : -1;
        const priceText = stockInfo.isMarketIndex()
          ? Math.round(bar.close).toLocaleString('zh-TW')
          : bar.close.toFixed(2);
        const markerText = `${bar.rule} ${priceText}`;
        const halfWidth = Math.max(23, Math.ceil((markerText.length * 6.4 + 8) / 2));
        const minX = padLeft + halfWidth + 2;
        const maxX = width - padRight - halfWidth - 2;
        const preferredX = x + offset * (halfWidth + 8);
        const blocked = [
          ...signals.filter(point => Math.abs(point.y - y) < 14)
            .map(point => ({ left: point.x - halfWidth - 5, right: point.x + halfWidth + 5 })),
          ...labels.filter(label => Math.abs(label.y - y) < 20)
            .map(label => ({ left: label.x - label.halfWidth - halfWidth - 6, right: label.x + label.halfWidth + halfWidth + 6 }))
        ];
        const labelX = [preferredX, minX, maxX, ...blocked.flatMap(({ left, right }) => [left, right])]
          .sort((a, b) => Math.abs(a - preferredX) - Math.abs(b - preferredX))
          .find(candidate => candidate >= minX && candidate <= maxX &&
            !blocked.some(({ left, right }) => candidate > left && candidate < right));
        const color = bar.index === activeCandle.index ? '#fbbf24' : isBuy ? colors.upBorder : colors.downBorder;
        const attributes = `data-bar-index="${bar.index}" data-rule="${bar.rule}" data-price="${bar.close}" data-date="${bar.date}" class="cursor-pointer"`;
        if (labelX === undefined || (compact && labels.length >= 4)) {
          markers.push(`<circle ${attributes} cx="${x}" cy="${y}" r="4" fill="${color}" />`);
          continue;
        }
        labels.push({ x: labelX, y, halfWidth });
        const labelEdge = labelX - Math.sign(labelX - x) * halfWidth;
        leaders.push(`<line x1="${x}" y1="${y}" x2="${labelEdge}" y2="${y}" stroke="${color}" />`);
        markers.push(`
        <g ${attributes}>
          <circle cx="${x}" cy="${y}" r="3" fill="${color}" />
          <rect x="${labelX - halfWidth}" y="${y - 9}" width="${2 * halfWidth}" height="18" rx="4" fill="#0f172a" stroke="${color}" />
          <text x="${labelX}" y="${y + 4}" fill="#f8fafc" font-size="10.5" font-family="monospace" text-anchor="middle">${markerText}</text>
        </g>
      `);
      }
      svgParts.push(`<g pointer-events="none">${leaders.join('')}</g>`, ...markers);
    }

    // 下方 MACD 面板
    if (state.filters.macd) {
      const barW = (plotWidth / chartData.length) * 0.6;
      const macdBarsHtml = chartData
        .map((d, i) => {
          const x = getX(i);
          const y = getMacdY(d.macdHist);
          const barColor = d.macdHist >= 0 ? colors.up : colors.down;
          return `<rect x="${x - barW / 2}" y="${Math.min(y, macdZeroY)}" width="${barW}" height="${Math.max(1.5, Math.abs(y - macdZeroY))}" fill="${barColor}" fill-opacity="0.65" />`;
        })
        .join('');

      const difPts = chartData.map((d, i) => `${getX(i)},${getMacdY(d.dif)}`).join(' ');
      const deaPts = chartData.map((d, i) => `${getX(i)},${getMacdY(d.dea)}`).join(' ');

      svgParts.push(`
      <g>
        <line x1="${padLeft}" y1="${mainHeight}" x2="${width - padRight}" y2="${mainHeight}" stroke="#334155" stroke-width="1.5" />
        <text x="${padLeft + 6}" y="${macdTop - 4}" fill="#cbd5e1" font-size="10.5" font-weight="bold">
          MACD (12,26,9) · DIF ${stockInfo.isMarketIndex() ? formatIndicator(activeCandle.dif) : activeCandle.dif} / DEA ${stockInfo.isMarketIndex() ? formatIndicator(activeCandle.dea) : activeCandle.dea}
        </text>
        <line x1="${padLeft}" y1="${macdZeroY}" x2="${width - padRight}" y2="${macdZeroY}" stroke="#475569" stroke-width="1" stroke-dasharray="3,3" />
        <text x="${width - padRight + 8}" y="${macdZeroY + 4}" fill="#94a3b8" font-size="10" font-family="monospace">0.00</text>
        ${macdBarsHtml}
        <polyline fill="none" stroke="#e879f9" stroke-width="1.6" points="${difPts}" />
        <polyline fill="none" stroke="#38bdf8" stroke-width="1.5" points="${deaPts}" />
      </g>
    `);
    }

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
