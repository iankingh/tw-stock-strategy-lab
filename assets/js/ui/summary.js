import { computePriceDelta, formatPriceDelta } from '../../../shared/indicators.js';
import { direction, isDirection } from '../../../shared/daily-model.js';
import { formatStockLabel, safeNumber, formatIndicator, formatPercent, dailyChangeColor } from '../core/format.js';

export function createSummaryView({ state, document, clockNow, todayInTaipei, stockInfo, candleInfo }) {
  function renderPremarketResult(request) {
    const result = document.getElementById('premarket-result');
    result.hidden = !request?.record;
    if (result.hidden) return;
    const { actualClose, previousClose, record } = request;
    const ready = Number.isFinite(actualClose) && actualClose > 0;
    document.getElementById('result-pending').hidden = ready;
    document.getElementById('result-details').hidden = !ready;
    if (!ready) return;

    const error = Math.abs(actualClose - record.price);
    const change = previousClose > 0 ? actualClose - previousClose : null;
    const actualDirection = change === null ? null : direction(change);
    const known = actualDirection && isDirection(record.direction);
    const hit = document.getElementById('result-hit');
    const trend = document.getElementById('result-direction');
    document.getElementById('result-actual').textContent = stockInfo.displayLevel(actualClose, true);
    document.getElementById('result-error').textContent = `${stockInfo.displayLevel(error, true)}（${(error / actualClose * 100).toFixed(2)}%）`;
    trend.textContent = actualDirection ?? '—';
    trend.style.color = dailyChangeColor(change ?? 0);
    hit.textContent = !known ? '方向待核對' : actualDirection === record.direction ? '方向命中' : '方向未命中';
    hit.style.color = !known ? '#cbd5e1' : actualDirection === record.direction ? '#6ee7b7' : '#fcd34d';
  }

  function renderPremarketSummary() {
    const panel = document.getElementById('premarket-summary');
    panel.hidden = state.chartMode === 'FULL_CYCLE';
    if (panel.hidden) return;
    const request = state.premarket;
    const date = request?.date ?? todayInTaipei();
    const dateLabel = document.getElementById('premarket-date');
    dateLabel.dateTime = date;
    dateLabel.textContent = date;
    const record = request?.record;
    renderPremarketResult(request);
    const status = document.getElementById('premarket-status');
    document.getElementById('premarket-values').hidden = !record;
    status.hidden = Boolean(record);
    if (record) {
      document.getElementById('premarket-price').textContent = stockInfo.displayLevel(record.price, true);
      const delta = request?.delta?.change != null
        ? request.delta
        : computePriceDelta(record.price, safeNumber(request?.previousClose));
      const deltaText = formatPriceDelta(delta.change, delta.changePct, { isIndex: stockInfo.isMarketIndex() });
      const deltaEl = document.getElementById('premarket-delta');
      const deltaWrap = document.getElementById('premarket-delta-wrap');
      if (deltaEl) {
        deltaEl.textContent = deltaText;
        deltaEl.style.color = dailyChangeColor(delta.changePct ?? (record.direction === '漲' ? 1 : record.direction === '跌' ? -1 : 0));
      }
      if (deltaWrap) deltaWrap.hidden = deltaText === '—';

      const direction = document.getElementById('premarket-direction');
      direction.textContent = record.direction;
      direction.style.color = dailyChangeColor(record.direction === '漲' ? 1 : record.direction === '跌' ? -1 : 0);
      const time = document.getElementById('premarket-recorded');
      time.dateTime = `${date}T${record.time}+08:00`;
      time.textContent = `${record.time} 記錄（台灣）`;
    } else {
      const reqStatus = request?.status ?? 'loading';
      if (reqStatus !== 'loading' && reqStatus !== 'closed' && !stockInfo.isOfficialTrackedStock(state.selectedStockCode, date)) {
        status.textContent = '自選觀測標的（非固定排程發布 CSV；右側預測區顯示即時模型推算）';
        return;
      }
      const messages = {
        loading: '讀取今日盤前紀錄…',
        ready: clockNow().hour >= 9 ? '今日盤前已截止，缺少當日預測' : '今日尚無盤前預測',
        error: '盤前紀錄讀取失敗，請重新整理',
        closed: '今日休市'
      };
      status.textContent = messages[reqStatus];
    }
  }

  function renderSummaryBanner() {
    const stock = stockInfo.getCurrentStock();
    const base = state.chartData[state.currentBarIndex];
    const hasDistinctName = stock.name && stock.name !== stock.code;
    const title = stockInfo.isMarketIndex() ? '台灣加權指數（TAIEX）' : (hasDistinctName ? `${stock.code} ${stock.name}` : stock.code);
    document.getElementById('mobile-stock-title').textContent = title;

    document.getElementById('stock-sector-badge').textContent = stock.sector;
    document.getElementById('stock-title').textContent = title;
    document.getElementById('stock-en-name').textContent = stock.enName;

    const addBtn = document.getElementById('add-current-stock-btn');
    if (addBtn) {
      const canQuickAdd = !stockInfo.isMarketIndex() && !stockInfo.isInWatchlist(stock.code);
      addBtn.hidden = !canQuickAdd;
      if (canQuickAdd) addBtn.textContent = `＋加入觀察（${formatStockLabel(stock.code, stock.name)}）`;
    }

    const intradayLink = document.getElementById('intraday-quote-link');
    if (intradayLink) {
      intradayLink.href = stockInfo.getIntradayQuoteUrl(stock.code, stock.market);
      intradayLink.textContent = stockInfo.isMarketIndex() ? '大盤盤中行情 ↗' : `盤中行情（${formatStockLabel(stock.code, stock.name)}）↗`;
      intradayLink.title = stockInfo.isMarketIndex()
        ? '另開證交所基本市況報導大盤即時頁'
        : `另開證交所基本市況報導 ${formatStockLabel(stock.code, stock.name)} 五檔即時頁`;
    }

    let latest;
    if (state.chartMode === 'FULL_CYCLE') {
      if (base) {
        const baseDelta = candleInfo.getCandleDelta(base);
        latest = {
          price: base.close,
          date: base.date.replaceAll('/', '-'),
          change: baseDelta.change,
          changePct: baseDelta.changePct ?? base.changePct,
          source: base.isManuallyAdjusted ? '全週期示範 · 已手動校正' : '全週期示範（合成走勢）'
        };
      } else {
        latest = null;
      }
    } else {
      latest = candleInfo.latestCloseForStock(todayInTaipei());
    }

    const priceLabel = state.chartMode === 'FULL_CYCLE' ? '示範基準價' : '最新收盤';
    document.getElementById('today-price-label').textContent = latest ? `${priceLabel}（${latest.date}）` : priceLabel;

    const priceEl = document.getElementById('stock-current-price');
    priceEl.textContent = latest ? stockInfo.displayLevel(latest.price, true) : '—';
    priceEl.style.color = dailyChangeColor(latest?.changePct);

    const changeEl = document.getElementById('stock-price-change');
    if (changeEl) {
      const resolvedDelta = latest?.change != null
        ? { change: latest.change, changePct: latest.changePct }
        : (latest && Number.isFinite(latest.changePct) && latest.changePct > -100
            ? computePriceDelta(latest.price, latest.price / (1 + latest.changePct / 100))
            : { change: null, changePct: null });
      changeEl.textContent = latest
        ? formatPriceDelta(resolvedDelta.change, resolvedDelta.changePct, { isIndex: stockInfo.isMarketIndex() })
        : '—';
      changeEl.style.color = dailyChangeColor(resolvedDelta.changePct ?? latest?.changePct);
    }

    document.getElementById('stock-close-source').textContent = latest?.source ?? '';

    document.getElementById('ma20-label-title').textContent = `生命線 MA${state.maPeriod}`;
    document.getElementById('stock-ma20-val').textContent = stockInfo.displayLevel(base?.ma20);
    document.getElementById('stock-ma60-val').textContent = stockInfo.displayLevel(base?.ma60);
    document.getElementById('stock-ma60-summary').hidden = state.maPeriod === 60;
    document.getElementById('stock-summary-status').textContent = base
      ? `基準日乖離率 ${formatPercent(base.bias20)}`
      : '';
    document.getElementById('stock-strategy-advice').textContent =
      base?.source === 'manual' || base?.isManuallyAdjusted ? '已依校正後的基準價重新計算圖表。' : '';
    document.getElementById('manual-price-input').placeholder = base ? formatIndicator(base.close) : '';
    document.getElementById('legend-ma-period').textContent = `MA${state.maPeriod}`;
    document.getElementById('legend-bb-std').textContent = `${state.bbStd}`;
  }

  return { renderPremarketSummary, renderSummaryBanner };
}
