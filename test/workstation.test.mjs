import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { home, workstation } from './workstation/fixture.mjs';

const html = await readFile(home, 'utf8');
const entry = new URL('./assets/js/workstation.js', home);

test('首頁能載入工作站樣式、入口與共用模組', async t => {
  const styles = [...html.matchAll(/<link [^>]*href="(\.\/assets\/css\/[^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(styles, ['./assets/css/workstation.css', './assets/css/custom.css']);
  for (const path of styles) assert.ok((await readFile(new URL(path, home))).length > 0);
  assert.match(html, /<script type="module" src="\.\/assets\/js\/workstation\.js"/);

  const addEventListener = t.mock.fn();
  globalThis.window = { addEventListener };
  t.after(() => { delete globalThis.window; });
  await import(entry.href + '?startup');
  assert.ok(addEventListener.mock.calls.some(call => call.arguments[0] === 'DOMContentLoaded'));
});

test('同時建立的工作站不共用清單、圖層和行情', () => {
  const first = workstation();
  const second = workstation();
  first.watchlist.addWatchlistStock('0050', '自訂');
  first.state.filters.macd = false;
  first.state.liveCandlesMap.TAIEX = [{ close: 100 }];
  assert.equal(second.stockInfo.isInWatchlist('0050'), false);
  assert.equal(second.state.filters.macd, true);
  assert.deepEqual(second.state.liveCandlesMap, {});
});

test('啟動後自動查詢大盤與盤前紀錄，圖層按鈕可透過事件更新畫面', async t => {
  const requests = [];
  const app = workstation({
    fetch: async url => {
      requests.push(String(url));
      if (url === 'data/taiex.json') {
        return { ok: true, json: async () => [
          { date: '2026-11-17', open: 38000, high: 38500, low: 37600, close: 38400 }
        ] };
      }
      return { ok: false, status: 404 };
    }
  });
  const listener = t.mock.method(app.document, 'addEventListener');
  app.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(requests.includes('data/taiex.json'));
  assert.ok(requests.includes('data/daily-price-tracking/2026-11.csv'));
  assert.equal(app.state.chartData.find(bar => bar.isCurrent)?.close, 38400);
  const click = listener.mock.calls.find(call => call.arguments[0] === 'click').arguments[1];
  const button = app.document.getElementById('filter-btn-macd');
  button.dataset.filter = 'macd';
  click({ target: { closest: selector => selector === 'button' ? button : null } });
  assert.equal(app.state.filters.macd, false);
  assert.equal(button.getAttribute('aria-pressed'), 'false');
});
