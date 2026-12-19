import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import * as calendar from '../shared/trading-calendar.js';
import { forecastClosePath } from '../shared/forecast-model.js';
import {
  computeTechnicalIndicators,
  applyBaselineRule,
  computePriceDelta,
  formatPriceDelta,
  scoreGranvilleRule,
  summarizeGranvillePoints,
  GRANVILLE_RULE_ORDER
} from '../shared/indicators.js';
import { direction, isDirection } from '../shared/daily-model.js';
import { findPremarketRecord } from '../shared/premarket.js';
import { parseCSVToJSON } from '../shared/data-parser.js';
import {
  activeTrackedCodesForDate, resolveTrackingConfig,
  normalizeStockEntry,
  parseTrackedStocksText,
  escapeCSVCell,
  serializeStockList,
  serializeTrackedStocksJSON
} from '../shared/tracked-stocks.js';
import * as stockDict from '../shared/stock-dict.js';
import tracking from './fixtures/tracking.json' with { type: 'json' };
import { exportStrategyScreenshot } from '../shared/screenshot-card.js';
import {
  EXTERNAL_SIGNAL_LINKS,
  parseTrumpCodeReport,
  parseTxNightSummary
} from '../shared/external-signals.js';

const {
  BUILTIN_STOCK_NAMES,
  TWSE_OPENAPI_ENDPOINTS,
  parseFinMindStockInfo,
  parseTwseStockDayAll,
  parseStockNamesPayload,
  resolveStockMeta,
  searchStockSuggestions
} = stockDict;

const home = new URL('../index.html', import.meta.url);
const html = await readFile(home, 'utf8');
const entry = new URL('./assets/js/workstation.js', home);
const source = await readFile(entry, 'utf8');
const inline = source.replace(/^import .*?;$/gm, '');

test('首頁能載入工作站樣式、入口與共用模組', async t => {
  assert.match(html, /<link [^>]*href="\.\/assets\/css\/workstation\.css"/);
  assert.ok((await readFile(new URL('./assets/css/workstation.css', home))).length > 0);
  assert.match(html, /<script type="module" src="\.\/assets\/js\/workstation\.js"/);

  // 其餘測試用 VM 注入依賴。這裡實際解析整個模組，確認搬移後的相對路徑。
  const addEventListener = t.mock.fn();
  if (Object.getOwnPropertyDescriptor(globalThis, 'localStorage')?.get) {
    const storage = createMemoryStorage();
    t.mock.getter(globalThis, 'localStorage', () => storage);
  }
  globalThis.window = { addEventListener };
  t.after(() => { delete globalThis.window; });
  await import(entry.href);
  assert.ok(addEventListener.mock.calls.some(call => call.arguments[0] === 'DOMContentLoaded'));
});

function createMemoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    dump() { return Object.fromEntries(map); }
  };
}

function workstation(options = {}) {
  const elements = new Map();
  let download;
  let downloadFilename = '';
  const document = {
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, {
          id,
          style: {},
          dataset: {},
          classList: { add() {}, remove() {}, toggle() {} },
          prepend() {},
          replaceChildren() { this.innerHTML = ''; this.textContent = ''; },
          setAttribute(k, v) { this[k] = v; },
          getAttribute(k) { return this[k] ?? null; },
          querySelector() { return { textContent: '', disabled: false, focus() {} }; }
        });
      }
      return elements.get(id);
    },
    querySelector: () => ({ hidden: false, focus() {} }),
    querySelectorAll: () => [],
    createElement: () => ({
      click() {},
      set download(name) { downloadFilename = name; },
      get download() { return downloadFilename; }
    }),
    body: { appendChild() {}, removeChild() {} }
  };
  const baseGlobals = {
    window: { addEventListener() {} },
    calendar,
    forecastClosePath,
    computeTechnicalIndicators,
    applyBaselineRule,
    computePriceDelta,
    formatPriceDelta,
    scoreGranvilleRule,
    summarizeGranvillePoints,
    GRANVILLE_RULE_ORDER,
    direction, isDirection, findPremarketRecord,
    parseCSVToJSON,
    activeTrackedCodesForDate, resolveTrackingConfig, DEFAULT_TRACKED_STOCKS: tracking.stocks,
    normalizeStockEntry,
    parseTrackedStocksText,
    escapeCSVCell,
    serializeStockList,
    serializeTrackedStocksJSON,
    BUILTIN_STOCK_NAMES,
    TWSE_OPENAPI_ENDPOINTS,
    parseFinMindStockInfo,
    parseTwseStockDayAll,
    parseStockNamesPayload,
    resolveStockMeta,
    searchStockSuggestions,
    exportStrategyScreenshot: options.exportStrategyScreenshot ?? exportStrategyScreenshot,
    EXTERNAL_SIGNAL_LINKS,
    parseTrumpCodeReport,
    parseTxNightSummary,
    URLSearchParams,
    AbortSignal,
    document,
    Blob,
    setTimeout() {},
    URL: { createObjectURL(blob) { download = blob; return 'blob:mock'; }, revokeObjectURL() {} }
  };
  if (options.localStorage) baseGlobals.localStorage = options.localStorage;
  if (options.fetch) baseGlobals.fetch = options.fetch;

  const ctx = vm.createContext(baseGlobals);
  vm.runInContext(inline, ctx);
  vm.runInContext("todayInTaipei = () => '2026-11-17'", ctx);
  function chart(closes, period) {
    ctx.raw = closes.map((close, i) => ({
      open: close, close, high: close, low: close, volume: 1000, date: calendar.shiftDate('2026-03-01', i).replaceAll('-', '/')
    }));
    ctx.period = period;
    return vm.runInContext('enrichCandlesWithIndicatorsAndForecast(raw, period, 2)', ctx);
  }
  return {
    ctx,
    chart,
    document,
    exported: async () => JSON.parse(await download.text()),
    exportedText: async () => download.text(),
    lastDownloadName: () => downloadFilename
  };
}

test('歷史 B2 需要上揚、回落至均線、反彈；固定情境點仍有標記', () => {
  const { chart } = workstation();
  const run = tail => chart([...Array(20).fill(100), ...tail], 20);
  for (const tail of [[100, 100, 100], [99, 98, 99], [100, 100.5, 101], [108, 105, 106]]) {
    assert.notEqual(run(tail).find(b => b.isCurrent).rule, 'B2');
  }
  const bars = run([102, 101, 102, 103]);
  assert.equal(bars[22].rule, 'B2');
  assert.notEqual(bars[23].rule, 'B2');
  assert.equal(bars.filter(b => b.isForecast).length, 44);
  assert.equal(bars.filter(b => b.isForecast)[10].isPresetScenario, true);
  assert.equal(bars.filter(b => b.isForecast)[10].rule, 'B2');
});

test('MA10、20、60 的畫面摘要、下載內容、舊欄位一致', async () => {
  const app = workstation();
  vm.runInContext("state.selectedStockCode = '3481'", app.ctx);
  const closes = Array.from({ length: 75 }, (_, i) => 100 + i);
  for (const period of [10, 20, 60]) {
    app.ctx.bars = app.chart(closes, period);
    vm.runInContext('state.maPeriod = period; state.chartData = bars; state.currentBarIndex = bars.findIndex(b => b.isCurrent); renderSummaryBanner(); exportStrategyJSON()', app.ctx);
    const payload = await app.exported();
    const expected = closes.at(-1) - (period - 1) / 2;
    assert.equal(app.document.getElementById('stock-ma20-val').textContent, expected.toFixed(2));
    assert.match(app.document.getElementById('ma20-label-title').textContent, new RegExp('MA' + period + '$'));
    assert.equal(payload.parameters.maPeriod, period);
    assert.equal(payload.stock.selectedMACurrent, expected);
    assert.equal(payload.stock.ma20Current, expected);
    for (const bar of payload.chartData) {
      assert.equal(bar.ma20, bar.selectedMA);
      assert.equal(bar.bias20, bar.selectedBiasPct);
    }
    const base = payload.chartData.find(bar => bar.isCurrent);
    assert.equal(base.selectedBiasPct, +((174 / expected - 1) * 100).toFixed(2));
  }
  assert.equal(app.chart([100], 20)[0].selectedMA, null);
});

test('盤前顯示只使用當日同一檔股票的有效紀錄，也可讀取舊欄位', () => {
  const { ctx } = workstation();
  ctx.csv = [
    '\uFEFF交易日,股票代號,預測收盤價,預測時間,實際收盤價,收盤價取得時間,策略版本,昨收,預測方向',
    '2026-11-16,3481,31,2026-11-16 07:15:00,,,,30,漲',
    '2026-11-17,3481,35.3,2026-11-17 07:05:00,,,,35.3,跌',
    '2026-11-17,2330,2200,2026-11-17 11:15:00,,,,2200,平'
  ].join('\r\n');
  const read = (date, code) => JSON.parse(vm.runInContext(`JSON.stringify(findPremarketRecord(parseCSVToJSON(csv), '${date}', '${code}'))`, ctx));
  assert.deepEqual(read('2026-11-17', '3481'), { price: 35.3, time: '07:05:00', direction: '跌' });
  assert.equal(read('2026-11-17', '2330'), null);
  assert.equal(read('2026-11-18', '3481'), null);
  ctx.csv = 'trade_date,stock_id,forecast_close,forecast_at\n2026-11-17,3481,35.3,2026-11-17T07:05:00+08:00';
  assert.deepEqual(read('2026-11-17', '3481'), { price: 35.3, time: '07:05:00', direction: '—' });
});

test('最新收盤採指定股票最新實際價格，與盤前預估及手動校正分開', () => {
  const { ctx, document } = workstation();
  vm.runInContext(String.raw`
    state.selectedStockCode = '3481';
    state.liveCandlesMap['3481'] = [
      { date: '2026/11/13', close: 39.95 },
      { date: '2026/11/16', close: 36.3 }
    ];
    state.chartData = [{ date: '2026/11/16', close: 100, changePct: 10, source: 'manual' }];
    state.currentBarIndex = 0;
    const rows = parseCSVToJSON([
      '交易日,股票代號,預測收盤價,預測時間,實際收盤價,昨收',
      '2026-11-17,3481,39.1,2026-11-17 07:00:00,35.3,36.3',
      '2026-11-17,2330,2230,2026-11-17 07:00:00,2235,2215',
      '2026-11-18,3481,,,36.55,35.3'
    ].join('\n'));
    state.premarket = { code: '3481', close: findRecordedClose(rows, '2026-11-17', '3481') };
    renderSummaryBanner();
  `, ctx);
  assert.equal(document.getElementById('stock-current-price').textContent, '$35.30');
  assert.equal(document.getElementById('stock-price-change').textContent, '-1.00 (-2.75%)');
  assert.equal(document.getElementById('today-price-label').textContent, '最新收盤（2026-11-17）');
  assert.equal(document.getElementById('stock-close-source').textContent, '每日收盤紀錄');
  vm.runInContext("state.premarket.code = '2330'; renderSummaryBanner()", ctx);
  assert.equal(document.getElementById('stock-current-price').textContent, '$36.30');
  assert.equal(document.getElementById('stock-price-change').textContent, '-3.65 (-9.14%)');
  assert.equal(document.getElementById('stock-close-source').textContent, 'FinMind 日 K');
});

test('首頁預設大盤歷史日 K，前次個股查詢晚回來仍顯示指數點位', async () => {
  const { ctx, document } = workstation();
  const evaluate = code => vm.runInContext(code, ctx);
  assert.equal(evaluate('state.selectedStockCode'), 'TAIEX');
  assert.equal((html.match(/>台灣加權指數（TAIEX）<\/h/g) || []).length, 2);
  ctx.URLSearchParams = URLSearchParams;
  ctx.settleStock = null;
  ctx.fakeStock = new Promise(r => { ctx.settleStock = r; });
  ctx.indexBars = [
    { date: '2026-11-16', open: 42130.33, high: 43512.42, low: 41040.08, close: 41040.08 },
    { date: '2026-11-17', open: 40546.64, high: 41533.84, low: 39786.45, close: 40092.11 }
  ];
  evaluate(`
    loadStockBars = () => fakeStock;
    loadIndexBars = async () => indexBars;
    rebuildAndRenderAll = () => {
      const bars = state.liveCandlesMap[state.selectedStockCode];
      state.chartData = bars?.length ? enrichCandlesWithIndicatorsAndForecast(bars, 20, 2, undefined, isMarketIndex()) : [];
      state.currentBarIndex = state.chartData.findIndex(b => b.isCurrent);
      renderSummaryBanner();
    };
    state.selectedStockCode = '2330';
  `);
  const pending = evaluate("fetchRealTaiwanStockData('2330')");
  await evaluate("state.selectedStockCode = 'TAIEX'; fetchRealTaiwanStockData('TAIEX')");
  ctx.settleStock([{ date: '2026-11-17', stock_id: '2330', open: 2100, close: 2200, max: 2300, min: 2000 }]);
  await pending;
  assert.equal(document.getElementById('stock-current-price').textContent, '40,092.11 點');
  assert.equal(document.getElementById('stock-price-change').textContent, '-947.97 點 (-2.31%)');
  assert.equal(document.getElementById('stock-close-source').textContent, '證交所日 K');
  assert.equal(evaluate("state.chartData.every(b => b.source === 'twse' && !b.isForecast)"), true);
});

test('台灣跨月午夜的交易日、星期及 JSON 時間一致', async () => {
  const instant = new Date('2026-11-30T16:00:00.123Z');
  const clock = calendar.taipeiClock(instant);
  assert.equal(clock.timestamp, '2026-12-01 00:00:00');
  assert.equal(clock.hour, 0);
  assert.equal(new Date(clock.iso).getTime(), instant.getTime());
  const app = workstation();
  app.ctx.calendar = { ...calendar, taipeiClock: (time = instant) => calendar.taipeiClock(time) };
  for (const input of ['2026-11-30T16:00:00.123Z', '2026-11-30T08:00:00-08:00', '2026-12-01 00:00:00', '2026/12/1']) {
    app.ctx.input = input;
    assert.equal(vm.runInContext('calendar.getDateWithWeekday(input)', app.ctx), '2026/12/01 (週二)');
  }
  app.ctx.bars = app.chart([100], 20);
  vm.runInContext('state.chartData = bars; state.currentBarIndex = 0; exportStrategyJSON()', app.ctx);
  assert.equal((await app.exported()).exportedAt, '2026-12-01T00:00:00.123+08:00');
});

test('大盤具備足夠歷史日 K 時套用共用 44 日預測模型、點位卡片與全週期示範', async () => {
  const app = workstation();
  const closes = Array.from({ length: 25 }, (_, i) => 38000 + i * 80);
  app.ctx.raw = closes.map((close, i) => ({
    open: close, close, high: close, low: close, volume: 1000,
    date: calendar.shiftDate('2026-10-01', i).replaceAll('-', '/')
  }));
  vm.runInContext(`
    state.selectedStockCode = 'TAIEX';
    state.liveCandlesMap.TAIEX = raw;
    state.chartData = enrichCandlesWithIndicatorsAndForecast(raw, 20, 2, undefined, true);
    state.currentBarIndex = state.chartData.findIndex(b => b.isCurrent);
    renderScenarioCards();
    exportStrategyJSON();
  `, app.ctx);
  const forecast = vm.runInContext('state.chartData.filter(b => b.isForecast)', app.ctx);
  const history = vm.runInContext('state.chartData.filter(b => !b.isForecast)', app.ctx);
  assert.equal(forecast.length, 44);
  assert.ok(history.every(b => b.source === 'twse'));
  assert.ok(forecast.every(b => b.source === 'forecast'));
  assert.deepEqual(Array.from(forecast, b => b.close), forecastClosePath(closes, 44, 20));
  assert.deepEqual(Array.from(forecast.filter(b => b.isPresetScenario), b => b.rule), ['B2', 'B3', 'S4']);
  const cardsHtml = app.document.getElementById('scenario-cards-container').innerHTML;
  assert.match(cardsHtml, /點/);
  assert.match(cardsHtml, /%/);
  assert.doesNotMatch(cardsHtml, /\$/);
  const payload = await app.exported();
  assert.equal(payload.stock.unit, '點');
  assert.equal(payload.twoMonthForecastEnd, forecast.at(-1).date);
  const demo = vm.runInContext("generateDemoDataset('TAIEX', 20, 2)", app.ctx);
  assert.ok(demo.every(b => b.close > 20000));
});

test('workstation-ma20-v2 依乖離率與均線斜率區分漲跌，且只依賴最近 MA 視窗', () => {
  const overheated = [...Array(19).fill(100), 110];
  assert.ok(forecastClosePath(overheated, 1, 20)[0] < 110);
  const oversold = [...Array(19).fill(100), 90];
  assert.ok(forecastClosePath(oversold, 1, 20)[0] > 90);
  const risingNearMA = [...Array(10).fill(99), ...Array(10).fill(101)];
  assert.ok(forecastClosePath(risingNearMA, 1, 20)[0] > 101);
  const fallingNearMA = [...Array(10).fill(101), ...Array(10).fill(99)];
  assert.ok(forecastClosePath(fallingNearMA, 1, 20)[0] < 99);
  assert.deepEqual(
    forecastClosePath([...Array(50).fill(50), ...oversold], 5, 20),
    forecastClosePath(oversold, 5, 20)
  );
});

test('大盤歷史日 K（source: twse）可正常偵測實際 B2 買點', () => {
  const { ctx } = workstation();
  const closes = [...Array(20).fill(38000), 38760, 38380, 38760, 39140];
  ctx.raw = closes.map((close, i) => ({
    open: close, close, high: close, low: close, volume: null,
    date: calendar.shiftDate('2026-10-01', i).replaceAll('-', '/')
  }));
  const bars = vm.runInContext('enrichCandlesWithIndicatorsAndForecast(raw, 20, 2, undefined, true)', ctx);
  assert.equal(bars[22].source, 'twse');
  assert.equal(bars[22].rule, 'B2');
  assert.notEqual(bars[23].rule, 'B2');
});

test('futureTradingDates 依盤前、盤後、休市日與全週期示範對齊第 1 根預測日', () => {
  const { ctx } = workstation();
  const evalDates = (today, latestExpr) => {
    vm.runInContext(`todayInTaipei = () => '${today}'`, ctx);
    return JSON.parse(vm.runInContext(`JSON.stringify(futureTradingDates(${latestExpr}))`, ctx));
  };

  // 交易日盤前／盤中（latest < today）：當天即為第 1 根預測日
  const premarket = evalDates('2026-11-17', "'2026/11/16'");
  assert.equal(premarket.length, 44);
  assert.equal(premarket[0], '2026/11/17');

  // 交易日盤後（latest === today）：從下一交易日起算
  const afterClose = evalDates('2026-11-17', "'2026/11/17'");
  assert.equal(afterClose.length, 44);
  assert.equal(afterClose[0], '2026/11/18');

  // 休市日（週末與國定假日，latest < today）：自動順延至下一交易日
  const weekend = evalDates('2026-11-21', "'2026/11/20'");
  assert.equal(weekend.length, 44);
  assert.equal(weekend[0], '2026/11/23');
  const holiday = evalDates('2026-12-25', "'2026/12/24'");
  assert.equal(holiday.length, 44);
  assert.equal(holiday[0], '2026/12/28');

  // 全週期示範（未帶 latestDate）：維持從 today 隔日起算，不與基準日重疊
  const demoDates = evalDates('2026-11-17', '');
  assert.equal(demoDates.length, 44);
  assert.equal(demoDates[0], '2026/11/18');
  const demoBars = vm.runInContext("generateDemoDataset('TAIEX', 20, 2)", ctx);
  const currentBar = demoBars.find(b => b.isCurrent);
  const firstForecastBar = demoBars.find(b => b.isForecast);
  assert.equal(currentBar.date, '2026/11/17');
  assert.equal(firstForecastBar.date, '2026/11/18');
});

test('觀察清單支援讀取設定檔、新增改名排序刪除、CSV/JSON 匯入匯出與重設預設', async () => {
  const storage = createMemoryStorage();
  const trackedConfig = JSON.stringify({
    stocks: tracking.stocks
  });
  const app = workstation({
    localStorage: storage,
    fetch: async (url) => ({
      ok: String(url).includes('tracked-stocks.json'),
      status: String(url).endsWith('.json') ? 200 : 404,
      text: async () => trackedConfig
    })
  });

  vm.runInContext("trackingDateForWatchlist = () => '2026-12-03'", app.ctx);
  await vm.runInContext('loadTrackedStocksConfig()', app.ctx);
  assert.equal(vm.runInContext('state.watchlist.length', app.ctx), 3);

  assert.deepEqual(Array.from(vm.runInContext('state.watchlist.map(s => s.code)', app.ctx)), ['2330', '3231', '3481']);
  assert.equal(vm.runInContext("state.officialCodeSet.has('2312')", app.ctx), false);

  // 直接以中文股名新增自選股
  const added = JSON.parse(vm.runInContext("JSON.stringify(addWatchlistStock('聯發科'))", app.ctx));
  assert.equal(added.ok, true);
  assert.equal(added.code, '2454');
  assert.equal(added.name, '聯發科');
  assert.equal(vm.runInContext('state.watchlist.length', app.ctx), 4);

  // 自訂名稱、排序上移、刪除
  vm.runInContext("updateWatchlistStockName('2454', '聯發科IC龍頭')", app.ctx);
  assert.equal(vm.runInContext("state.watchlist.find(s => s.code === '2454').name", app.ctx), '聯發科IC龍頭');
  vm.runInContext("moveWatchlistStock('2454', -1)", app.ctx);
  assert.equal(vm.runInContext('state.watchlist[2].code', app.ctx), '2454');
  vm.runInContext("removeWatchlistStock('2330')", app.ctx);
  assert.equal(vm.runInContext("state.watchlist.some(s => s.code === '2330')", app.ctx), false);

  // 匯出 CSV 與匯入 CSV 文字
  vm.runInContext("exportWatchlistFile('csv')", app.ctx);
  assert.equal(app.lastDownloadName(), 'tracked-stocks.csv');
  const csvOut = await app.exportedText();
  assert.equal(csvOut.trimStart().split('\n')[0], 'code,name');
  assert.match(csvOut, /2454,聯發科IC龍頭/);
  vm.runInContext("exportWatchlistFile('json')", app.ctx);
  const exportedList = JSON.parse(await app.exportedText());
  assert.ok(exportedList.every(item => Object.keys(item).join(',') === 'code,name'));
  assert.deepEqual(exportedList.find(item => item.code === '2454'), { code: '2454', name: '聯發科IC龍頭' });

  const imported = JSON.parse(vm.runInContext("JSON.stringify(parseWatchlistImport('股票代號,中文名稱\\n0050,元大台灣50\\n2308,台達電'))", app.ctx));
  assert.equal(imported.ok, true);
  assert.equal(imported.entries.length, 2);
  app.ctx.entries = imported.entries;
  assert.equal(vm.runInContext("applyWatchlistImport(entries, 'replace')", app.ctx), 2);
  assert.deepEqual(Array.from(vm.runInContext('state.watchlist.map(s => s.code)', app.ctx)), ['0050', '2308']);

  // 大盤仍永遠位於導覽列首顆按鈕
  vm.runInContext('renderPresetButtons()', app.ctx);
  assert.match(app.document.getElementById('preset-buttons-container').innerHTML, /data-stock="TAIEX"[^>]*>大盤<\/button>/);

  // 重設回測試清單的三檔個股
  vm.runInContext('resetWatchlistToDefault()', app.ctx);
  assert.equal(vm.runInContext('state.watchlist.length', app.ctx), 3);
  assert.equal(storage.getItem('tw_strategy_watchlist_v1'), null);
});

test('自選非排程標的於無 CSV 紀錄時顯示自選說明，且全週期示範優先採用即時收盤價', () => {
  const { ctx, document } = workstation();
  vm.runInContext(`
    state.selectedStockCode = '2454';
    state.premarket = { code: '2454', date: '2026-11-17', status: 'ready', record: null };
    renderPremarketSummary();
  `, ctx);
  assert.equal(
    document.getElementById('premarket-status').textContent,
    '自選觀測標的（非固定排程發布 CSV；右側預測區顯示即時模型推算）'
  );

  // 自選股若有已載入日 K 收盤價，generateDemoDataset 以該收盤價作為基準日收盤
  vm.runInContext("state.liveCandlesMap['2454'] = [{ date: '2026/11/16', close: 1285 }]", ctx);
  const demoBars = vm.runInContext("generateDemoDataset('2454', 20, 2)", ctx);
  assert.equal(demoBars.find(b => b.isCurrent).close, 1285);
});

test('股票搜尋支援代號、代號＋股名與純中文股名反查，且 FinMind 字典具 7 天快取與檔名過濾', async () => {
  let fetchCalls = 0;
  const storage = createMemoryStorage();
  const app = workstation({
    localStorage: storage,
    fetch: async () => {
      fetchCalls++;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          msg: 'success',
          data: [
            { stock_id: '6669', stock_name: '緯穎', industry_category: '電腦及週邊設備業', type: 'twse', date: '2026-11-01' }
          ]
        })
      };
    }
  });

  await vm.runInContext('loadFinMindStockDict()', app.ctx);
  await vm.runInContext('loadFinMindStockDict()', app.ctx);
  assert.equal(fetchCalls, 1);

  const byCode = JSON.parse(vm.runInContext("JSON.stringify(resolveStockSearchInput('00679B'))", app.ctx));
  assert.equal(byCode.code, '00679B');
  assert.ok(!byCode.name.startsWith('台股 '));

  const byPair = JSON.parse(vm.runInContext("JSON.stringify(resolveStockSearchInput('2409 友達'))", app.ctx));
  assert.equal(byPair.code, '2409');
  assert.equal(byPair.name, '友達');

  const byChinese = JSON.parse(vm.runInContext("JSON.stringify(resolveStockSearchInput('緯穎'))", app.ctx));
  assert.equal(byChinese.code, '6669');
  assert.equal(byChinese.name, '緯穎');

  // 匯出檔名過濾 / 與 \ 等特殊字元
  app.ctx.bars = app.chart(Array.from({ length: 25 }, (_, i) => 100 + i), 20);
  vm.runInContext(`
    state.selectedStockCode = '2409';
    state.stockNames['2409'] = '友達,面板/顯示\\\\測試';
    state.chartData = bars;
    state.currentBarIndex = bars.findIndex(b => b.isCurrent);
    exportChartDataCSV();
  `, app.ctx);
  assert.doesNotMatch(app.lastDownloadName(), /[\\/]/);
  const csvText = await app.exportedText();
  assert.match(csvText, /股票代號,股票名稱/);
  assert.ok(csvText.includes('2409,"友達,面板/顯示'));
  assert.match(csvText, /漲跌價差,漲跌幅\(%\)/);

  // 未知四碼（如 9999）匯出檔名與 Toast 不可重複拼接成 9999_9999 或 9999 9999
  vm.runInContext(`
    state.selectedStockCode = '9999';
    delete state.stockNames['9999'];
    exportChartDataCSV();
  `, app.ctx);
  assert.equal(app.lastDownloadName(), '9999_葛蘭碧2個月預測報表.csv');
  assert.doesNotMatch(app.document.getElementById('toast-text').textContent, /9999\s+9999/);

  const shotPayload = JSON.parse(vm.runInContext("JSON.stringify({ filename: buildScreenshotPayload().filename })", app.ctx));
  assert.doesNotMatch(shotPayload.filename, /9999_9999/);
  assert.match(shotPayload.filename, /^9999_葛蘭碧策略圖卡_/);
});

test('盤前預估卡、圖表 HUD、四維度副標皆同步顯示漲跌差額與百分比', async () => {
  const csv = [
    '交易日,股票代號,預測收盤價,預測時間,實際收盤價,收盤價取得時間,策略版本,昨收,預測方向',
    '2026-11-17,3481,38.10,2026-11-17 07:05:00,,,workstation-ma20-v2,36.30,漲'
  ].join('\n');
  const app = workstation({
    fetch: async () => ({
      ok: true,
      status: 200,
      text: async () => csv
    })
  });
  app.ctx.bars = app.chart(Array.from({ length: 25 }, (_, i) => 30 + i * 0.5), 20);
  await vm.runInContext(`
    state.selectedStockCode = '3481';
    state.chartData = bars;
    state.currentBarIndex = bars.findIndex(b => b.isCurrent);
    loadPremarket('3481')
  `, app.ctx);
  assert.equal(app.document.getElementById('premarket-price').textContent, '$38.10');
  assert.equal(app.document.getElementById('premarket-delta').textContent, '+1.80 (+4.96%)');

  vm.runInContext('renderMainChartSVG(); renderRightSidebar();', app.ctx);
  assert.match(app.document.getElementById('chart-top-hud').innerHTML, /\+0\.50 \(\+\d+\.\d+%\)/);
  assert.match(app.document.getElementById('checklist-date-subtitle').textContent, /\+0\.50 \(\+\d+\.\d+%\)/);
});

test('群創買賣點價格在桌面及手機沿收盤刻度排序', () => {
  const app = workstation();
  const svg = app.document.getElementById('main-strategy-svg');
  vm.runInContext(`
    state.selectedStockCode = '3481';
    state.chartData = enrichCandlesWithIndicatorsAndForecast([
      { date: '2026/12/07', open: 34.90, high: 34.95, low: 32.40, close: 32.90 },
      { date: '2026/12/08', open: 33.00, high: 34.70, low: 32.50, close: 34.05 }
    ], 20, 2);
    state.chartData[0].rule = 'S3';
    state.chartData[1].rule = 'B4';
    state.currentBarIndex = 1;
  `, app.ctx);

  for (const width of [334, 889]) {
    svg.clientWidth = width;
    const readMarkers = () => [...svg.innerHTML.matchAll(
      /<g data-bar-index="([01])"[^>]*>\s*<circle cx="[^"]+" cy="([^"]+)"[^>]*>[\s\S]*?<text x="([^"]+)" y="([^"]+)"[^>]*>([^<]+)<\/text>/g
    )].toSorted((a, b) => Number(a[1]) - Number(b[1])).map(([, , closeY, labelX, labelY, text]) => ({
      closeY: Number(closeY), labelX: Number(labelX), labelY: Number(labelY), text
    }));
    vm.runInContext('resetChartSelection()', app.ctx);
    const markers = readMarkers();
    assert.deepEqual(markers.map(marker => marker.text), ['S3 32.90', 'B4 34.05']);
    assert.ok(markers[0].labelY > markers[1].labelY, '32.90 元的標籤應顯示在 34.05 元下方');
    for (const [index, marker] of markers.entries()) {
      vm.runInContext(`focusBarIndex(${index})`, app.ctx);
      const crosshair = svg.innerHTML.match(/<line [^>]*y1="([^"]+)"[^>]*stroke-dasharray="3,3"/g).at(-1);
      assert.equal(marker.closeY, Number(crosshair.match(/y1="([^"]+)"/)[1]));
      const ticks = [...svg.innerHTML.matchAll(/<text x="([^"]+)" y="([^"]+)" fill="#94a3b8"[^>]*>\d+\.\d+<\/text>/g)]
        .filter(([, x]) => Number(x) === width - 60);
      assert.ok(ticks.length > 0);
      assert.ok(ticks.every(([, , y]) => Math.abs(Number(y) - 4 - marker.closeY) >= 18));
      assert.equal(marker.labelY, marker.closeY + 4);
      assert.deepEqual(readMarkers(), markers);
    }
  }
});

test('底部八大買賣點矩陣全列價格與時間、規則定位優先最近歷史點、截圖承載完整八點與台北時間', async () => {
  let capturedShot = null;
  const app = workstation({
    exportStrategyScreenshot: async (payload, options) => {
      capturedShot = { payload, options };
      return { ok: true, copied: options.copy };
    }
  });

  // 建立有兩次歷史 B2（index 22 與 index 26）及未來情境 B2 的序列
  const closes = [...Array(20).fill(100), 102, 101, 102, 103, 104, 102.5, 104, 105];
  app.ctx.bars = app.chart(closes, 20);
  vm.runInContext(`
    state.selectedStockCode = '2330';
    state.chartData = bars;
    state.currentBarIndex = bars.findIndex(b => b.isCurrent);
    renderBottomMatrix();
  `, app.ctx);

  const matrixHtml = app.document.getElementById('granville-matrix-grid').innerHTML;
  for (const ruleId of ['B1', 'B2', 'B3', 'B4', 'S1', 'S2', 'S3', 'S4']) {
    assert.match(matrixHtml, new RegExp(`data-rule-jump="${ruleId}"`));
  }
  assert.match(matrixHtml, /歷史觸發/);
  assert.match(matrixHtml, /情境推算/);
  assert.match(matrixHtml, /基準參考價/);

  // selectRule('B2') 應定位離基準日最近一次歷史觸發點（而非最早歷史點或預測點）
  const lastHistB2 = vm.runInContext("state.chartData.findLast(b => !b.isForecast && b.rule === 'B2')", app.ctx);
  vm.runInContext("selectRule('B2')", app.ctx);
  assert.equal(vm.runInContext('state.selectedBarDate', app.ctx), lastHistB2.date);

  // 無歷史 B3 時，selectRule('B3') 應跳往未來情境 B3
  vm.runInContext("selectRule('B3')", app.ctx);
  const selectedAfterB3 = vm.runInContext('getActiveCandle()', app.ctx);
  assert.equal(selectedAfterB3.isForecast, true);
  assert.equal(selectedAfterB3.rule, 'B3');

  // 觸發截圖，驗證 payload 含完整 8 點與台北時間且不含已移除欄位
  await vm.runInContext("triggerStrategyScreenshot('download')", app.ctx);
  assert.ok(capturedShot);
  assert.equal(capturedShot.payload.code, '2330');
  assert.equal(capturedShot.payload.name, '台積電');
  assert.equal(capturedShot.payload.granvillePoints.length, 8);
  assert.match(capturedShot.payload.capturedAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal('contrarianNote' in capturedShot.payload, false);
});

test('盤前與外部多空風向面板維持純淨雙欄、零社群反指標殘留，且與正式模型完全隔離', async () => {
  assert.doesNotMatch(html, /disq\.us/i);
  assert.doesNotMatch(source, /disq\.us/i);
  assert.doesNotMatch(html, /8zz|banini|contrarian/i);
  assert.doesNotMatch(source, /8zz|banini|contrarian/i);
  assert.match(html, /https:\/\/trumpcode\.washinmura\.jp\//);
  assert.match(html, /md:grid-cols-2/);

  const app = workstation({
    fetch: async (url) => {
      const target = String(url);
      if (target.includes('daily_report.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ date: '2026-11-17', signal: 'BULLISH', summary: '關稅緩和訊號偏多', confidence: '78%' })
        };
      }
      if (target.includes('DailyMarketReportFut')) {
        return {
          ok: true,
          status: 200,
          json: async () => ([
            { Date: '2026/11/16', Contract: 'TX', TradingSession: '盤後交易時段', Last: '40250', Change: '+158', ChangePercent: '+0.39%' }
          ])
        };
      }
      return { ok: false, status: 503 };
    }
  });

  const baselinePath = forecastClosePath(Array.from({ length: 20 }, (_, i) => 100 + i), 5, 20);
  await vm.runInContext('loadExternalSignals()', app.ctx);

  assert.match(app.document.getElementById('trump-code-summary').textContent, /偏多|BULLISH/);
  assert.match(app.document.getElementById('tx-night-summary').textContent, /40,250/);
  assert.match(app.document.getElementById('tx-night-meta').textContent, /2026[-/]11[-/]16/);

  const afterPath = vm.runInContext('forecastClosePath(Array.from({ length: 20 }, (_, i) => 100 + i), 5, 20)', app.ctx);
  assert.deepEqual(Array.from(afterPath), baselinePath);
});

test('站內排程異常紀錄對話框可解析 Markdown 月報與最近稽核日，並支援無紀錄月份顯示', async () => {
  const sampleMd = [
    '# 2026-11 行情異常紀錄',
    '',
    '時間均為台灣時間。',
    '',
    '| 交易日或執行日 | 工作 | 狀態 | 證據時間 | 詳情 |',
    '| --- | --- | --- | --- | --- |',
    '| 2026-11-26 | 收盤資料 | 同日較晚 | 2026-11-26 18:00:00 | 稽核 |',
    '| 2026-11-26 | 備援 | 待命取消 | 2026-11-26 15:23:00 | standby [第 1 次執行](https://github.com/iankingh/tw-stock-strategy-lab/actions/runs/456/attempts/1) |',
    '| 2026-11-26 | 盤前預測 | 期限內缺資料 | 2026-11-26 09:01:00 | 缺單日預測 |',
    '| 2026-11-26 | 備援 | failure | 2026-11-26 08:41:00 | 取得價格失敗 |',
    '| 2026-11-26 | 07:00 盤前預測 | 延遲建立 | 2026-11-26 12:38:08 | [查看工作](https://github.com/iankingh/tw-stock-strategy-lab/actions/runs/123) | <!-- 2026-11-26/slot-07:00-late -->',
    '| 2026-11-26 | 盤前預測 | 資料已齊 | 2026-11-26 07:19:25 | 依每月 CSV 的實際取得時間核對。 | <!-- 2026-11-26/forecast-complete -->',
    '| 2026-11-27 | 收盤資料 | 最新交易日 | 2026-11-27 18:00:00 | 稽核 |'
  ].join('\n');

  const app = workstation({
    fetch: async (url) => {
      const u = String(url);
      if (u.endsWith('last-check.json')) return { ok: true, status: 200, json: async () => ({ lastCheck: '2026-12-01' }) };
      if (u.endsWith('2026-11.md')) return { ok: true, status: 200, text: async () => sampleMd };
      return { ok: false, status: 404, text: async () => '' };
    }
  });

  await vm.runInContext("openIncidentsModal('2026-11')", app.ctx);
  assert.equal(app.document.getElementById('incidents-modal').hidden, false);
  assert.match(app.document.getElementById('incidents-last-check').textContent, /2026-12-01/);
  const tableHtml = app.document.getElementById('incidents-table-container').innerHTML;
  assert.deepEqual(Array.from(vm.runInContext('state.incidents.rows.map(row => row[2])', app.ctx)),
    ['最新交易日', '同日較晚', '待命取消', '延遲建立', '期限內缺資料', 'failure', '資料已齊']);
  assert.match(tableHtml, /text-amber-300[^>]*>待命取消<\/span>/);
  assert.match(tableHtml, /text-rose-300[^>]*>期限內缺資料<\/span>/);
  assert.match(tableHtml, /text-rose-300[^>]*>failure<\/span>/);
  assert.ok(tableHtml.includes('href="https://github.com/iankingh/tw-stock-strategy-lab/actions/runs/456/attempts/1"'));
  assert.match(tableHtml, /07:00 盤前預測/);
  assert.match(tableHtml, /延遲建立/);
  assert.doesNotMatch(tableHtml, /slot-07:00-late/);
  assert.match(tableHtml, /href="https:\/\/github\.com\/iankingh\/tw-stock-strategy-lab\/actions\/runs\/123"/);

  // 切換至尚無檔案的月份時優雅提示
  await vm.runInContext("loadIncidentsReport('2026-10')", app.ctx);
  assert.match(app.document.getElementById('incidents-table-container').innerHTML, /2026-10 目前尚無排程異常紀錄/);
});

test('盤中行情連結隨大盤與個股動態切換至證交所 MIS 對應頁，且編輯清單即時預覽中文股名', () => {
  const app = workstation();
  vm.runInContext('renderSummaryBanner()', app.ctx);
  assert.equal(app.document.getElementById('intraday-quote-link').href, 'https://mis.twse.com.tw/stock/index.jsp');
  assert.match(app.document.getElementById('intraday-quote-link').textContent, /大盤盤中行情/);

  vm.runInContext("state.selectedStockCode = '2330'; renderSummaryBanner()", app.ctx);
  assert.equal(app.document.getElementById('intraday-quote-link').href, 'https://mis.twse.com.tw/stock/fibest.jsp?stock=2330');
  assert.match(app.document.getElementById('intraday-quote-link').textContent, /盤中行情（2330 台積電）/);

  vm.runInContext("updateWatchlistCodePreview('2330')", app.ctx);
  assert.equal(app.document.getElementById('watchlist-code-preview').hidden, false);
  assert.match(app.document.getElementById('watchlist-code-preview').textContent, /2330 台積電/);
  assert.equal(app.document.getElementById('watchlist-add-name').placeholder, '自動帶入：台積電');
});

test('全市場股名靜態檔與證交所 OpenAPI STOCK_DAY_ALL 可補齊中文股名，並於 FinMind 失敗時作為官方收盤備援', async () => {
  const storage = createMemoryStorage();
  const app = workstation({
    localStorage: storage,
    fetch: async (url) => {
      const target = String(url);
      if (target.includes('tw-stock-names.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            updatedAt: '2026-12-01',
            source: 'twse-openapi',
            stocks: {
              '6510': { name: '精測', sector: '半導體業', market: 'tpex' }
            }
          })
        };
      }
      if (target.includes('STOCK_DAY_ALL')) {
        return {
          ok: true,
          status: 200,
          json: async () => ([
            {
              Date: '1151117',
              Code: '2399',
              Name: '映泰',
              TradeVolume: '12,345,000',
              OpeningPrice: '28.50',
              HighestPrice: '29.80',
              LowestPrice: '28.10',
              ClosingPrice: '29.40',
              Change: '+1.2000'
            }
          ])
        };
      }
      // 模擬 FinMind 行情端點失敗
      return { ok: false, status: 503 };
    }
  });

  vm.runInContext("state.watchlist = [{ code: '6510', name: '6510' }]", app.ctx);
  await vm.runInContext('loadStaticStockNames()', app.ctx);
  assert.match(app.document.getElementById('preset-buttons-container').innerHTML, /6510 精測/);
  assert.match(app.document.getElementById('watchlist-items-list').innerHTML, /value="精測"/);
  const tpexMeta = JSON.parse(vm.runInContext("JSON.stringify(resolveStockSearchInput('6510'))", app.ctx));
  assert.equal(tpexMeta.name, '精測');

  // FinMind 失敗時自動由證交所 STOCK_DAY_ALL 補齊中文名稱與最新收盤行情
  await vm.runInContext("state.selectedStockCode = '2399'; fetchRealTaiwanStockData('2399')", app.ctx);
  assert.equal(vm.runInContext('state.quoteStatus', app.ctx), 'ready');
  assert.equal(app.document.getElementById('stock-title').textContent, '2399 映泰');
  assert.equal(app.document.getElementById('stock-current-price').textContent, '$29.40');
  assert.equal(app.document.getElementById('stock-price-change').textContent, '+1.20 (+4.26%)');
  assert.equal(app.document.getElementById('stock-close-source').textContent, '證交所 OpenAPI');
});

test('個人自選與 CSV 正式清單可並列，空白 CSV 回到 JSON', async () => {
  let csv = 'code,name,startDate,endDate\n0050,元大台灣50,,\n2330,台積電,,2026-12-02';
  const app = workstation({ fetch: async url => ({
    ok: true, status: 200,
    text: async () => String(url).endsWith('.csv') ? csv : '{"stocks":["3481"]}'
  }) });
  vm.runInContext("trackingDateForWatchlist = () => '2026-12-03'; addWatchlistStock('2454'); state.watchlist = state.watchlist.filter(item => item.code === '2454')", app.ctx);
  await vm.runInContext('loadTrackedStocksConfig()', app.ctx);
  assert.deepEqual(Array.from(vm.runInContext('state.officialCodeSet', app.ctx)), ['0050', 'TAIEX']);
  const buttons = app.document.getElementById('preset-buttons-container').innerHTML;
  assert.match(buttons, /data-stock="0050"/);
  assert.match(buttons, /data-stock="2454"/);
  csv = '';
  await vm.runInContext('loadTrackedStocksConfig()', app.ctx);
  assert.deepEqual(Array.from(vm.runInContext('state.officialCodeSet', app.ctx)), ['3481', 'TAIEX']);
});

test('全週期示範基準價優先對齊最新實際收盤（含預設個股、每日紀錄與證交所快照），且仍支援手動校正', () => {
  const { ctx } = workstation();
  vm.runInContext(`
    state.selectedStockCode = '2330';
    state.liveCandlesMap['2330'] = [{ date: '2026/11/17', open: 1960, high: 1990, low: 1950, close: 1980, volume: 30000 }];
  `, ctx);
  const tsmcDemo = JSON.parse(vm.runInContext("JSON.stringify(generateDemoDataset('2330', 20, 2))", ctx));
  assert.equal(tsmcDemo.find(b => b.isCurrent).close, 1980);

  // 每日收盤紀錄比日 K 新時，全週期基準價同步對齊最新紀錄
  vm.runInContext(`
    state.selectedStockCode = '3481';
    state.liveCandlesMap['3481'] = [{ date: '2026/11/16', open: 36, high: 37, low: 35.5, close: 36.3, volume: 20000 }];
    state.premarket = { code: '3481', close: { date: '2026-11-17', price: 35.3, source: '每日收盤紀錄', change: -1, changePct: -2.75 } };
  `, ctx);
  const innoluxDemo = JSON.parse(vm.runInContext("JSON.stringify(generateDemoDataset('3481', 20, 2))", ctx));
  assert.equal(innoluxDemo.find(b => b.isCurrent).close, 35.3);

  // 尚無日 K 但有證交所快照時亦對齊真實價格
  vm.runInContext(`
    state.selectedStockCode = '2454';
    state.twseLatestQuotes['2454'] = { code: '2454', name: '聯發科', date: '2026-11-17', close: 1450, change: 20 };
  `, ctx);
  const mtkDemo = JSON.parse(vm.runInContext("JSON.stringify(generateDemoDataset('2454', 20, 2))", ctx));
  assert.equal(mtkDemo.find(b => b.isCurrent).close, 1450);

  // 手動校正基準價時仍優先採用手動價
  const manualDemo = JSON.parse(vm.runInContext("JSON.stringify(generateDemoDataset('2330', 20, 2, 2100))", ctx));
  assert.equal(manualDemo.find(b => b.isCurrent).close, 2100);

  // 未選中該股時仍依日期優先選最新收盤，且忽略超過 todayInTaipei() 的未來快照
  vm.runInContext(`
    state.selectedStockCode = 'TAIEX';
    state.twseLatestQuotes['2330'] = { code: '2330', name: '台積電', date: '2026-12-30', close: 9999, change: 100 };
  `, ctx);
  const noFutureLeak = JSON.parse(vm.runInContext("JSON.stringify(generateDemoDataset('2330', 20, 2))", ctx));
  assert.equal(noFutureLeak.find(b => b.isCurrent).close, 1980);
});

test('健檢修復：證交所單日備援正確標示來源與漲跌、全週期快照非同步重繪、異常月報切月競態防護與特殊代號防呆', async () => {
  // 1. 證交所 OpenAPI 單日備援於圖表 HUD 與四維度副標皆一致顯示證交所 OpenAPI 與正確漲跌
  const app = workstation({
    fetch: async (url) => {
      if (String(url).includes('STOCK_DAY_ALL')) {
        return {
          ok: true,
          status: 200,
          json: async () => ([
            {
              Date: '1151117', Code: '2399', Name: '映泰', TradeVolume: '12,345,000',
              OpeningPrice: '28.50', HighestPrice: '29.80', LowestPrice: '28.10', ClosingPrice: '29.40', Change: '+1.2000'
            }
          ])
        };
      }
      return { ok: false, status: 503 };
    }
  });
  await vm.runInContext("state.selectedStockCode = '2399'; fetchRealTaiwanStockData('2399')", app.ctx);
  assert.match(app.document.getElementById('status-badge-text').textContent, /證交所 OpenAPI/);
  assert.match(app.document.getElementById('chart-top-hud').innerHTML, /證交所 OpenAPI 日 K（基準）/);
  assert.match(app.document.getElementById('chart-top-hud').innerHTML, /\+1\.20 \(\+4\.26%\)/);
  assert.match(app.document.getElementById('checklist-date-subtitle').textContent, /\+1\.20 \(\+4\.26%\)/);

  // 2. 全週期模式下若證交所快照較晚到達，應自動重繪基準價
  vm.runInContext("state.selectedStockCode = '2454'; state.chartMode = 'FULL_CYCLE'; state.twseLatestQuotes = {}; rebuildAndRenderAll();", app.ctx);
  const beforeClose = vm.runInContext('state.chartData.find(b => b.isCurrent).close', app.ctx);
  app.ctx.fetch = async (url) => String(url).includes('STOCK_DAY_ALL')
    ? { ok: true, status: 200, json: async () => ([{ Date: '1151117', Code: '2454', Name: '聯發科', ClosingPrice: '1520', Change: '+30' }]) }
    : { ok: false, status: 404 };
  await vm.runInContext('loadTwseOpenApiSnapshot()', app.ctx);
  const afterClose = vm.runInContext('state.chartData.find(b => b.isCurrent).close', app.ctx);
  assert.notEqual(beforeClose, 1520);
  assert.equal(afterClose, 1520);

  // 3. 異常月報快速切月時，較慢回傳的舊月份不得覆蓋新月份，且跨年選單不跳漏 2026-12
  let resolveDec;
  const slowDec = new Promise(r => { resolveDec = r; });
  const incApp = workstation({
    fetch: async (url) => {
      const u = String(url);
      if (u.endsWith('2026-12.md')) return slowDec;
      if (u.endsWith('2026-11.md')) {
        return { ok: true, status: 200, text: async () => '| 交易日 | 工作 | 狀態 | 時間 | 詳情 |\n| --- | --- | --- | --- | --- |\n| 2026-11-26 | 盤前 | 資料已齊 | 07:00 | NOV |' };
      }
      return { ok: false, status: 404, text: async () => '' };
    }
  });
  const pendingDec = vm.runInContext("loadIncidentsReport('2026-12')", incApp.ctx);
  await vm.runInContext("loadIncidentsReport('2026-11')", incApp.ctx);
  resolveDec({ ok: true, status: 200, text: async () => '| 交易日 | 工作 | 狀態 | 時間 | 詳情 |\n| --- | --- | --- | --- | --- |\n| 2026-12-01 | 盤前 | 遲到 | 08:00 | DEC |' });
  await pendingDec;
  assert.equal(vm.runInContext('state.incidents.month', incApp.ctx), '2026-11');
  assert.match(incApp.document.getElementById('incidents-table-container').innerHTML, /NOV/);
  assert.doesNotMatch(incApp.document.getElementById('incidents-table-container').innerHTML, /DEC/);
  const months2027 = JSON.parse(vm.runInContext("JSON.stringify(getIncidentMonths('2027-06-01'))", incApp.ctx));
  assert.ok(months2027.includes('2026-12'));

  // 4. 特殊代號（如 2887Z1）加入觀察清單時不拋出未捕捉例外
  vm.runInContext("state.dynamicStockDict['2887Z1'] = { name: '台新戊特', sector: '金融保險業', market: 'twse' };", app.ctx);
  const addSpecial = JSON.parse(vm.runInContext("JSON.stringify(addWatchlistStock('台新戊特'))", app.ctx));
  assert.equal(typeof addSpecial.ok, 'boolean');
});

test('正式預測只與當天同一檔的實際收盤核對，漲跌平與誤差分母一致', async () => {
  const header = '交易日,股票代號,預測收盤價,預測時間,實際收盤價,策略版本,昨收,預測方向';
  let csv;
  const { ctx, document } = workstation({ fetch: async () => ({ ok: true, text: async () => csv }) });
  const el = id => document.getElementById('result-' + id);
  for (const [actual, forecast, trend, outcome] of [
    [110, '漲', '漲', '方向命中'],
    [90, '漲', '跌', '方向未命中'],
    [90, '跌', '跌', '方向命中'],
    [100, '平', '平', '方向命中']
  ]) {
    csv = header + '\n2026-11-17,2330,105,2026-11-17 07:00:00,' + actual + ',workstation-ma20-v2,100,' + forecast;
    await vm.runInContext("state.selectedStockCode='2330'; loadPremarket('2330')", ctx);
    assert.equal(el('direction').textContent, trend);
    assert.equal(el('hit').textContent, outcome);
    assert.equal(el('actual').textContent, '$' + actual + '.00');
    if (actual === 110) assert.equal(el('error').textContent, '$5.00（4.55%）');
  }
  csv = header + '\n2026-11-17,2330,105,2026-11-17 07:00:00,101,,,';
  await vm.runInContext("loadPremarket('2330')", ctx);
  assert.equal(el('hit').textContent, '方向待核對');
  csv = header + '\n2026-11-17,TAIEX,40123,2026-11-17 07:01:00,40000,workstation-ma20-v2,40100,跌';
  await vm.runInContext("state.selectedStockCode='TAIEX'; loadPremarket('TAIEX')", ctx);
  assert.equal(el('error').textContent, '123.00 點（0.31%）');
  assert.equal(el('hit').textContent, '方向命中');
});

test('跨月只用上月收盤補摘要，其他標的與校正價格均不能代替正式收盤', async () => {
  const header = '交易日,股票代號,預測收盤價,預測時間,實際收盤價,策略版本,昨收,預測方向\n';
  const current = header + '2026-12-01,2330,105,2026-12-01 07:00:00,,workstation-ma20-v2,100,漲\n' +
    '2026-12-01,3481,34,2026-12-01 07:00:00,35,workstation-ma20-v2,33,漲';
  const prev = header + '2026-11-30,2330,100,2026-11-30 07:00:00,100,workstation-ma20-v2,98,漲';
  const { ctx, document } = workstation({ fetch: async url => ({ ok: true, text: async () => url.includes('2026-12') ? current : prev }) });
  await vm.runInContext("todayInTaipei=()=> '2026-12-01'; state.selectedStockCode='2330'; state.manualPrices.RECENT_FORECAST['2330']=200; loadPremarket('2330')", ctx);
  assert.equal(vm.runInContext('state.premarket.close.date', ctx), '2026-11-30');
  assert.equal(document.getElementById('result-pending').hidden, false);
  assert.equal(document.getElementById('result-details').hidden, true);
  await vm.runInContext("state.selectedStockCode='9999'; loadPremarket('9999')", ctx);
  assert.equal(document.getElementById('premarket-result').hidden, true);
});

test('預覽及無效輸入不寫入清單，預設合併保留自訂名稱與排序', () => {
  const storage = createMemoryStorage();
  const { ctx } = workstation({ localStorage: storage });
  vm.runInContext("addWatchlistStock('0050','長期觀察'); moveWatchlistStock('0050', -1)", ctx);
  const before = storage.dump();
  const codes = () => Array.from(vm.runInContext('state.watchlist.map(s=>s.code)', ctx));
  const old = codes();
  ctx.text = 'code,name\n0050,別名\n2454,聯發科\n2454,聯發科';
  assert.equal(vm.runInContext("parseWatchlistImport('[]').ok", ctx), false);
  assert.equal(vm.runInContext('const preview = parseWatchlistImport(text); preview.entries.length', ctx), 2);
  assert.deepEqual(storage.dump(), before);
  vm.runInContext('applyWatchlistImport(preview.entries)', ctx);
  assert.deepEqual(codes(), [...old, '2454']);
  assert.equal(vm.runInContext("getStockMeta('0050').name", ctx), '長期觀察');
});

test('窄圖最多四個買賣標籤，保留其他可選點並優先顯示鎖定日', () => {
  const app = workstation();
  const svg = app.document.getElementById('main-strategy-svg');
  svg.clientWidth = 390;
  app.ctx.bars = app.chart(Array.from({length: 10}, (_, i) => 10 + i * 10), 20);
  vm.runInContext("state.chartData=bars; state.currentBarIndex=9; bars.forEach(b=>b.rule='B2'); renderMainChartSVG()", app.ctx);
  assert.equal(svg.innerHTML.match(/data-bar-index=/g).length, 10);
  assert.equal(svg.innerHTML.match(/<g data-bar-index=/g).length, 4);
  vm.runInContext('focusBarIndex(0)', app.ctx);
  assert.match(svg.innerHTML, /<g data-bar-index="0"/);
  assert.match(svg.innerHTML, /<g data-bar-index="9"/);
});

test('前端修補：競態 return、Toast Popover 與防提前消失、字典 TTL 分離、不汙染自訂名稱與背景保護', async () => {
  // 1. HTML 結構：單一 h1、字型 preconnect/stylesheet（無 @import）、Toast popover 屬性
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.doesNotMatch(html, /@import\s+url\(/);
  assert.match(html, /rel="preconnect"\s+href="https:\/\/fonts\.googleapis\.com"/);
  assert.match(html, /id="toast-notification"[^>]*popover="manual"/);
  assert.match(html, /id="toast-notification"[^>]*role="status"/);
  assert.match(html, /id="toast-notification"[^>]*aria-live="polite"/);

  // 2. fetchRealTaiwanStockData 競態條件：tryApplyTwseFallback 發現過期請求時不得觸發外層 rebuildAndRenderAll
  let settleTwse;
  let notifyTwseRequested;
  const twseRequested = new Promise(resolve => { notifyTwseRequested = resolve; });
  const raceApp = workstation({
    fetch: async url => {
      const target = String(url);
      if (target.includes('STOCK_DAY_ALL')) {
        return new Promise(resolve => {
          settleTwse = () => resolve({ ok: true, status: 200, json: async () => [] });
          notifyTwseRequested();
        });
      }
      return { ok: false, status: 503 };
    }
  });
  let renderCount = 0;
  raceApp.ctx.countRender = () => { renderCount++; };
  vm.runInContext('const origRebuild = rebuildAndRenderAll; rebuildAndRenderAll = () => { countRender(); origRebuild(); };', raceApp.ctx);
  const stalePromise = vm.runInContext("state.selectedStockCode = '2330'; fetchRealTaiwanStockData('2330')", raceApp.ctx);
  await twseRequested;
  // 模擬使用者快速切換至其他標的（quoteRequest 遞增）並已 hover 某根 K 線
  vm.runInContext('state.quoteRequest++; state.hoveredIndex = 7;', raceApp.ctx);
  const beforeResolveCount = renderCount;
  settleTwse();
  await stalePromise;
  assert.equal(renderCount, beforeResolveCount);
  assert.equal(vm.runInContext('state.hoveredIndex', raceApp.ctx), 7);

  // 3. showToast：Popover API 與連續觸發 clearTimeout 防提前消失
  const timers = new Map();
  let nextTimerId = 1;
  let clearedTimers = [];
  const toastApp = workstation();
  toastApp.ctx.setTimeout = (fn) => {
    const id = nextTimerId++;
    timers.set(id, fn);
    return id;
  };
  toastApp.ctx.clearTimeout = (id) => {
    clearedTimers.push(id);
    timers.delete(id);
  };
  const toastEl = toastApp.document.getElementById('toast-notification');
  let popoverShown = 0;
  let popoverHidden = 0;
  toastEl.showPopover = () => { popoverShown++; };
  toastEl.hidePopover = () => { popoverHidden++; };
  vm.runInContext("showToast('第一次'); showToast('第二次');", toastApp.ctx);
  assert.equal(popoverShown, 2);
  assert.deepEqual(clearedTimers, [1]);
  assert.equal(timers.size, 1);
  timers.get(2)();
  assert.equal(popoverHidden, 1);

  // 4. renderWatchlistModal：對話框關閉或焦點在清單內時跳過背景覆寫
  const wlApp = workstation();
  const modalEl = wlApp.document.getElementById('watchlist-modal');
  const listEl = wlApp.document.getElementById('watchlist-items-list');
  modalEl.hidden = true;
  listEl.innerHTML = 'KEEP_CLOSED';
  vm.runInContext('renderWatchlistModal()', wlApp.ctx);
  assert.equal(listEl.innerHTML, 'KEEP_CLOSED');

  modalEl.hidden = false;
  modalEl.open = true;
  const focusedInput = { tagName: 'INPUT' };
  wlApp.document.activeElement = focusedInput;
  listEl.contains = el => el === focusedInput;
  listEl.innerHTML = 'KEEP_EDITING';
  vm.runInContext('renderWatchlistModal()', wlApp.ctx);
  assert.equal(listEl.innerHTML, 'KEEP_EDITING');

  // 5. closeWatchlistModal 同步關閉 #import-preview 並清空 importPreview
  const previewDialog = wlApp.document.getElementById('import-preview');
  let previewClosed = false;
  previewDialog.open = true;
  previewDialog.close = () => { previewClosed = true; previewDialog.open = false; };
  vm.runInContext("importPreview = { entries: [{ code: '2454' }], source: 'text' }; closeWatchlistModal();", wlApp.ctx);
  assert.equal(previewClosed, true);
  assert.equal(vm.runInContext('importPreview', wlApp.ctx), null);

  // 6. finMindSavedAt 獨立於 TWSE 快照 savedAt
  const storage = createMemoryStorage();
  let finMindCalls = 0;
  const dictApp = workstation({
    localStorage: storage,
    fetch: async url => {
      const target = String(url);
      if (target.includes('STOCK_DAY_ALL')) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ Date: '1151117', Code: '2330', Name: '台積電', ClosingPrice: '1000', Change: '+10' }]
        };
      }
      if (target.includes('TaiwanStockInfo')) {
        finMindCalls++;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            msg: 'success',
            data: [{ stock_id: '6510', stock_name: '精測', industry_category: '半導體業', type: 'tpex', date: '2026-11-17' }]
          })
        };
      }
      return { ok: false, status: 404 };
    }
  });
  await vm.runInContext('loadTwseOpenApiSnapshot()', dictApp.ctx);
  await vm.runInContext('loadFinMindStockDict()', dictApp.ctx);
  assert.equal(finMindCalls, 1);
  assert.equal(vm.runInContext("state.dynamicStockDict['6510'].name", dictApp.ctx), '精測');

  // 7. selectStock 不應汙染 state.stockNames
  const selApp = workstation({ fetch: async () => ({ ok: false, status: 404 }) });
  vm.runInContext("selectStock('2454', '聯發科')", selApp.ctx);
  assert.equal(vm.runInContext("'2454' in state.stockNames", selApp.ctx), false);

  // 8. loadPremarket 靜默背景更新保留既有 record
  let settleSilentCsv;
  let deferNextCsv = false;
  const header = '交易日,股票代號,預測收盤價,預測時間,實際收盤價,策略版本,昨收,預測方向\n';
  const pmApp = workstation({
    fetch: async (url) => {
      if (!String(url).includes('2026-11')) return { ok: false, status: 404 };
      if (!deferNextCsv) {
        return { ok: true, status: 200, text: async () => header + '2026-11-17,2330,1050,2026-11-17 07:00:00,,workstation-ma20-v2,1040,漲' };
      }
      return new Promise(resolve => {
        settleSilentCsv = () => resolve({
          ok: true,
          status: 200,
          text: async () => header + '2026-11-17,2330,1050,2026-11-17 07:00:00,1060,workstation-ma20-v2,1040,漲'
        });
      });
    }
  });
  await vm.runInContext("state.selectedStockCode = '2330'; loadPremarket('2330')", pmApp.ctx);
  assert.equal(vm.runInContext('state.premarket.record.price', pmApp.ctx), 1050);
  deferNextCsv = true;
  const silentPromise = vm.runInContext("loadPremarket('2330', { silent: true })", pmApp.ctx);
  // 請求尚未回來前，既有 record 仍保留不被清空
  assert.equal(vm.runInContext('state.premarket.record.price', pmApp.ctx), 1050);
  assert.equal(vm.runInContext('state.premarket.status', pmApp.ctx), 'ready');
  settleSilentCsv();
  await silentPromise;
  assert.equal(vm.runInContext('state.premarket.actualClose', pmApp.ctx), 1060);

  // 9. buildCandleFromTwseQuote 缺日期回傳 null、TAIEX 價格軸寬度 76（膠囊 72）、已查到工作非紅色
  const miscApp = workstation();
  assert.equal(vm.runInContext("buildCandleFromTwseQuote({ close: 100 }, '2026-11-17')", miscApp.ctx), null);
  assert.equal(vm.runInContext("buildCandleFromTwseQuote({ close: 100, date: '2026-11-20' }, '2026-11-17')", miscApp.ctx), null);

  miscApp.ctx.bars = miscApp.chart(Array.from({ length: 25 }, (_, i) => 38000 + i * 20), 20);
  vm.runInContext("state.selectedStockCode = 'TAIEX'; state.chartData = bars; state.currentBarIndex = 24; renderMainChartSVG();", miscApp.ctx);
  assert.match(miscApp.document.getElementById('main-strategy-svg').innerHTML, /width="72" height="20" rx="4" fill="#f59e0b"/);

  vm.runInContext(`
    state.incidents.status = 'ready';
    state.incidents.month = '2026-11';
    state.incidents.rows = [['2026-11-17', '盤前預測', '已查到工作', '07:00', '正常']];
    renderIncidentsModal();
  `, miscApp.ctx);
  const incHtml = miscApp.document.getElementById('incidents-table-container').innerHTML;
  assert.match(incHtml, /bg-emerald-500\/15[^>]*>已查到工作</);
  assert.doesNotMatch(incHtml, /bg-rose-500\/15[^>]*>已查到工作</);
});
