import { colors } from '../core/constants.js';
import { formatIndicator } from '../core/format.js';

export function drawPriceLayers(svgParts, layout, state, activeCandle) {
  const { chartData } = state;
  const { getX, getY, plotWidth } = layout;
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
}

export function drawMacd(svgParts, layout, chartData, activeCandle, isIndex) {
  const { plotWidth, getX, getMacdY, macdTop, macdZeroY, mainHeight, width, padLeft, padRight } = layout;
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
      MACD (12,26,9) · DIF ${isIndex ? formatIndicator(activeCandle.dif) : activeCandle.dif} / DEA ${isIndex ? formatIndicator(activeCandle.dea) : activeCandle.dea}
    </text>
    <line x1="${padLeft}" y1="${macdZeroY}" x2="${width - padRight}" y2="${macdZeroY}" stroke="#475569" stroke-width="1" stroke-dasharray="3,3" />
    <text x="${width - padRight + 8}" y="${macdZeroY + 4}" fill="#94a3b8" font-size="10" font-family="monospace">0.00</text>
    ${macdBarsHtml}
    <polyline fill="none" stroke="#e879f9" stroke-width="1.6" points="${difPts}" />
    <polyline fill="none" stroke="#38bdf8" stroke-width="1.5" points="${deaPts}" />
  </g>
`);
}
