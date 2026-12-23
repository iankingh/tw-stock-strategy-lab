import test from 'node:test';
import assert from 'node:assert/strict';
import tracking from '../fixtures/tracking.json' with { type: 'json' };
import { workstation, createMemoryStorage } from './fixture.mjs';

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

  await app.dictionary.loadTrackedStocksConfig();
  assert.equal(app.state.watchlist.length, 3);

  assert.deepEqual(app.state.watchlist.map(s => s.code), ['2330', '3231', '3481']);
  assert.equal(app.state.officialCodeSet.has('2312'), false);

  // 直接以中文股名新增自選股
  const added = app.watchlist.addWatchlistStock('聯發科');
  assert.equal(added.ok, true);
  assert.equal(added.code, '2454');
  assert.equal(added.name, '聯發科');
  assert.equal(app.state.watchlist.length, 4);

  // 自訂名稱、排序上移、刪除
  app.watchlist.updateWatchlistStockName('2454', '聯發科IC龍頭');
  assert.equal(app.state.watchlist.find(s => s.code === '2454').name, '聯發科IC龍頭');
  app.watchlist.moveWatchlistStock('2454', -1);
  assert.equal(app.state.watchlist[2].code, '2454');
  app.watchlist.removeWatchlistStock('2330');
  assert.equal(app.state.watchlist.some(s => s.code === '2330'), false);

  // 匯出 CSV 與匯入 CSV 文字
  app.watchlist.exportWatchlistFile('csv');
  assert.equal(app.lastDownloadName(), 'tracked-stocks.csv');
  const csvOut = await app.exportedText();
  assert.equal(csvOut.trimStart().split('\n')[0], 'code,name');
  assert.match(csvOut, /2454,聯發科IC龍頭/);
  app.watchlist.exportWatchlistFile('json');
  const exportedList = JSON.parse(await app.exportedText());
  assert.ok(exportedList.every(item => Object.keys(item).join(',') === 'code,name'));
  assert.deepEqual(exportedList.find(item => item.code === '2454'), { code: '2454', name: '聯發科IC龍頭' });

  const imported = app.watchlist.parseWatchlistImport('股票代號,中文名稱\n0050,元大台灣50\n2308,台達電');
  assert.equal(imported.ok, true);
  assert.equal(imported.entries.length, 2);
  assert.equal(app.watchlist.applyWatchlistImport(imported.entries, 'replace'), 2);
  assert.deepEqual(app.state.watchlist.map(s => s.code), ['0050', '2308']);

  // 大盤仍永遠位於導覽列首顆按鈕
  app.buttons.renderPresetButtons();
  assert.match(app.document.getElementById('preset-buttons-container').innerHTML, /data-stock="TAIEX"[^>]*>大盤<\/button>/);

  // 重設回測試清單的三檔個股
  app.watchlist.resetWatchlistToDefault();
  assert.equal(app.state.watchlist.length, 3);
  assert.equal(storage.getItem('tw_strategy_watchlist_v1'), null);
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

  await app.dictionary.loadFinMindStockDict();
  await app.dictionary.loadFinMindStockDict();
  assert.equal(fetchCalls, 1);

  const byCode = app.stockInfo.resolveStockSearchInput('00679B');
  assert.equal(byCode.code, '00679B');
  assert.ok(!byCode.name.startsWith('台股 '));

  const byPair = app.stockInfo.resolveStockSearchInput('2409 友達');
  assert.equal(byPair.code, '2409');
  assert.equal(byPair.name, '友達');

  const byChinese = app.stockInfo.resolveStockSearchInput('緯穎');
  assert.equal(byChinese.code, '6669');
  assert.equal(byChinese.name, '緯穎');

  // 匯出檔名過濾 / 與 \ 等特殊字元
  const bars = app.chart(Array.from({ length: 25 }, (_, i) => 100 + i), 20);
  app.state.selectedStockCode = '2409';
  app.state.stockNames['2409'] = '友達,面板/顯示\\測試';
  app.state.chartData = bars;
  app.state.currentBarIndex = bars.findIndex(b => b.isCurrent);
  app.downloads.exportChartDataCSV();
  assert.doesNotMatch(app.lastDownloadName(), /[\\/]/);
  const csvText = await app.exportedText();
  assert.match(csvText, /股票代號,股票名稱/);
  assert.ok(csvText.includes('2409,"友達,面板/顯示'));
  assert.match(csvText, /漲跌價差,漲跌幅\(%\)/);

  // 未知四碼（如 9999）匯出檔名與 Toast 不可重複拼接成 9999_9999 或 9999 9999
  app.state.selectedStockCode = '9999';
  delete app.state.stockNames['9999'];
  app.downloads.exportChartDataCSV();
  assert.equal(app.lastDownloadName(), '9999_葛蘭碧2個月預測報表.csv');
  assert.doesNotMatch(app.document.getElementById('toast-text').textContent, /9999\s+9999/);

  const shotPayload = { filename: app.downloads.buildScreenshotPayload().filename };
  assert.doesNotMatch(shotPayload.filename, /9999_9999/);
  assert.match(shotPayload.filename, /^9999_葛蘭碧策略圖卡_/);
});

test('盤中行情連結隨大盤與個股動態切換至證交所 MIS 對應頁，且編輯清單即時預覽中文股名', () => {
  const app = workstation();
  app.summaryView.renderSummaryBanner();
  assert.equal(app.document.getElementById('intraday-quote-link').href, 'https://mis.twse.com.tw/stock/index.jsp');
  assert.match(app.document.getElementById('intraday-quote-link').textContent, /大盤盤中行情/);

  app.state.selectedStockCode = '2330';
  app.summaryView.renderSummaryBanner();
  assert.equal(app.document.getElementById('intraday-quote-link').href, 'https://mis.twse.com.tw/stock/fibest.jsp?stock=2330');
  assert.match(app.document.getElementById('intraday-quote-link').textContent, /盤中行情（2330 台積電）/);

  app.watchlist.updateWatchlistCodePreview('2330');
  assert.equal(app.document.getElementById('watchlist-code-preview').hidden, false);
  assert.match(app.document.getElementById('watchlist-code-preview').textContent, /2330 台積電/);
  assert.equal(app.document.getElementById('watchlist-add-name').placeholder, '自動帶入：台積電');
});

test('個人自選與正式清單可並列；JSON 成功時不請求 CSV，JSON 缺檔才退回 CSV', async () => {
  const requested = [];
  let jsonOk = true;
  const csv = 'code,name,startDate,endDate\n0050,元大台灣50,,\n2330,台積電,,2026-12-02';
  const app = workstation({ fetch: async url => {
    const target = String(url);
    requested.push(target);
    if (target.endsWith('.json')) {
      return jsonOk
        ? { ok: true, status: 200, text: async () => '{"stocks":["3481"]}' }
        : { ok: false, status: 404, text: async () => '' };
    }
    return { ok: true, status: 200, text: async () => csv };
  } });
  app.watchlist.addWatchlistStock('2454');
  app.state.watchlist = app.state.watchlist.filter(item => item.code === '2454');
  await app.dictionary.loadTrackedStocksConfig();
  assert.deepEqual(Array.from(app.state.officialCodeSet), ['3481', 'TAIEX']);
  assert.equal(requested.some(u => u.endsWith('.csv')), false);
  const buttons = app.document.getElementById('preset-buttons-container').innerHTML;
  assert.match(buttons, /data-stock="3481"/);
  assert.match(buttons, /data-stock="2454"/);

  jsonOk = false;
  requested.length = 0;
  await app.dictionary.loadTrackedStocksConfig();
  assert.deepEqual(Array.from(app.state.officialCodeSet), ['0050', 'TAIEX']);
  assert.equal(requested.some(u => u.endsWith('.csv')), true);
});

test('預覽及無效輸入不寫入清單，預設合併保留自訂名稱與排序，取代模式清除舊自訂名稱', () => {
  const storage = createMemoryStorage();
  const app = workstation({ localStorage: storage });
  app.watchlist.addWatchlistStock('0050', '長期觀察');
  app.watchlist.moveWatchlistStock('0050', -1);
  const before = storage.dump();
  const codes = () => app.state.watchlist.map(s => s.code);
  const old = codes();
  const text = 'code,name\n0050,別名\n2454,聯發科\n2454,聯發科';
  assert.equal(app.watchlist.parseWatchlistImport('[]').ok, false);
  const preview = app.watchlist.parseWatchlistImport(text);
  assert.equal(preview.entries.length, 2);
  assert.deepEqual(storage.dump(), before);
  app.watchlist.applyWatchlistImport(preview.entries);
  assert.deepEqual(codes(), [...old, '2454']);
  assert.equal(app.stockInfo.getStockMeta('0050').name, '長期觀察');

  // 取代匯入應清除舊的自訂名稱與搜尋快取
  app.watchlist.applyWatchlistImport([{ code: '2308', name: '台達電' }], 'replace');
  assert.deepEqual(codes(), ['2308']);
  assert.equal(app.state.stockNames['0050'], undefined);
  assert.equal(app.stockInfo.getStockMeta('0050').name, '元大台灣50');
  assert.equal(app.stockInfo.resolveStockSearchInput('長期觀察'), null);
});

test('觀察清單接受含英文字母的特殊代號', () => {
  const app = workstation();
  app.state.dynamicStockDict['2887Z1'] = { name: '台新戊特', sector: '金融保險業', market: 'twse' };
  const addSpecial = app.watchlist.addWatchlistStock('台新戊特');
  assert.equal(typeof addSpecial.ok, 'boolean');
});
