import { keepFocusInside } from '../ui/events.js';
import { chartPadLeft } from '../core/constants.js';
import { formatIndicator } from '../core/format.js';

export function createInteraction({
  state, window, document, rebuildAndRenderAll, stockInfo,
  candleInfo, chartView, sidebar, scenarios
}) {
  function setRuleStatus(message) {
    const status = document.getElementById('rule-jump-status');
    status.hidden = !message;
    status.textContent = message;
  }

  function renderChartSelection() {
    const selected = state.chartData.find(bar => bar.date === state.selectedBarDate);
    for (const el of document.querySelectorAll('[data-select-bar]')) {
      el.setAttribute?.('aria-pressed', String(selected?.index === Number(el.dataset.selectBar)));
    }
    for (const el of document.querySelectorAll('[data-rule-jump]')) {
      el.setAttribute?.('aria-pressed', String(selected?.rule === el.dataset.ruleJump));
    }
    const active = candleInfo.getActiveCandle();
    document.getElementById('chart-selection-status').textContent = active
      ? `${selected ? '已選取' : '基準日'} ${active.dateWithDay}，收盤 ${formatIndicator(active.close)}`
      : '';
    chartView.renderMainChartSVG();
    sidebar.renderRightSidebar();
  }

  function selectRule(ruleId, barIndex) {
    let targetBar;
    if (barIndex !== undefined && barIndex !== null) {
      targetBar = state.chartData[barIndex];
    } else {
      // 優先定位離基準日最近一次的歷史觸發點，無歷史點才跳往最近預測情境點
      targetBar = state.chartData.findLast(bar => !bar.isForecast && bar.index <= state.currentBarIndex && bar.rule === ruleId)
        || state.chartData.find(bar => bar.isForecast && bar.rule === ruleId);
    }
    if (targetBar?.rule !== ruleId) {
      const refPt = scenarios.getGranvilleSummaryPoints().find(pt => (pt.rule) === ruleId);
      const refHint = refPt && Number.isFinite(refPt.price)
        ? `（基準日 ${refPt.date} 理論參考價 ${stockInfo.displayLevel(refPt.price, true)}）`
        : '';
      setRuleStatus(`此圖沒有 ${ruleId} 訊號${refHint}。`);
      return;
    }
    focusBarIndex(targetBar.index, true);
  }

  function focusBarIndex(idx, jump = false) {
    const bar = state.chartData[idx];
    if (!bar) return;
    setRuleStatus('');
    state.selectedBarDate = bar.date;
    state.hoveredIndex = null;
    renderChartSelection();
    if (jump) {
      document.getElementById('chart-top-hud')?.scrollIntoView?.({ block: 'nearest' });
      document.getElementById('main-strategy-svg')?.focus?.({ preventScroll: true });
    }
  }

  function moveChartSelection(step) {
    const candle = candleInfo.getActiveCandle();
    if (candle) focusBarIndex(Math.min(state.chartData.length - 1, Math.max(0, candle.index + step)));
  }

  function resetChartSelection() {
    setRuleStatus('');
    state.selectedBarDate = null;
    state.hoveredIndex = null;
    renderChartSelection();
  }

  function updateIndicatorParams() {
    state.maPeriod = Number(document.getElementById('select-ma-period').value);
    state.bbStd = Number(document.getElementById('select-bb-std').value);
    state.hoveredIndex = null;
    setRuleStatus('');
    rebuildAndRenderAll();
  }

  function initChartExpansion() {
    const panel = document.getElementById('chart-panel');
    const button = document.getElementById('chart-expand');
    const fallback = document.getElementById('chart-overlay');
    const parent = panel.parentElement;
    function setExpanded(expanded) {
      panel.classList.toggle('expanded', expanded);
      button.setAttribute('aria-pressed', String(expanded));
      button.textContent = expanded ? '退出全螢幕' : '全螢幕';
      panel.scrollTop = 0;
      button.focus({ preventScroll: true });
      chartView.renderMainChartSVG();
    }
    function exit() {
      if (document.fullscreenElement === panel) {
        document.exitFullscreen();
      } else if (fallback.open) {
        fallback.close();
        parent.prepend(panel);
        setExpanded(false);
      }
    }
    button.addEventListener('click', async () => {
      if (panel.classList.contains('expanded')) return exit();
      if (document.fullscreenEnabled && panel.requestFullscreen) {
        try {
          await panel.requestFullscreen();
          return;
        } catch {
          // 內嵌瀏覽器可能拒絕全螢幕，改用佔滿視窗的對話框。
        }
      }
      fallback.append(panel);
      fallback.showModal();
      setExpanded(true);
    });
    document.addEventListener('fullscreenchange', () => {
      if (!fallback.open) setExpanded(document.fullscreenElement === panel);
    });
    fallback.addEventListener('cancel', event => {
      event.preventDefault();
      exit();
    });
    panel.addEventListener('keydown', event => {
      if (!panel.classList.contains('expanded')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        exit();
      } else if (event.key === 'Tab') keepFocusInside(event, panel);
    }, true);
    window.addEventListener('resize', () => {
      if (panel.classList.contains('expanded')) chartView.renderMainChartSVG();
    });
  }

  function bindChart() {
    for (const id of ['select-ma-period', 'select-bb-std']) {
      document.getElementById(id)?.addEventListener?.('change', updateIndicatorParams);
    }

    const svgEl = document.getElementById('main-strategy-svg');
    function barIndexAtPointer(event) {
      const marker = event.target.closest?.('[data-bar-index]');
      if (marker) return Number(marker.dataset.barIndex);
      const bounds = svgEl.getBoundingClientRect();
      const width = svgEl.viewBox.baseVal.width;
      const x = (event.clientX - bounds.left) * width / bounds.width;
      return Math.floor((x - chartPadLeft) / (width - chartPadLeft - chartView.getChartPadRight()) * state.chartData.length);
    }
    let hoverRafId = null;
    svgEl.addEventListener('pointermove', event => {
      if (event.pointerType !== 'mouse' || state.selectedBarDate) return;
      const bar = state.chartData[barIndexAtPointer(event)];
      if (bar && state.hoveredIndex !== bar.index) {
        state.hoveredIndex = bar.index;
        if (typeof window.requestAnimationFrame === 'function') {
          if (hoverRafId === null) {
            hoverRafId = window.requestAnimationFrame(() => {
              hoverRafId = null;
              chartView.renderMainChartSVG();
              sidebar.renderRightSidebar();
            });
          }
        } else {
          chartView.renderMainChartSVG();
          sidebar.renderRightSidebar();
        }
      }
    });
    svgEl.addEventListener('pointerleave', () => {
      if (hoverRafId !== null && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(hoverRafId);
        hoverRafId = null;
      }
      if (state.hoveredIndex === null) return;
      state.hoveredIndex = null;
      chartView.renderMainChartSVG();
      sidebar.renderRightSidebar();
    });
    svgEl.addEventListener('click', event => focusBarIndex(barIndexAtPointer(event)));
    svgEl.addEventListener('keydown', event => {
      if (event.defaultPrevented || !['ArrowLeft', 'ArrowRight', 'Home', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Home' || event.key === 'Escape') resetChartSelection();
      else moveChartSelection(event.key === 'ArrowLeft' ? -1 : 1);
    });
    let chartWidth = 0;
    if (typeof window.ResizeObserver !== 'undefined' && svgEl.parentElement) {
      new window.ResizeObserver(([entry]) => {
        const width = entry.contentRect.width;
        if (width === chartWidth) return;
        chartWidth = width;
        if (width) chartView.renderMainChartSVG();
      }).observe(svgEl.parentElement);
    }
  }

  return {
    setRuleStatus,
    renderChartSelection,
    selectRule,
    focusBarIndex,
    moveChartSelection,
    resetChartSelection,
    initChartExpansion,
    bindChart
  };
}
