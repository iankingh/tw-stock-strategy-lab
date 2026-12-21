import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MonthlyRecords } from '../../scripts/price-tracking-records.mjs';
import { onTimeForecast, runForecast, recoveryTask } from '../../scripts/daily-price-tracking.mjs';
import { findPremarketRecord } from '../../shared/premarket.js';
import { taipeiClock } from '../../shared/trading-calendar.js';
import { readHistory } from '../../research/study.mjs';
import { defaultMAPeriod, forecastClosePath, version as forecastVersion } from '../../shared/forecast-model.js';
import { mockTracking, symbols, tempRecords } from '../fixtures/tracking.mjs';

beforeEach(mockTracking);

test('正式預測採用截至昨收的日 K，補跑不覆寫，逾時與資料不齊留空', async t => {
  const records = await tempRecords(t);
  const day = '2026-11-17';
  const clock = time => taipeiClock(new Date(`${day}T${time}+08:00`));
  const early = clock('06:27:24');
  const late = clock('09:00:00');
  const { rows: input } = await readHistory();
  let staleStock = '2312';
  let fetches = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    fetches++;
    assert.equal(url.searchParams.get('end_date'), '2026-11-16');
    const stock = url.searchParams.get('data_id');
    const data = input.filter(([date]) => date <= (stock === staleStock ? '2026-11-13' : '2026-11-16')).slice(-24)
      .map(row => ({ date: row[0], stock_id: stock, close: row[1 + symbols.indexOf(stock)] }));
    return Response.json({ msg: 'success', data });
  });
  await assert.rejects(runForecast(records, day, late), /09:00:00 啟動.*未開始抓取行情/);
  assert.equal(fetches, 0);
  await assert.rejects(runForecast(records, day, clock('08:59:59'), undefined, () => late), /09:00:00 才完成.*預測留白/);
  assert.equal(await records.get(day, '2330'), undefined);
  const file = join(records.directory, 'summary.md');
  const previousSummary = process.env.GITHUB_STEP_SUMMARY;
  process.env.GITHUB_STEP_SUMMARY = file;
  t.after(() => { if (previousSummary === undefined) delete process.env.GITHUB_STEP_SUMMARY; else process.env.GITHUB_STEP_SUMMARY = previousSummary; });
  await assert.rejects(runForecast(records, day, early, undefined, () => early), /盤前預測待補：2312 金寶$/);
  assert.match(await readFile(file, 'utf8'), /2312 金寶（FinMind）：needs 21 daily records through 2026-11-16/);
  const disk = new MonthlyRecords(records.directory);
  assert.equal(await disk.get(day, '2312'), undefined);
  const first = await disk.get(day, '2330');
  const expected2330Closes = input.filter(([date]) => date <= '2026-11-16').slice(-21).map(row => Number(row[1 + symbols.indexOf('2330')]));
  assert.equal(first.previous_close, 2215);
  assert.equal(first.forecast_close, forecastClosePath(expected2330Closes, 1, defaultMAPeriod)[0]);
  assert.equal(first.model_version, forecastVersion);
  assert.ok(onTimeForecast(first, day));
  assert.equal(onTimeForecast({ ...first, forecast_direction: '' }, day), false);
  staleStock = '';
  const beforeRetry = fetches;
  await runForecast(disk, day, clock('07:20:00'), undefined, () => clock('07:20:00'));
  assert.equal(fetches - beforeRetry, 1);
  assert.deepEqual(await new MonthlyRecords(records.directory).get(day, '2330'), first);
  assert.equal((await disk.get(day, '2312')).forecast_at, day + ' 07:20:00');
  const calls = fetches;
  await runForecast(disk, day, late);
  assert.equal(fetches, calls);
});

test('11 月 20 日備援、正式寫入與網頁讀取共用 06:00 含至 09:00 不含的界線', async t => {
  const day = '2026-11-20';
  const start = '2026-11-19';
  const all = [...symbols, 'TAIEX'];
  for (const [time, eligible] of [['05:59:59', false], ['06:00:00', true], ['06:27:24', true], ['08:59:59', true], ['09:00:00', false]]) {
    const records = await tempRecords(t);
    const now = taipeiClock(new Date(`${day}T${time}+08:00`));
    const task = await recoveryTask(records, now, start);
    assert.deepEqual(task, { mode: eligible ? 'forecast' : 'retry', date: eligible ? day : '2026-11-19', missing: all });
    const values = { previous_close: 100, forecast_close: 100, forecast_direction: '漲', model_version: 'daily-test' };
    const row = { ...values, trade_date: day, stock_id: '2330', forecast_at: now.timestamp };
    assert.equal(onTimeForecast(row, day), eligible);
    assert.deepEqual(findPremarketRecord([row], day, '2330'), eligible ? { price: 100, time, direction: '漲' } : null);
    const collect = t.mock.fn(async (_, targets) => targets.map(id => [id, {
      ...values, model_version: id === 'TAIEX' ? 'taiex-v1-test' : values.model_version
    }]));
    const attempt = runForecast(records, day, now, collect, () => now, start);
    if (eligible) {
      await attempt;
      assert.deepEqual(collect.mock.calls[0].arguments[1], all);
      assert.equal((await records.get(day, 'TAIEX')).forecast_at, now.timestamp);
      assert.equal(await recoveryTask(records, now, start), null);
    } else {
      await assert.rejects(attempt, /未開始抓取行情/);
      assert.equal(collect.mock.callCount(), 0);
      assert.equal(await records.get(day, 'TAIEX'), undefined);
    }
  }
});

test('完整交易日視窗排除休市日，缺一日不能用較早的行情填補', async t => {
  const { collectForecasts } = await import('../../scripts/tracking/forecast.mjs');
  const { shiftDate, isTradingDate } = await import('../../shared/trading-calendar.js');
  const data = [];
  const row = date => ({ date, stock_id: '2330', close: 100 });
  for (let date = '2026-11-01'; date < '2026-12-18'; date = shiftDate(date, 1)) {
    if (isTradingDate(date)) data.push(row(date));
  }
  t.mock.method(globalThis, 'fetch', async () => Response.json({ msg: 'success', data }));
  const run = () => collectForecasts('2026-12-18', ['2330'], false);
  const clean = await run();
  assert.equal(clean[0][1].forecast_direction, '漲');
  data.push({ ...row('2026-11-29'), close: 110 });
  assert.deepEqual(await run(), clean);
  data.splice(data.findIndex(r => r.date === '2026-12-09'), 1);
  assert.deepEqual(await run(), []);
});
