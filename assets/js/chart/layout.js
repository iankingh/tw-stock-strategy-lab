import { chartPadLeft } from '../core/constants.js';

export function chartLayout({ chartData, filters, currentBarIndex, isIndex, padRight, width, expanded, viewportHeight }) {
  const compact = width < 580;
  const mainHeight = expanded ? Math.max(260, viewportHeight - (compact ? 420 : 380)) : compact ? 245 : 355;
  const macdHeight = filters.macd ? (compact ? 86 : 116) : 0;
  const bottomAxisHeight = 42;
  const totalHeight = mainHeight + macdHeight + bottomAxisHeight;
  const padLeft = chartPadLeft;
  const padTop = 28;
  const padBottom = 20;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = mainHeight - padTop - padBottom;

  let minPrice = Infinity;
  let maxPrice = -Infinity;
  chartData.forEach((bar) => {
    const prices = [bar.low, bar.high];
    if (filters.bollinger) prices.push(bar.bbLower, bar.bbUpper);
    if (filters.granville) prices.push(bar.ma20);
    if (filters.showMA60) prices.push(bar.ma60);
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
    yTicks.push({ value: val.toFixed(isIndex ? 2 : 1), y: getY(val) });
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

  return {
    width, compact, mainHeight, totalHeight, padLeft, padRight, plotWidth,
    getX, getY, getMacdY, xTicks, yTicks, macdTop, macdZeroY, todayX, forecastWidth
  };
}
