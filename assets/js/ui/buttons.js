import { GRANVILLE_RULE_ORDER } from '../../../shared/indicators.js';
import { GRANVILLE_RULES_INFO, colors } from '../core/constants.js';
import { escapeHtmlAttr } from '../core/format.js';

export function createButtons({ state, document, stockInfo }) {
  function renderPresetButtons() {
    const container = document.getElementById('preset-buttons-container');
    if (!container) return;
    const presets = stockInfo.getPresetsMap();
    const visible = state.watchlist.filter(item => item.enabled !== false);
    const visibleCodes = new Set(visible.map(item => item.code));
    const official = state.officialStocks.filter(item => state.officialCodeSet.has(item.code) && !visibleCodes.has(item.code));
    const items = [
      { code: 'TAIEX', name: '大盤' },
      ...[...visible, ...official].map(item => ({
        code: item.code,
        name: stockInfo.getStockMeta(item.code, presets).name
      }))
    ];
    container.innerHTML = items
      .map((st) => {
        const isSelected = state.selectedStockCode === st.code;
        const label = st.code === 'TAIEX'
          ? '大盤'
          : (st.name && st.name !== st.code ? `${st.code} ${st.name}` : st.code);
        return `<button type="button"
        aria-pressed="${isSelected}" data-stock="${escapeHtmlAttr(st.code)}"
        class="px-2.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
          isSelected ? 'bg-amber-500 text-slate-950 shadow' : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
        }"
      >${escapeHtmlAttr(label)}</button>`;
      })
      .join('');
  }

  function renderRuleJumpButtons() {
    const container = document.getElementById('rule-jump-buttons');
    if (!container) return;
    container.innerHTML = GRANVILLE_RULE_ORDER.map(ruleId => {
      const info = GRANVILLE_RULES_INFO[ruleId];
      const color = info.type === 'BUY' ? colors.upBorder : colors.downBorder;
      return `<button type="button" data-rule-jump="${ruleId}" aria-pressed="false" class="chart-button text-xs font-semibold" style="color:${color}">
      ${info.shortLabel}
    </button>`;
    }).join('');
  }

  function renderModeButtons() {
    const activeClass = 'bg-amber-500 text-slate-950';
    const inactiveClass = 'text-slate-300 hover:text-white';
    for (const [id, mode] of [['mode-btn-forecast', 'RECENT_FORECAST'], ['mode-btn-fullcycle', 'FULL_CYCLE']]) {
      const button = document.getElementById(id);
      const active = state.chartMode === mode;
      button.className = `min-h-8 px-3 rounded text-sm font-semibold ${active ? activeClass : inactiveClass}`;
      button.setAttribute?.('aria-pressed', String(active));
    }
  }

  function renderFilterButtons() {
    const layers = { granville: 'granville', bollinger: 'bollinger', macd: 'macd', priceAction: 'pa' };
    for (const [key, id] of Object.entries(layers)) {
      const button = document.getElementById(`filter-btn-${id}`);
      button.setAttribute?.('aria-pressed', String(state.filters[key]));
      button.className = `chart-button ${state.filters[key] ? 'bg-slate-800 font-semibold' : 'text-slate-400'}`;
    }
    const showSeasonLine = state.filters.showMA60 && (state.maPeriod !== 60 || !state.filters.granville);
    const granvilleLegend = document.querySelector?.('[data-legend="granville"]');
    const ma60Legend = document.querySelector?.('[data-legend="ma60"]');
    const bbLegend = document.querySelector?.('[data-legend="bollinger"]');
    if (granvilleLegend) granvilleLegend.hidden = !state.filters.granville;
    if (ma60Legend) ma60Legend.hidden = !showSeasonLine;
    if (bbLegend) bbLegend.hidden = !state.filters.bollinger;
  }

  return { renderPresetButtons, renderRuleJumpButtons, renderModeButtons, renderFilterButtons };
}
