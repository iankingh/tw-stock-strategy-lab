import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MonthlyRecords } from '../../scripts/price-tracking-records.mjs';
import { runClose, retryDates, checkCloses } from '../../scripts/daily-price-tracking.mjs';
import { datedTWSEPrices, latestTPExPrices } from '../../scripts/price-tracking-market.mjs';
import { mockTracking, symbols, tempRecords } from '../fixtures/tracking.mjs';

beforeEach(mockTracking);

test('補抓可跨月；部分收盤先落盤、列出缺漏；重跑只補缺值', async t => {
  const records = await tempRecords(t);
  const oldDate = '2026-10-30', today = '2026-11-02';
  await records.update(oldDate, '2330', { forecast_close: '100' });
  const dates = await retryDates(today, true);
  assert.deepEqual(await retryDates(today, false), [{ date: today, pendingOnly: false }]);
  const partial = async (date, stocks) => stocks.filter(s => s !== '2330').map(s => [s, { actual_close: '101' }]);
  for (const target of dates) await runClose(records, target.date, today, true, target.pendingOnly, partial);
  await records.save();
  const disk = new MonthlyRecords(records.directory);
  const file = join(records.directory, 'summary.md');
  t.mock.method(console, 'log', () => {});
  const previousSummary = process.env.GITHUB_STEP_SUMMARY;
  process.env.GITHUB_STEP_SUMMARY = file;
  t.after(() => { if (previousSummary === undefined) delete process.env.GITHUB_STEP_SUMMARY; else process.env.GITHUB_STEP_SUMMARY = previousSummary; });
  await assert.rejects(checkCloses(disk, dates), /2 筆/);
  const summary = await readFile(file, 'utf8');
  for (const date of [oldDate, today]) assert.ok(summary.includes(date + ' 2330'));
  assert.equal((await disk.get(today, '2317')).actual_close, 101);
  assert.equal(await disk.get(oldDate, '2317'), undefined);
  const remaining = [];
  const all = async (date, stocks) => stocks.map(stock => { remaining.push(stock); return [stock, { actual_close: '102' }]; });
  for (const target of dates) await runClose(disk, target.date, today, true, target.pendingOnly, all);
  await disk.save();
  assert.deepEqual(remaining, ['2330', '2330']);
  await checkCloses(new MonthlyRecords(disk.directory), dates);
  assert.equal((await disk.get(oldDate, '2330')).forecast_close, 100);
});

test('OpenAPI 落後一日，用同交易日收盤表補六檔，避免逐檔月報 HTTP 307', async t => {
  const records = await tempRecords(t);
  const date = '2026-11-23';
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url.pathname);
    if (url.pathname.endsWith('/STOCK_DAY_ALL')) {
      return Response.json([{ Code: '2330', Date: '1151120', ClosingPrice: '9' }]);
    }
    if (!url.pathname.endsWith('/MI_INDEX')) return new Response(null, { status: 307 });
    assert.equal(url.searchParams.get('date'), '20261123');
    return Response.json({ stat: 'OK', date: '20261123', tables: [
      { fields: ['指數', '收盤指數'], data: [] },
      { fields: ['收盤價', '證券代號'], data: symbols.map(stock => ['2,030.00', stock]) }
    ] });
  });
  await runClose(records, date, date, false);
  await records.save();
  assert.deepEqual(requests, ['/v1/exchangeReport/STOCK_DAY_ALL', '/rwd/zh/afterTrading/MI_INDEX']);
  const disk = new MonthlyRecords(records.directory);
  for (const stock of symbols) assert.equal((await disk.get(date, stock)).actual_close, 2030);
  await checkCloses(disk, await retryDates(date, false));
});

test('全市場收盤表拒收錯日、缺欄及無效價格，未報價的個股可由月報補足', async t => {
  const date = '2026-11-23';
  const fields = ['證券代號', '收盤價'];
  let report = { stat: 'OK', date: '20261120', tables: [{ fields, data: [['2312', '99']] }] };
  const months = [];
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.pathname.endsWith('/MI_INDEX')) return Response.json(report);
    months.push(url.searchParams.get('stockNo'));
    return Response.json({ stat: 'OK', fields: ['日期','收盤價'], data: [['115/11/23','21.20']] });
  });
  await assert.rejects(datedTWSEPrices(date), /2026-11-23/);
  report = { ...report, date: '20261123', tables: [] };
  await assert.rejects(datedTWSEPrices(date), /缺少/);
  report.tables = [{ fields, data: symbols.map(stock => [stock, stock === '2312' ? '--' : '40']) }];
  const records = await tempRecords(t);
  await runClose(records, date, '2026-11-24', false);
  assert.deepEqual(months, ['2312']);
  assert.equal((await records.get(date, '2312')).actual_close, 21.2);
  await checkCloses(records, await retryDates(date, false));
});

test('兩條證交所路徑均失敗時，摘要留存股票與 HTTP 錯誤，再補抓可用同日 FinMind', async t => {
  const records = await tempRecords(t);
  const date = '2026-11-23';
  for (const id of [...symbols, 'TAIEX'].filter(id => id !== '3481')) {
    await records.update(date, id, { actual_close: 100 });
  }
  const logs = [];
  t.mock.method(console, 'log', message => logs.push(message));
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.hostname === 'api.finmindtrade.com') {
      return Response.json({ msg: 'success', data: [{ date, stock_id: '3481', close: 30.25 }] });
    }
    return new Response(null, { status: 307 });
  });
  const dates = await retryDates(date, false);
  await runClose(records, date, '2026-11-24', false);
  await assert.rejects(checkCloses(records, dates), /尚缺 1 筆/);
  assert.match(logs.join('\n'), /3481 群創 證交所個股月報：.*HTTP 307/);
  await runClose(records, date, '2026-11-24', true);
  await records.save();
  const disk = new MonthlyRecords(records.directory);
  await checkCloses(disk, dates);
  assert.equal((await disk.get(date, '3481')).actual_close, 30.25);
});

test('櫃買 OpenAPI 依民國日期讀取上櫃與債券 ETF 收盤', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json([
    { Date: '1151203', SecuritiesCompanyCode: '00679B', CompanyName: '元大美債20年', Close: '29.85' },
    { Date: '1151203', SecuritiesCompanyCode: '6488', CompanyName: '環球晶', Close: '420.50' },
    { Date: '1151202', SecuritiesCompanyCode: '8069', CompanyName: '元太', Close: '280.00' }
  ]));
  const tpexQuotes = await latestTPExPrices('2026-12-03');
  assert.equal(tpexQuotes.get('00679B'), 29.85);
  assert.equal(tpexQuotes.get('6488'), 420.5);
  assert.equal(tpexQuotes.has('8069'), false);
});

test('上櫃股不查證交所專屬端點，非當日略過櫃買最新 OpenAPI 並由 FinMind 補齊', async t => {
  const { officialCloses } = await import('../../scripts/tracking/close.mjs');
  const urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(String(url));
    if (url.hostname === 'api.finmindtrade.com') {
      return Response.json({ msg: 'success', data: [{ date: '2026-11-23', stock_id: '00679B', close: 29.5 }] });
    }
    throw new Error('unexpected endpoint: ' + url);
  });
  const results = await officialCloses('2026-11-23', ['00679B'], false, false);
  assert.equal(results.length, 1);
  assert.equal(results[0][0], '00679B');
  assert.equal(results[0][1].actual_close, '29.50');
  assert.equal(urls.some(u => u.includes('twse.com.tw') || u.includes('tpex.org.tw')), false);
});
