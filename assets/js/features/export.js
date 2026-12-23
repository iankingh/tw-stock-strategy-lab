import { formatPriceDelta } from '../../../shared/indicators.js';
import { escapeCSVCell } from '../../../shared/tracked-stocks.js';
import { GRANVILLE_RULES_INFO } from '../core/constants.js';
import { sanitizeFilenamePart, formatStockLabel, formatStockFilePrefix } from '../core/format.js';

export function createDownloads({
  state, document, clockNow, todayInTaipei, exportStrategyScreenshot,
  stockInfo, feedback, candleInfo, scenarios
}) {
  // 下載 CSV 圖表資料（含漲跌差額與漲跌幅 %）
  function exportChartDataCSV() {
    if (!state.chartData.length) return;
    const stock = stockInfo.getCurrentStock();
    const levels = stockInfo.isMarketIndex() ? ['開盤指數(點)', '最高指數(點)', '最低指數(點)', '收盤指數(點)'] : ['開盤價', '最高價', '最低價', '收盤價'];
    const changeColName = stockInfo.isMarketIndex() ? '漲跌點數' : '漲跌價差';
    const headers = ['日期(YYYY/MM/DD)', '股票代號', '股票名稱', '區間類型', ...levels, changeColName, '漲跌幅(%)', state.maPeriod === 60 ? 'MA60（選定週期）' : `MA${state.maPeriod}`, 'MA60', '布林上軌', '布林下軌', '乖離率(%)', 'MACD(DIF)', 'MACD(DEA)', '葛蘭碧買賣點', '關鍵K線(PA)'];
    const rows = state.chartData.map((d) => {
      const delta = candleInfo.getCandleDelta(d);
      return [
        d.date,
        stock.code,
        stock.name === stock.code ? '' : stock.name,
        candleInfo.getCandleSourceLabel(d),
        d.open,
        d.high,
        d.low,
        d.close,
        delta.change ?? 0,
        d.changePct,
        d.ma20,
        d.ma60,
        d.bbUpper,
        d.bbLower,
        d.bias20,
        d.dif,
        d.dea,
        d.rule || '',
        d.paPattern || ''
      ];
    });

    const csvContent = '\uFEFF' + [headers.map(escapeCSVCell).join(','), ...rows.map((r) => r.map(escapeCSVCell).join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const filePrefix = formatStockFilePrefix(stock.code, stock.name);
    feedback.triggerBlobDownload(blob, `${filePrefix}_葛蘭碧2個月預測報表.csv`);
    feedback.showToast(`已匯出 ${formatStockLabel(stock.code, stock.name)} 完整 CSV 報表！`);
  }

  // 下載 JSON 策略資料
  function exportStrategyJSON() {
    const base = state.chartData[state.currentBarIndex];
    if (!base) return;
    const stock = stockInfo.getCurrentStock();
    const last = state.chartData.at(-1);
    const history = state.chartData.slice(0, state.currentBarIndex + 1);
    const payload = {
      exportedAt: clockNow().iso,
      todayBaseline: base.date,
      twoMonthForecastEnd: last.isForecast ? last.date : null,
      stock: {
        ...stock,
        unit: stockInfo.isMarketIndex() ? '點' : '元',
        basePrice: history[0].close,
        peakPrice: Math.max(...history.map((bar) => bar.high)),
        dipPrice: Math.min(...history.map((bar) => bar.low)),
        currentPrice: base.close,
        selectedMACurrent: base.selectedMA,
        ma20Current: base.ma20,
        ma60Current: base.ma60
      },
      parameters: { maPeriod: state.maPeriod, bollingerStd: state.bbStd },
      granvillePoints: scenarios.getGranvilleSummaryPoints(),
      chartData: state.chartData.map((bar) => ({ ...bar, sourceLabel: candleInfo.getCandleSourceLabel(bar) }))
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const safeCode = sanitizeFilenamePart(stock.code);
    feedback.triggerBlobDownload(blob, `${safeCode}_strategy_report.json`);
    feedback.showToast(`已匯出 ${formatStockLabel(stock.code, stock.name)} JSON 策略診斷報告！`);
  }

  function buildScreenshotPayload() {
    const base = state.chartData[state.currentBarIndex];
    if (!base) return null;
    const stock = stockInfo.getCurrentStock();
    const clock = clockNow();
    const latest = state.chartMode === 'FULL_CYCLE'
      ? {
          price: base.close,
          date: base.date.replaceAll('/', '-'),
          ...candleInfo.getCandleDelta(base),
          source: base.isManuallyAdjusted ? '全週期示範 · 已手動校正' : '全週期示範（合成走勢）'
        }
      : base.source === 'manual'
        ? {
            price: base.close,
            date: base.date.replaceAll('/', '-'),
            ...candleInfo.getCandleDelta(base),
            source: '手動校正基準價'
          }
        : (candleInfo.latestCloseForStock(todayInTaipei()) || {
            price: base.close,
            date: base.date.replaceAll('/', '-'),
            ...candleInfo.getCandleDelta(base),
            source: candleInfo.getCandleSourceLabel(base)
          });

    const deltaText = formatPriceDelta(latest.change, latest.changePct, { isIndex: stockInfo.isMarketIndex() });
    const summaryPoints = scenarios.getGranvilleSummaryPoints().map(pt => {
      const id = pt.rule;
      const info = GRANVILLE_RULES_INFO[id] || {};
      return {
        ...pt,
        id,
        ruleId: id,
        shortLabel: info.shortLabel || id,
        name: info.name || id,
        type: info.type || (String(id).startsWith('B') ? 'BUY' : 'SELL'),
        priceFormatted: stockInfo.displayLevel(pt.price, true)
      };
    });

    const premarketRecord = state.premarket?.code === stock.code ? state.premarket.record : null;
    const premarketDelta = premarketRecord
      ? formatPriceDelta(state.premarket.delta?.change, state.premarket.delta?.changePct, { isIndex: stockInfo.isMarketIndex() })
      : null;

    const filePrefix = formatStockFilePrefix(stock.code, stock.name);

    return {
      svgElement: document.getElementById('main-strategy-svg'),
      bars: state.chartData,
      currentBarIndex: state.currentBarIndex,
      stock: {
        ...stock,
        isIndex: stockInfo.isMarketIndex(),
        unit: stockInfo.isMarketIndex() ? '點' : '元'
      },
      code: stock.code,
      name: stock.name,
      isIndex: stockInfo.isMarketIndex(),
      closePrice: latest.price,
      priceFormatted: stockInfo.displayLevel(latest.price, true),
      change: latest.change,
      changePct: latest.changePct,
      deltaFormatted: deltaText,
      closeDate: latest.date,
      closeSource: latest.source,
      maPeriod: state.maPeriod,
      bbStd: state.bbStd,
      maValue: base.ma20,
      biasPct: base.bias20,
      maFormatted: stockInfo.displayLevel(base.ma20),
      premarket: premarketRecord
        ? {
            ...premarketRecord,
            priceFormatted: stockInfo.displayLevel(premarketRecord.price, true),
            deltaFormatted: premarketDelta
          }
        : null,
      capturedAt: clock.timestamp,
      taipeiTimestamp: clock.timestamp,
      granvillePoints: summaryPoints,
      filename: `${filePrefix}_葛蘭碧策略圖卡_${clock.date}.png`
    };
  }

  async function triggerStrategyScreenshot(mode = 'download') {
    const payload = buildScreenshotPayload();
    if (!payload) return null;
    try {
      const result = await exportStrategyScreenshot(payload, {
        mode,
        action: mode,
        copy: mode === 'copy',
        filename: payload.filename,
        document,
        URL
      });
      const label = formatStockLabel(payload.code, payload.name);
      if (mode === 'copy' && result?.copied) {
        feedback.showToast(`已複製 ${label} 策略圖卡至剪貼簿！`);
      } else {
        feedback.showToast(`已匯出 ${label} 策略圖卡（含八大買賣點）！`);
      }
      return result;
    } catch {
      feedback.showToast('截圖產生失敗，請稍後再試或改用桌面瀏覽器。');
      return null;
    }
  }

  return {
    exportChartDataCSV,
    exportStrategyJSON,
    buildScreenshotPayload,
    triggerStrategyScreenshot
  };
}
