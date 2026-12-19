import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { home, workstation, createMemoryStorage } from './fixture.mjs';

const html = await readFile(home, 'utf8');

test('首頁維持單一標題、字型預連線與無障礙提示', () => {
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.doesNotMatch(html, /@import\s+url\(/);
  assert.match(html, /rel="preconnect"\s+href="https:\/\/fonts\.googleapis\.com"/);
  assert.match(html, /id="toast-notification"[^>]*popover="manual"/);
  assert.match(html, /id="toast-notification"[^>]*role="status"/);
  assert.match(html, /id="toast-notification"[^>]*aria-live="polite"/);
});

test('行情切換後，較晚完成的備援請求不觸發重繪', async () => {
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
  Object.defineProperty(raceApp.document.getElementById('manual-price-details'), 'hidden', {
    set() { renderCount++; }
  });
  raceApp.state.selectedStockCode = '2330';
  const stalePromise = raceApp.market.fetchRealTaiwanStockData('2330');
  await twseRequested;
  // 模擬使用者快速切換至其他標的（quoteRequest 遞增）並已 hover 某根 K 線
  raceApp.state.quoteRequest++;
  raceApp.state.hoveredIndex = 7;
  const beforeResolveCount = renderCount;
  settleTwse();
  await stalePromise;
  assert.equal(renderCount, beforeResolveCount);
  assert.equal(raceApp.state.hoveredIndex, 7);
});

test('連續顯示提示時，清除上一個關閉計時器', () => {
  const timers = new Map();
  let nextTimerId = 1;
  let clearedTimers = [];
  const toastApp = workstation();
  toastApp.window.setTimeout = (fn) => {
    const id = nextTimerId++;
    timers.set(id, fn);
    return id;
  };
  toastApp.window.clearTimeout = (id) => {
    clearedTimers.push(id);
    timers.delete(id);
  };
  const toastEl = toastApp.document.getElementById('toast-notification');
  let popoverShown = 0;
  let popoverHidden = 0;
  toastEl.showPopover = () => { popoverShown++; };
  toastEl.hidePopover = () => { popoverHidden++; };
  toastApp.feedback.showToast('第一次');
  toastApp.feedback.showToast('第二次');
  assert.equal(popoverShown, 2);
  assert.deepEqual(clearedTimers, [1]);
  assert.equal(timers.size, 1);
  timers.get(2)();
  assert.equal(popoverHidden, 1);
});

test('清單關閉或正在編輯時保留內容，關閉後清除匯入預覽', () => {
  const wlApp = workstation();
  const modalEl = wlApp.document.getElementById('watchlist-modal');
  const listEl = wlApp.document.getElementById('watchlist-items-list');
  modalEl.hidden = true;
  listEl.innerHTML = 'KEEP_CLOSED';
  wlApp.watchlist.renderWatchlistModal();
  assert.equal(listEl.innerHTML, 'KEEP_CLOSED');

  modalEl.hidden = false;
  modalEl.open = true;
  const focusedInput = { tagName: 'INPUT' };
  wlApp.document.activeElement = focusedInput;
  listEl.contains = el => el === focusedInput;
  listEl.innerHTML = 'KEEP_EDITING';
  wlApp.watchlist.renderWatchlistModal();
  assert.equal(listEl.innerHTML, 'KEEP_EDITING');

  // 關閉後再按合併，舊的預覽不可寫入清單。
  const previewDialog = wlApp.document.getElementById('import-preview');
  let previewClosed = false;
  previewDialog.showModal = () => { previewDialog.open = true; };
  previewDialog.close = () => { previewClosed = true; previewDialog.open = false; };
  wlApp.document.getElementById('watchlist-import-textarea').value = 'code,name\n2454,聯發科';
  wlApp.watchlist.previewTextImport();
  assert.equal(previewDialog.open, true);
  wlApp.watchlist.closeWatchlistModal();
  assert.equal(previewClosed, true);
  const before = wlApp.state.watchlist;
  wlApp.watchlist.finishWatchlistImport('merge');
  assert.equal(wlApp.state.watchlist, before);
});

test('證交所快照不延長 FinMind 股名字典的快取期限', async () => {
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
  await dictApp.dictionary.loadTwseOpenApiSnapshot();
  await dictApp.dictionary.loadFinMindStockDict();
  assert.equal(finMindCalls, 1);
  assert.equal(dictApp.state.dynamicStockDict['6510'].name, '精測');
});

test('切換股票保留自訂名稱', () => {
  const selApp = workstation({ fetch: async () => ({ ok: false, status: 404 }) });
  selApp.controls.selectStock('2454');
  assert.equal('2454' in selApp.state.stockNames, false);
});

test('盤前資料背景更新時保留畫面上已有的預測', async () => {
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
  pmApp.state.selectedStockCode = '2330';
  await pmApp.premarket.loadPremarket('2330');
  assert.equal(pmApp.state.premarket.record.price, 1050);
  deferNextCsv = true;
  const silentPromise = pmApp.premarket.loadPremarket('2330', { silent: true });
  // 請求尚未回來前，既有 record 仍保留不被清空
  assert.equal(pmApp.state.premarket.record.price, 1050);
  assert.equal(pmApp.state.premarket.status, 'ready');
  settleSilentCsv();
  await silentPromise;
  assert.equal(pmApp.state.premarket.actualClose, 1060);
});

test('快照日期、指數價格軸寬度與月報狀態顏色符合預期', () => {
  const miscApp = workstation();
  assert.equal(miscApp.market.buildCandleFromTwseQuote({ close: 100 }, '2026-11-17'), null);
  assert.equal(miscApp.market.buildCandleFromTwseQuote({ close: 100, date: '2026-11-20' }, '2026-11-17'), null);

  const bars = miscApp.chart(Array.from({ length: 25 }, (_, i) => 38000 + i * 20), 20);
  miscApp.state.selectedStockCode = 'TAIEX';
  miscApp.state.chartData = bars;
  miscApp.state.currentBarIndex = 24;
  miscApp.chartView.renderMainChartSVG();
  assert.match(miscApp.document.getElementById('main-strategy-svg').innerHTML, /width="72" height="20" rx="4" fill="#f59e0b"/);

  miscApp.state.incidents.status = 'ready';
  miscApp.state.incidents.month = '2026-11';
  miscApp.state.incidents.rows = [['2026-11-17', '盤前預測', '已查到工作', '07:00', '正常']];
  miscApp.incidents.renderIncidentsModal();
  const incHtml = miscApp.document.getElementById('incidents-table-container').innerHTML;
  assert.match(incHtml, /bg-emerald-500\/15[^>]*>已查到工作</);
  assert.doesNotMatch(incHtml, /bg-rose-500\/15[^>]*>已查到工作</);
});
