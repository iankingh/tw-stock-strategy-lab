import test from 'node:test';
import assert from 'node:assert/strict';
import { workstation } from './fixture.mjs';

test('缺日期、無效、未來與休市日報價不能取代已知收盤或加入日 K', () => {
  const today = '2026-12-20';
  const app = workstation({ today });
  app.state.liveCandlesMap['2330'] = [{ date: '2026/12/18', close: 100 }];
  for (const date of [null, '', '2026-11-31', '2026-12-21', today, '2026-10-09']) {
    const quote = { date, close: 110 };
    app.state.twseLatestQuotes['2330'] = quote;
    assert.equal(app.candleInfo.latestCloseForStock(today, '2330').price, 100);
    assert.equal(app.market.buildCandleFromTwseQuote(quote, today), null);
  }
});

test('跨週末 17:00 切換名單和標記，個人項目與今日盤前資格獨立', async () => {
  let hour = 16;
  let trigger;
  const app = workstation({
    today: '2026-12-18',
    clockNow: () => ({ date: '2026-12-18', hour, iso: `2026-12-18T${hour}:00:00+08:00` }),
    setTimeout(fn, ms) { if (ms === 3600000) trigger = fn; },
    fetch: async url => url.endsWith('tracked-stocks.json')
      ? Response.json([{ code: '2330', endDate: '2026-12-18' }, { code: '2454', startDate: '2026-12-21' }])
      : new Response(null, { status: 404 })
  });
  app.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(app.state.watchlist.map(s => s.code), ['2330']);
  app.watchlist.addWatchlistStock('0050', '自訂');
  hour = 17;
  trigger();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([...app.state.officialCodeSet], ['2454', 'TAIEX']);
  assert.equal(app.stockInfo.isOfficialTrackedStock('2454', '2026-12-18'), false);
  assert.equal(app.stockInfo.isOfficialTrackedStock('2330', '2026-12-18'), true);
  assert.equal(app.state.watchlist.at(-1).name, '自訂');
  app.watchlist.resetWatchlistToDefault();
  assert.deepEqual(app.state.watchlist.map(s => s.code), ['2454']);
});

test('啟動與備援共用快照，失敗可以重試，舊快照不能覆蓋新收盤', async () => {
  const queue = [];
  const app = workstation({ fetch: async url => {
    if (!url.includes('STOCK_DAY_ALL')) return new Response(null, { status: 503 });
    return new Promise(resolve => queue.push(resolve));
  } });
  const load = app.dictionary.loadTwseOpenApiSnapshot;
  const failed = load();
  queue.shift()(new Response(null, { status: 503 }));
  assert.equal(await failed, null);
  app.state.selectedStockCode = '2330';
  const boot = load();
  const lookup = app.market.fetchRealTaiwanStockData('2330');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(queue.length, 1);
  const respond = (Date, ClosingPrice) => queue.shift()(Response.json([{ Code: '2330', Name: '台積電', Date, ClosingPrice }]));
  respond('1151117', '1050');
  await Promise.all([boot, lookup]);
  const refresh = load();
  respond('1151116', '1000');
  await refresh;
  assert.equal(app.state.twseLatestQuotes['2330'].close, 1050);
  assert.equal(app.state.liveCandlesMap['2330'].at(-1).close, 1050);
});

test('搜尋索引隨改名、重設及外部股名更新', async () => {
  const app = workstation({ fetch: async () => Response.json({ '7777': '測試新股名' }) });
  const find = app.stockInfo.resolveStockSearchInput;
  assert.equal(find('測試新股名'), null);
  await app.dictionary.loadStaticStockNames();
  assert.equal(find('測試新股名').code, '7777');
  app.watchlist.addWatchlistStock('7777', '測試個人名稱');
  assert.equal(find('測試個人名稱').code, '7777');
  app.watchlist.resetWatchlistToDefault();
  assert.equal(find('測試個人名稱'), null);
});
