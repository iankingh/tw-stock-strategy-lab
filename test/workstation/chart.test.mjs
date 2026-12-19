import test from 'node:test';
import assert from 'node:assert/strict';
import * as calendar from '../../shared/trading-calendar.js';
import { forecastClosePath } from '../../shared/forecast-model.js';
import { futureTradingDates, enrichCandlesWithIndicatorsAndForecast } from '../../assets/js/chart/dataset.js';
import { workstation } from './fixture.mjs';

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
  app.state.selectedStockCode = '3481';
  const closes = Array.from({ length: 75 }, (_, i) => 100 + i);
  for (const period of [10, 20, 60]) {
    const bars = app.chart(closes, period);
    app.state.maPeriod = period;
    app.state.chartData = bars;
    app.state.currentBarIndex = bars.findIndex(b => b.isCurrent);
    app.summaryView.renderSummaryBanner();
    app.downloads.exportStrategyJSON();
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

test('台灣跨月午夜的交易日、星期及 JSON 時間一致', async () => {
  const instant = new Date('2026-11-30T16:00:00.123Z');
  const clock = calendar.taipeiClock(instant);
  assert.equal(clock.timestamp, '2026-12-01 00:00:00');
  assert.equal(clock.hour, 0);
  assert.equal(new Date(clock.iso).getTime(), instant.getTime());
  const app = workstation({ clockNow: () => clock });
  for (const input of ['2026-11-30T16:00:00.123Z', '2026-11-30T08:00:00-08:00', '2026-12-01 00:00:00', '2026/12/1']) {
    assert.equal(calendar.getDateWithWeekday(input), '2026/12/01 (週二)');
  }
  const bars = app.chart([100], 20);
  app.state.chartData = bars;
  app.state.currentBarIndex = 0;
  app.downloads.exportStrategyJSON();
  assert.equal((await app.exported()).exportedAt, '2026-12-01T00:00:00.123+08:00');
});

test('大盤具備足夠歷史日 K 時套用共用 44 日預測模型、點位卡片與全週期示範', async () => {
  const app = workstation();
  const closes = Array.from({ length: 25 }, (_, i) => 38000 + i * 80);
  const raw = closes.map((close, i) => ({
    open: close, close, high: close, low: close, volume: 1000,
    date: calendar.shiftDate('2026-10-01', i).replaceAll('-', '/')
  }));
  app.state.selectedStockCode = 'TAIEX';
  app.state.liveCandlesMap.TAIEX = raw;
  app.state.chartData = enrichCandlesWithIndicatorsAndForecast(raw, 20, 2, undefined, true, '2026-11-17');
  app.state.currentBarIndex = app.state.chartData.findIndex(b => b.isCurrent);
  app.scenarios.renderScenarioCards();
  app.downloads.exportStrategyJSON();
  const forecast = app.state.chartData.filter(b => b.isForecast);
  const history = app.state.chartData.filter(b => !b.isForecast);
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
  const demo = app.demo.generateDemoDataset('TAIEX', 20, 2);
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
  const closes = [...Array(20).fill(38000), 38760, 38380, 38760, 39140];
  const raw = closes.map((close, i) => ({
    open: close, close, high: close, low: close, volume: null,
    date: calendar.shiftDate('2026-10-01', i).replaceAll('-', '/')
  }));
  const bars = enrichCandlesWithIndicatorsAndForecast(raw, 20, 2, undefined, true, '2026-11-17');
  assert.equal(bars[22].source, 'twse');
  assert.equal(bars[22].rule, 'B2');
  assert.notEqual(bars[23].rule, 'B2');
});

test('futureTradingDates 依盤前、盤後、休市日與全週期示範對齊第 1 根預測日', () => {
  const app = workstation();

  // 交易日盤前／盤中（latest < today）：當天即為第 1 根預測日
  const premarket = futureTradingDates('2026/11/16', '2026-11-17');
  assert.equal(premarket.length, 44);
  assert.equal(premarket[0], '2026/11/17');

  // 交易日盤後（latest === today）：從下一交易日起算
  const afterClose = futureTradingDates('2026/11/17', '2026-11-17');
  assert.equal(afterClose.length, 44);
  assert.equal(afterClose[0], '2026/11/18');

  // 休市日（週末與國定假日，latest < today）：自動順延至下一交易日
  const weekend = futureTradingDates('2026/11/20', '2026-11-21');
  assert.equal(weekend.length, 44);
  assert.equal(weekend[0], '2026/11/23');
  const holiday = futureTradingDates('2026/12/24', '2026-12-25');
  assert.equal(holiday.length, 44);
  assert.equal(holiday[0], '2026/12/28');

  // 全週期示範（未帶 latestDate）：維持從 today 隔日起算，不與基準日重疊
  const demoDates = futureTradingDates(undefined, '2026-11-17');
  assert.equal(demoDates.length, 44);
  assert.equal(demoDates[0], '2026/11/18');
  const demoBars = app.demo.generateDemoDataset('TAIEX', 20, 2);
  const currentBar = demoBars.find(b => b.isCurrent);
  const firstForecastBar = demoBars.find(b => b.isForecast);
  assert.equal(currentBar.date, '2026/11/17');
  assert.equal(firstForecastBar.date, '2026/11/18');
});

test('群創買賣點價格在桌面及手機沿收盤刻度排序', () => {
  const app = workstation();
  const svg = app.document.getElementById('main-strategy-svg');
  app.state.selectedStockCode = '3481';
  app.state.chartData = enrichCandlesWithIndicatorsAndForecast([
    { date: '2026/12/07', open: 34.90, high: 34.95, low: 32.40, close: 32.90 },
    { date: '2026/12/08', open: 33.00, high: 34.70, low: 32.50, close: 34.05 }
  ], 20, 2);
  app.state.chartData[0].rule = 'S3';
  app.state.chartData[1].rule = 'B4';
  app.state.currentBarIndex = 1;

  for (const width of [334, 889]) {
    svg.clientWidth = width;
    const readMarkers = () => [...svg.innerHTML.matchAll(
      /<g data-bar-index="([01])"[^>]*>\s*<circle cx="[^"]+" cy="([^"]+)"[^>]*>[\s\S]*?<text x="([^"]+)" y="([^"]+)"[^>]*>([^<]+)<\/text>/g
    )].toSorted((a, b) => Number(a[1]) - Number(b[1])).map(([, , closeY, labelX, labelY, text]) => ({
      closeY: Number(closeY), labelX: Number(labelX), labelY: Number(labelY), text
    }));
    app.interaction.resetChartSelection();
    const markers = readMarkers();
    assert.deepEqual(markers.map(marker => marker.text), ['S3 32.90', 'B4 34.05']);
    assert.ok(markers[0].labelY > markers[1].labelY, '32.90 元的標籤應顯示在 34.05 元下方');
    for (const [index, marker] of markers.entries()) {
      app.interaction.focusBarIndex(index);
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
  const bars = app.chart(closes, 20);
  app.state.selectedStockCode = '2330';
  app.state.chartData = bars;
  app.state.currentBarIndex = bars.findIndex(b => b.isCurrent);
  app.scenarios.renderBottomMatrix();

  const matrixHtml = app.document.getElementById('granville-matrix-grid').innerHTML;
  for (const ruleId of ['B1', 'B2', 'B3', 'B4', 'S1', 'S2', 'S3', 'S4']) {
    assert.match(matrixHtml, new RegExp(`data-rule-jump="${ruleId}"`));
  }
  assert.match(matrixHtml, /歷史觸發/);
  assert.match(matrixHtml, /情境推算/);
  assert.match(matrixHtml, /基準參考價/);

  // selectRule('B2') 應定位離基準日最近一次歷史觸發點（而非最早歷史點或預測點）
  const lastHistB2 = app.state.chartData.findLast(b => !b.isForecast && b.rule === 'B2');
  app.interaction.selectRule('B2');
  assert.equal(app.state.selectedBarDate, lastHistB2.date);

  // 無歷史 B3 時，selectRule('B3') 應跳往未來情境 B3
  app.interaction.selectRule('B3');
  const selectedAfterB3 = app.candleInfo.getActiveCandle();
  assert.equal(selectedAfterB3.isForecast, true);
  assert.equal(selectedAfterB3.rule, 'B3');

  // 觸發截圖，驗證 payload 含完整 8 點與台北時間且不含已移除欄位
  await app.downloads.triggerStrategyScreenshot('download');
  assert.ok(capturedShot);
  assert.equal(capturedShot.payload.code, '2330');
  assert.equal(capturedShot.payload.name, '台積電');
  assert.equal(capturedShot.payload.granvillePoints.length, 8);
  assert.match(capturedShot.payload.capturedAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal('contrarianNote' in capturedShot.payload, false);
});

test('窄圖最多四個買賣標籤，保留其他可選點並優先顯示鎖定日', () => {
  const app = workstation();
  const svg = app.document.getElementById('main-strategy-svg');
  svg.clientWidth = 390;
  const bars = app.chart(Array.from({ length: 10 }, (_, i) => 10 + i * 10), 20);
  app.state.chartData = bars;
  app.state.currentBarIndex = 9;
  for (const bar of bars) bar.rule = 'B2';
  app.chartView.renderMainChartSVG();
  assert.equal(svg.innerHTML.match(/data-bar-index=/g).length, 10);
  assert.equal(svg.innerHTML.match(/<g data-bar-index=/g).length, 4);
  app.interaction.focusBarIndex(0);
  assert.match(svg.innerHTML, /<g data-bar-index="0"/);
  assert.match(svg.innerHTML, /<g data-bar-index="9"/);
});
