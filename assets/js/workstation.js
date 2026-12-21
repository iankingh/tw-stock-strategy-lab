import { bindTradingClock } from './services/trading-clock.js';
import * as calendar from '../../shared/trading-calendar.js';
import { DEFAULT_TRACKED_STOCKS } from '../../shared/tracked-stocks.js';
import { exportStrategyScreenshot } from '../../shared/screenshot-card.js';
import { enrichCandlesWithIndicatorsAndForecast } from './chart/dataset.js';
import { createState } from './core/state.js';
import { createStorage } from './core/storage.js';
import { createStockInfo } from './core/stocks.js';
import { createFeedback } from './ui/feedback.js';
import { createCandleInfo } from './chart/candles.js';
import { createDemo } from './chart/demo.js';
import { createButtons } from './ui/buttons.js';
import { createSummaryView } from './ui/summary.js';
import { createChartView } from './chart/svg.js';
import { createSidebar } from './ui/sidebar.js';
import { createScenarios } from './ui/scenarios.js';
import { createWatchlist } from './features/watchlist.js';
import { createDictionary } from './services/stock-dictionary.js';
import { createMarket } from './services/market.js';
import { createPremarket } from './services/premarket.js';
import { createSignals } from './services/external-signals.js';
import { createIncidents } from './features/incidents.js';
import { createDownloads } from './features/export.js';
import { createInteraction } from './chart/interaction.js';
import { createControls } from './ui/controls.js';
import { bindEvents } from './ui/events.js';

export function createWorkstation(window, {
  clockNow = calendar.taipeiClock,
  todayInTaipei = () => clockNow().date,
  initialStocks = DEFAULT_TRACKED_STOCKS,
  screenshot = exportStrategyScreenshot
} = {}) {
  const { document } = window;
  const state = createState(initialStocks, clockNow);
  const storage = createStorage({ state, window });
  storage.initPersistedState();

  const stockInfo = createStockInfo({ state, document });
  const feedback = createFeedback({ window, document });
  const candleInfo = createCandleInfo({ state, document, stockInfo });
  const demo = createDemo({ todayInTaipei, stockInfo, candleInfo });
  const buttons = createButtons({ state, document, stockInfo });
  const summaryView = createSummaryView({ state, document, clockNow, todayInTaipei, stockInfo, candleInfo });
  const chartView = createChartView({ state, window, document, stockInfo, candleInfo });
  const sidebar = createSidebar({ state, document, stockInfo, candleInfo });
  const scenarios = createScenarios({ state, document, stockInfo, candleInfo });

  const watchlist = createWatchlist({
    state, window, document, clockNow, todayInTaipei,
    storage, stockInfo, feedback, buttons, summaryView, chartView
  });
  const dictionary = createDictionary({
    state, window, clockNow, todayInTaipei, storage,
    onTrackingChanged: watchlist.refreshWatchlistUI,
    onNamesChanged() {
      stockInfo.invalidateSearch();
      buttons.renderPresetButtons();
      watchlist.renderWatchlistModal();
      summaryView.renderSummaryBanner();
      chartView.renderMainChartSVG();
      stockInfo.updateStockSuggestions(document.getElementById('custom-stock-input')?.value ?? '');
      watchlist.updateWatchlistCodePreview();
    },
    onSnapshot() {
      if (state.chartMode === 'FULL_CYCLE') rebuildAndRenderAll();
      else summaryView.renderSummaryBanner();
    }
  });
  const market = createMarket({ state, window, todayInTaipei, rebuildAndRenderAll, dictionary });
  const premarket = createPremarket({
    state, window, todayInTaipei, rebuildAndRenderAll, candleInfo,
    summaryView
  });
  const signals = createSignals({ state, window, document, todayInTaipei });
  const incidents = createIncidents({ state, window, document, todayInTaipei });
  const downloads = createDownloads({
    state, document, clockNow, todayInTaipei, exportStrategyScreenshot: screenshot,
    stockInfo, feedback, candleInfo, scenarios
  });

  const interaction = createInteraction({
    state, window, document, rebuildAndRenderAll, stockInfo,
    candleInfo, chartView, sidebar, scenarios
  });
  const controls = createControls({
    state, document, todayInTaipei, rebuildAndRenderAll, stockInfo,
    feedback, buttons, chartView, watchlist, market, premarket, interaction
  });

  function rebuildAndRenderAll() {
    const code = state.selectedStockCode;
    const history = state.liveCandlesMap[code];
    const index = stockInfo.isMarketIndex();
    const manualPrice = state.manualPrices[state.chartMode][code];
    if (state.chartMode === 'FULL_CYCLE') {
      state.chartData = demo.generateDemoDataset(code, state.maPeriod, state.bbStd, manualPrice);
    } else {
      state.chartData = history?.length
        ? enrichCandlesWithIndicatorsAndForecast(
          index ? history.slice(-200) : history,
          state.maPeriod, state.bbStd, manualPrice, index, todayInTaipei()
        )
        : [];
    }
    state.currentBarIndex = state.chartData.findIndex((bar) => bar.isCurrent);
    const hasData = state.currentBarIndex !== -1;
    document.getElementById('manual-price-details').hidden = !hasData;
    document.getElementById('mobile-market-home').hidden = index;
    for (const button of document.querySelectorAll('[data-download], [data-screenshot]')) {
      button.disabled = !hasData;
    }

    buttons.renderPresetButtons();
    buttons.renderModeButtons();
    buttons.renderRuleJumpButtons();
    summaryView.renderSummaryBanner();
    document.getElementById('intraday-quote-link').hidden = state.chartMode === 'FULL_CYCLE';
    summaryView.renderPremarketSummary();
    signals.renderExternalSignalsPanel();
    buttons.renderFilterButtons();
    candleInfo.renderChartDataSource();
    if (!state.chartData.some(bar => bar.date === state.selectedBarDate)) state.selectedBarDate = null;
    scenarios.renderScenarioCards();
    scenarios.renderBottomMatrix();
    interaction.renderChartSelection();
  }

  function start() {
    interaction.initChartExpansion();
    document.getElementById('external-signals-panel').open = window.matchMedia('(min-width: 768px)').matches;

    watchlist.bindWatchlist();
    bindEvents({
      window, document, stockInfo, feedback, watchlist,
      incidents, downloads, interaction, controls
    });
    interaction.bindChart();
    controls.bindControls();
    premarket.bindPremarketRefresh();
    bindTradingClock({ window, state, clockNow, dictionary, watchlist, premarket, market });

    stockInfo.updateStockSuggestions('');
    dictionary.loadTrackedStocksConfig();
    dictionary.loadStaticStockNames();
    dictionary.loadTwseOpenApiSnapshot();
    dictionary.loadFinMindStockDict();
    signals.loadExternalSignals();
    controls.selectStock(state.selectedStockCode);
  }

  return {
    start, state, rebuildAndRenderAll,
    stockInfo, dictionary, market, premarket, signals, buttons,
    watchlist, incidents, downloads, feedback,
    demo, candleInfo, chartView, sidebar, scenarios, summaryView, interaction, controls
  };
}

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => createWorkstation(window).start());
}
