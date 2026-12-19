export function createControls({
  state, document, todayInTaipei, rebuildAndRenderAll, stockInfo,
  feedback, buttons, chartView, watchlist, market, premarket, interaction
}) {
  function setStockControls(open) {
    const controls = document.getElementById('stock-controls');
    if (controls?.dataset) controls.dataset.open = String(open);
    document.getElementById('stock-controls-toggle')?.setAttribute?.('aria-expanded', String(open));
  }

  function selectStock(code) {
    state.selectedStockCode = code;
    state.chartMode = 'RECENT_FORECAST';
    state.selectedBarDate = null;
    state.hoveredIndex = null;
    watchlist.closeWatchlistModal();
    const toggle = document.getElementById('stock-controls-toggle');
    const returningHome = document.activeElement?.id === 'mobile-market-home';
    if (toggle?.offsetWidth && (returningHome || document.getElementById('stock-controls')?.contains?.(document.activeElement))) {
      toggle.focus?.();
    }
    setStockControls(false);
    interaction.setRuleStatus('');
    premarket.loadPremarket(code);
    market.fetchRealTaiwanStockData(code);
  }

  function setChartMode(mode) {
    if (state.chartMode === mode) return;
    state.chartMode = mode;
    if (mode === 'RECENT_FORECAST' && state.premarket?.date !== todayInTaipei()) premarket.loadPremarket(state.selectedStockCode);
    state.selectedBarDate = null;
    state.hoveredIndex = null;
    interaction.setRuleStatus('');
    rebuildAndRenderAll();
  }

  function toggleFilter(key) {
    state.filters[key] = !state.filters[key];
    buttons.renderFilterButtons();
    chartView.renderMainChartSVG();
  }

  function bindControls() {
    const stockToggle = document.getElementById('stock-controls-toggle');
    stockToggle?.addEventListener?.('click', () => setStockControls(stockToggle.getAttribute('aria-expanded') !== 'true'));

    // 綁定台股搜尋表單（支援股票代號、代號＋股名、直接輸入中文股名）
    const searchInput = document.getElementById('custom-stock-input');
    document.getElementById('stock-search-form')?.addEventListener?.('submit', (e) => {
      e.preventDefault();
      const resolved = stockInfo.resolveStockSearchInput(searchInput.value);
      if (!resolved) {
        searchInput.setCustomValidity('請輸入有效的台股代號或中文股名，例如 2454、0050 或 聯發科。');
        searchInput.reportValidity();
        return;
      }
      selectStock(resolved.code);
      searchInput.value = '';
      stockInfo.updateStockSuggestions('');
    });
    searchInput?.addEventListener?.('input', (event) => {
      event.target.setCustomValidity('');
      stockInfo.updateStockSuggestions(event.target.value);
    });
    searchInput?.addEventListener?.('focus', (event) => {
      stockInfo.updateStockSuggestions(event.target.value);
    });

    // 綁定手動校正基準價表單
    document.getElementById('manual-price-form')?.addEventListener?.('submit', (event) => {
      event.preventDefault();
      const input = document.getElementById('manual-price-input');
      const price = Number(Number(input.value).toFixed(2));
      if (!Number.isFinite(price) || price <= 0 || state.currentBarIndex === -1) return;

      state.manualPrices[state.chartMode][state.selectedStockCode] = price;
      input.value = '';
      state.hoveredIndex = null;
      interaction.setRuleStatus('');
      rebuildAndRenderAll();
      document.getElementById('manual-price-details').open = false;
      document.querySelector?.('#manual-price-details summary')?.focus?.();
      feedback.showToast(`基準價已校正為 ${stockInfo.displayLevel(price, true)}。`);
    });
  }

  return { selectStock, setChartMode, toggleFilter, bindControls };
}
