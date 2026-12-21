import { GRANVILLE_RULES_INFO, colors } from '../core/constants.js';

export function drawRuleMarkers(svgParts, layout, state, activeCandle, isIndex) {
  const { chartData, currentBarIndex, selectedBarDate } = state;
  const { getX, getY, compact, width, padLeft, padRight } = layout;
  const labels = [];
  const leaders = [];
  const markers = [];
  const signals = chartData.filter(bar => GRANVILLE_RULES_INFO[bar.rule])
    .map(bar => ({ bar, x: getX(bar.index), y: getY(bar.close) }));
  // 手機先保留基準、鎖定日與鄰近訊號，游標移動不改變排版。
  const priority = bar => {
    if (bar.index === currentBarIndex) return -2;
    if (!compact) return 0;
    if (bar.date === selectedBarDate) return -1;
    return Math.abs(bar.index - currentBarIndex);
  };
  signals.sort((a, b) => priority(a.bar) - priority(b.bar));
  for (const { bar, x, y } of signals) {
    const isBuy = GRANVILLE_RULES_INFO[bar.rule].type === 'BUY';
    const offset = isBuy ? 1 : -1;
    const priceText = isIndex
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
