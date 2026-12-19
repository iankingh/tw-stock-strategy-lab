import { computePriceDelta, formatPriceDelta, summarizeGranvillePoints, GRANVILLE_RULE_ORDER } from '../../../shared/indicators.js';
import { GRANVILLE_RULES_INFO, colors } from '../core/constants.js';
import { dailyChangeColor } from '../core/format.js';

export function createScenarios({ state, document, stockInfo, candleInfo }) {
  function renderScenarioCards() {
    const future = state.chartData.filter(bar => bar.isForecast);
    const container = document.getElementById('scenario-cards-container');
    const title = document.getElementById('scenario-box-title');
    const demo = state.chartMode === 'FULL_CYCLE';
    title.textContent = demo ? '示範情境點' : '未來情境模擬';
    if (!future.length) {
      container.textContent = candleInfo.getForecastUnavailableMessage();
      return;
    }

    const baseClose = state.chartData[state.currentBarIndex]?.close;
    const points = future.filter(bar => bar.rule && (demo || bar.isPresetScenario));
    const period = document.createElement('p');
    period.className = 'text-slate-400';
    period.textContent = `${future[0].date} ～ ${future.at(-1).date}`;
    container.innerHTML = points.map(bar => {
      const delta = Number.isFinite(baseClose) ? computePriceDelta(bar.close, baseClose) : candleInfo.getCandleDelta(bar);
      const deltaText = formatPriceDelta(delta.change, delta.changePct, { isIndex: stockInfo.isMarketIndex() });
      return `
      <button type="button" data-select-bar="${bar.index}" aria-pressed="false"
        class="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700 px-3 py-1.5 text-left hover:border-amber-400">
        <span><span class="font-semibold text-slate-100">${GRANVILLE_RULES_INFO[bar.rule].shortLabel}</span>
        <span class="block font-mono text-slate-400">${bar.date}</span></span>
        <span class="text-right">
          <strong class="block font-mono text-amber-300">${stockInfo.displayLevel(bar.close, true)}</strong>
          <span class="block font-mono text-[11px]" style="color:${dailyChangeColor(delta.changePct)}">${deltaText}</span>
        </span>
      </button>`;
    }).join('');
    if (!points.length) container.textContent = '這段期間沒有情境點';
    container.prepend?.(period);
  }

  function getGranvilleSummaryPoints() {
    if (!state.chartData.length || state.currentBarIndex < 0) return [];
    return summarizeGranvillePoints(state.chartData, state.currentBarIndex, state.maPeriod, state.bbStd) || [];
  }

  function renderBottomMatrix() {
    const grid = document.getElementById('granville-matrix-grid');
    if (!grid) return;
    const points = getGranvilleSummaryPoints();
    const pointByRule = new Map(points.map(pt => [pt.rule, pt]));

    grid.innerHTML = GRANVILLE_RULE_ORDER
      .map((ruleId) => {
        const rule = GRANVILLE_RULES_INFO[ruleId];
        const isBuy = rule.type === 'BUY';
        const pt = pointByRule.get(ruleId);
        const hasPrice = pt && Number.isFinite(pt.price);
        const statusBadgeClass = pt?.status === 'historical'
          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
          : pt?.status === 'scenario'
            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
            : 'bg-slate-800 text-slate-300 border-slate-700';
        const statusText = pt ? `${pt.statusLabel || '基準參考價'} ${pt.date || ''}`.trim() : '載入日 K 後計算';
        const priceText = hasPrice ? stockInfo.displayLevel(pt.price, true) : '—';

        return `
        <button type="button" data-rule-jump="${rule.id}" aria-pressed="false"
          class="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-left hover:border-slate-600">
          <div>
            <div class="flex items-center justify-between gap-2 mb-1.5">
              <span class="text-xs font-mono font-bold px-2 py-0.5 rounded" style="background-color:${isBuy ? colors.upBg : colors.downBg}; color:${isBuy ? colors.up : colors.down}">
                ${rule.shortLabel}
              </span>
              <span class="text-slate-500 text-xs">➔</span>
            </div>
            <div class="mb-2 flex flex-wrap items-baseline justify-between gap-1 rounded-lg border border-slate-800/90 bg-slate-950/70 px-2.5 py-1.5">
              <span class="rounded border px-1.5 py-0.5 text-[10px] font-medium ${statusBadgeClass}">${statusText}</span>
              <strong class="font-mono text-sm text-amber-300">${priceText}</strong>
            </div>
            <p class="text-xs font-semibold text-slate-200">${rule.name}</p>
            <p class="text-[11px] text-slate-400 mt-1 leading-relaxed">${rule.granvilleDesc}</p>
          </div>
          <div class="mt-2.5 pt-2 border-t border-slate-800/80 text-[11px] text-amber-300/90 font-medium truncate">
            板機：${rule.paTrigger}
          </div>
        </button>
      `;
      })
      .join('');
  }

  return { renderScenarioCards, getGranvilleSummaryPoints, renderBottomMatrix };
}
