import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseCSVToJSON } from '../../shared/data-parser.js';
import { findPremarketRecord } from '../../shared/premarket.js';
import { home, workstation, createMemoryStorage } from './fixture.mjs';

const html = await readFile(home, 'utf8');

test('盤前顯示只使用當日同一檔股票的有效紀錄，也可讀取舊欄位', () => {
  let csv = [
    '\uFEFF交易日,股票代號,預測收盤價,預測時間,實際收盤價,收盤價取得時間,策略版本,昨收,預測方向',
    '2026-11-16,3481,31,2026-11-16 07:15:00,,,,30,漲',
    '2026-11-17,3481,35.3,2026-11-17 07:05:00,,,,35.3,跌',
    '2026-11-17,2330,2200,2026-11-17 11:15:00,,,,2200,平'
  ].join('\r\n');
  const read = (date, code) => findPremarketRecord(parseCSVToJSON(csv), date, code);
  assert.deepEqual(read('2026-11-17', '3481'), { price: 35.3, time: '07:05:00', direction: '跌' });
  assert.equal(read('2026-11-17', '2330'), null);
  assert.equal(read('2026-11-18', '3481'), null);
  csv = 'trade_date,stock_id,forecast_close,forecast_at\n2026-11-17,3481,35.3,2026-11-17T07:05:00+08:00';
  assert.deepEqual(read('2026-11-17', '3481'), { price: 35.3, time: '07:05:00', direction: '—' });
});

test('最新收盤採指定股票最新實際價格，與盤前預估及手動校正分開', () => {
  const app = workstation();
  const { document } = app;
  app.state.selectedStockCode = '3481';
  app.state.liveCandlesMap['3481'] = [
    { date: '2026/11/13', close: 39.95 },
    { date: '2026/11/16', close: 36.3 }
  ];
  app.state.chartData = [{ date: '2026/11/16', close: 100, changePct: 10, source: 'manual' }];
  app.state.currentBarIndex = 0;
  const rows = parseCSVToJSON([
    '交易日,股票代號,預測收盤價,預測時間,實際收盤價,昨收',
    '2026-11-17,3481,39.1,2026-11-17 07:00:00,35.3,36.3',
    '2026-11-17,2330,2230,2026-11-17 07:00:00,2235,2215',
    '2026-11-18,3481,,,36.55,35.3'
  ].join('\n'));
  app.state.premarket = { code: '3481', close: app.candleInfo.findRecordedClose(rows, '2026-11-17', '3481') };
  app.summaryView.renderSummaryBanner();
  assert.equal(document.getElementById('stock-current-price').textContent, '$35.30');
  assert.equal(document.getElementById('stock-price-change').textContent, '-1.00 (-2.75%)');
  assert.equal(document.getElementById('today-price-label').textContent, '最新收盤（2026-11-17）');
  assert.equal(document.getElementById('stock-close-source').textContent, '每日收盤紀錄');
  app.state.premarket.code = '2330';
  app.summaryView.renderSummaryBanner();
  assert.equal(document.getElementById('stock-current-price').textContent, '$36.30');
  assert.equal(document.getElementById('stock-price-change').textContent, '-3.65 (-9.14%)');
  assert.equal(document.getElementById('stock-close-source').textContent, 'FinMind 日 K');
});

test('首頁預設大盤歷史日 K，前次個股查詢晚回來仍顯示指數點位', async () => {
  let settleStock;
  const fakeStock = new Promise(resolve => { settleStock = resolve; });
  const indexBars = [
    { date: '2026-11-16', open: 42130.33, high: 43512.42, low: 41040.08, close: 41040.08 },
    { date: '2026-11-17', open: 40546.64, high: 41533.84, low: 39786.45, close: 40092.11 }
  ];
  const app = workstation({
    fetch: async url => ({
      ok: true,
      json: async () => url.includes('taiex.json') ? indexBars : { msg: 'success', data: await fakeStock }
    })
  });
  const { document } = app;
  assert.equal(app.state.selectedStockCode, 'TAIEX');
  assert.equal((html.match(/>台灣加權指數（TAIEX）<\/h/g) || []).length, 2);
  app.state.selectedStockCode = '2330';
  const pending = app.market.fetchRealTaiwanStockData('2330');
  app.state.selectedStockCode = 'TAIEX';
  await app.market.fetchRealTaiwanStockData('TAIEX');
  settleStock([{ date: '2026-11-17', stock_id: '2330', open: 2100, close: 2200, max: 2300, min: 2000 }]);
  await pending;
  assert.equal(document.getElementById('stock-current-price').textContent, '40,092.11 點');
  assert.equal(document.getElementById('stock-price-change').textContent, '-947.97 點 (-2.31%)');
  assert.equal(document.getElementById('stock-close-source').textContent, '證交所日 K');
  assert.equal(app.state.chartData.every(b => b.source === 'twse' && !b.isForecast), true);
});

test('自選非排程標的於無 CSV 紀錄時顯示自選說明，且全週期示範優先採用即時收盤價', () => {
  const app = workstation();
  const { document } = app;
  app.state.selectedStockCode = '2454';
  app.state.premarket = { code: '2454', date: '2026-11-17', status: 'ready', record: null };
  app.summaryView.renderPremarketSummary();
  assert.equal(
    document.getElementById('premarket-status').textContent,
    '自選觀測標的（非固定排程發布 CSV；右側預測區顯示即時模型推算）'
  );

  // 自選股若有已載入日 K 收盤價，generateDemoDataset 以該收盤價作為基準日收盤
  app.state.liveCandlesMap['2454'] = [{ date: '2026/11/16', close: 1285 }];
  const demoBars = app.demo.generateDemoDataset('2454', 20, 2);
  assert.equal(demoBars.find(b => b.isCurrent).close, 1285);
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
  const bars = app.chart(Array.from({ length: 25 }, (_, i) => 30 + i * 0.5), 20);
  app.state.selectedStockCode = '3481';
  app.state.chartData = bars;
  app.state.currentBarIndex = bars.findIndex(b => b.isCurrent);
  await app.premarket.loadPremarket('3481');
  assert.equal(app.document.getElementById('premarket-price').textContent, '$38.10');
  assert.equal(app.document.getElementById('premarket-delta').textContent, '+1.80 (+4.96%)');

  app.chartView.renderMainChartSVG();
  app.sidebar.renderRightSidebar();
  assert.match(app.document.getElementById('chart-top-hud').innerHTML, /\+0\.50 \(\+\d+\.\d+%\)/);
  assert.match(app.document.getElementById('checklist-date-subtitle').textContent, /\+0\.50 \(\+\d+\.\d+%\)/);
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

  app.state.watchlist = [{ code: '6510', name: '6510' }];
  await app.dictionary.loadStaticStockNames();
  assert.match(app.document.getElementById('preset-buttons-container').innerHTML, /6510 精測/);
  assert.match(app.document.getElementById('watchlist-items-list').innerHTML, /value="精測"/);
  const tpexMeta = app.stockInfo.resolveStockSearchInput('6510');
  assert.equal(tpexMeta.name, '精測');

  // FinMind 失敗時自動由證交所 STOCK_DAY_ALL 補齊中文名稱與最新收盤行情
  app.state.selectedStockCode = '2399';
  await app.market.fetchRealTaiwanStockData('2399');
  assert.equal(app.state.quoteStatus, 'ready');
  assert.equal(app.document.getElementById('stock-title').textContent, '2399 映泰');
  assert.equal(app.document.getElementById('stock-current-price').textContent, '$29.40');
  assert.equal(app.document.getElementById('stock-price-change').textContent, '+1.20 (+4.26%)');
  assert.equal(app.document.getElementById('stock-close-source').textContent, '證交所 OpenAPI');
});

test('全週期示範基準價優先對齊最新實際收盤（含預設個股、每日紀錄與證交所快照），且仍支援手動校正', () => {
  const app = workstation();
  app.state.selectedStockCode = '2330';
  app.state.liveCandlesMap['2330'] = [{ date: '2026/11/17', open: 1960, high: 1990, low: 1950, close: 1980, volume: 30000 }];
  const tsmcDemo = app.demo.generateDemoDataset('2330', 20, 2);
  assert.equal(tsmcDemo.find(b => b.isCurrent).close, 1980);

  // 每日收盤紀錄比日 K 新時，全週期基準價同步對齊最新紀錄
  app.state.selectedStockCode = '3481';
  app.state.liveCandlesMap['3481'] = [{ date: '2026/11/16', open: 36, high: 37, low: 35.5, close: 36.3, volume: 20000 }];
  app.state.premarket = { code: '3481', close: { date: '2026-11-17', price: 35.3, source: '每日收盤紀錄', change: -1, changePct: -2.75 } };
  const innoluxDemo = app.demo.generateDemoDataset('3481', 20, 2);
  assert.equal(innoluxDemo.find(b => b.isCurrent).close, 35.3);

  // 尚無日 K 但有證交所快照時亦對齊真實價格
  app.state.selectedStockCode = '2454';
  app.state.twseLatestQuotes['2454'] = { code: '2454', name: '聯發科', date: '2026-11-17', close: 1450, change: 20 };
  const mtkDemo = app.demo.generateDemoDataset('2454', 20, 2);
  assert.equal(mtkDemo.find(b => b.isCurrent).close, 1450);

  // 手動校正基準價時仍優先採用手動價
  const manualDemo = app.demo.generateDemoDataset('2330', 20, 2, 2100);
  assert.equal(manualDemo.find(b => b.isCurrent).close, 2100);

  // 未選中該股時仍依日期優先選最新收盤，且忽略超過 todayInTaipei() 的未來快照
  app.state.selectedStockCode = 'TAIEX';
  app.state.twseLatestQuotes['2330'] = { code: '2330', name: '台積電', date: '2026-12-30', close: 9999, change: 100 };
  const noFutureLeak = app.demo.generateDemoDataset('2330', 20, 2);
  assert.equal(noFutureLeak.find(b => b.isCurrent).close, 1980);
});

test('正式預測只與當天同一檔的實際收盤核對，漲跌平與誤差分母一致', async () => {
  const header = '交易日,股票代號,預測收盤價,預測時間,實際收盤價,策略版本,昨收,預測方向';
  let csv;
  const app = workstation({ fetch: async () => ({ ok: true, text: async () => csv }) });
  const { document } = app;
  const el = id => document.getElementById('result-' + id);
  for (const [actual, forecast, trend, outcome] of [
    [110, '漲', '漲', '方向命中'],
    [90, '漲', '跌', '方向未命中'],
    [90, '跌', '跌', '方向命中'],
    [100, '平', '平', '方向命中']
  ]) {
    csv = header + '\n2026-11-17,2330,105,2026-11-17 07:00:00,' + actual + ',workstation-ma20-v2,100,' + forecast;
    app.state.selectedStockCode = '2330';
    await app.premarket.loadPremarket('2330');
    assert.equal(el('direction').textContent, trend);
    assert.equal(el('hit').textContent, outcome);
    assert.equal(el('actual').textContent, '$' + actual + '.00');
    if (actual === 110) assert.equal(el('error').textContent, '$5.00（4.55%）');
  }
  csv = header + '\n2026-11-17,2330,105,2026-11-17 07:00:00,101,,,';
  await app.premarket.loadPremarket('2330');
  assert.equal(el('hit').textContent, '方向待核對');
  csv = header + '\n2026-11-17,TAIEX,40123,2026-11-17 07:01:00,40000,workstation-ma20-v2,40100,跌';
  app.state.selectedStockCode = 'TAIEX';
  await app.premarket.loadPremarket('TAIEX');
  assert.equal(el('error').textContent, '123.00 點（0.31%）');
  assert.equal(el('hit').textContent, '方向命中');
});

test('跨月只用上月收盤補摘要，其他標的與校正價格均不能代替正式收盤', async () => {
  const header = '交易日,股票代號,預測收盤價,預測時間,實際收盤價,策略版本,昨收,預測方向\n';
  const current = header + '2026-12-01,2330,105,2026-12-01 07:00:00,,workstation-ma20-v2,100,漲\n' +
    '2026-12-01,3481,34,2026-12-01 07:00:00,35,workstation-ma20-v2,33,漲';
  const prev = header + '2026-11-30,2330,100,2026-11-30 07:00:00,100,workstation-ma20-v2,98,漲';
  const app = workstation({ today: '2026-12-01', fetch: async url => ({ ok: true, text: async () => url.includes('2026-12') ? current : prev }) });
  const { document } = app;
  app.state.selectedStockCode = '2330';
  app.state.manualPrices.RECENT_FORECAST['2330'] = 200;
  await app.premarket.loadPremarket('2330');
  assert.equal(app.state.premarket.close.date, '2026-11-30');
  assert.equal(document.getElementById('result-pending').hidden, false);
  assert.equal(document.getElementById('result-details').hidden, true);
  app.state.selectedStockCode = '9999';
  await app.premarket.loadPremarket('9999');
  assert.equal(document.getElementById('premarket-result').hidden, true);
});

test('證交所單日備援在圖表與側欄顯示來源和漲跌', async () => {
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
  app.state.selectedStockCode = '2399';
  await app.market.fetchRealTaiwanStockData('2399');
  assert.match(app.document.getElementById('status-badge-text').textContent, /證交所 OpenAPI/);
  assert.match(app.document.getElementById('chart-top-hud').innerHTML, /證交所 OpenAPI 日 K（基準）/);
  assert.match(app.document.getElementById('chart-top-hud').innerHTML, /\+1\.20 \(\+4\.26%\)/);
  assert.match(app.document.getElementById('checklist-date-subtitle').textContent, /\+1\.20 \(\+4\.26%\)/);

  // 手動校正單日證交所 OpenAPI 價格時，應以原昨收（29.40 - 1.20 = 28.20）計算漲跌，而非被覆寫價污染
  app.state.manualPrices.RECENT_FORECAST['2399'] = 35;
  app.rebuildAndRenderAll();
  const manualBar = app.state.chartData[0];
  assert.equal(manualBar.source, 'manual');
  assert.equal(manualBar.close, 35);
  assert.equal(manualBar.change, 6.8);
  assert.equal(manualBar.changePct, 24.11);
});

test('全週期示範在證交所快照到達後重繪基準價', async () => {
  const app = workstation();
  app.state.selectedStockCode = '2454';
  app.state.chartMode = 'FULL_CYCLE';
  app.state.twseLatestQuotes = {};
  app.rebuildAndRenderAll();
  const beforeClose = app.state.chartData.find(b => b.isCurrent).close;
  app.window.fetch = async (url) => String(url).includes('STOCK_DAY_ALL')
    ? { ok: true, status: 200, json: async () => ([{ Date: '1151117', Code: '2454', Name: '聯發科', ClosingPrice: '1520', Change: '+30' }]) }
    : { ok: false, status: 404 };
  await app.dictionary.loadTwseOpenApiSnapshot();
  const afterClose = app.state.chartData.find(b => b.isCurrent).close;
  assert.notEqual(beforeClose, 1520);
  assert.equal(afterClose, 1520);
});
