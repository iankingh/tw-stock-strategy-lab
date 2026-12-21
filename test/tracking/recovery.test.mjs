import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { MonthlyRecords } from '../../scripts/price-tracking-records.mjs';
import {
  runForecast,
  runClose,
  retryDates,
  checkCloses,
  closeScheduleDate,
  recoveryTask,
  standbyTask,
  waitForCollection
} from '../../scripts/daily-price-tracking.mjs';
import { taipeiClock } from '../../shared/trading-calendar.js';
import { version as forecastVersion } from '../../shared/forecast-model.js';
import { mockTracking, symbols, tempRecords } from '../fixtures/tracking.mjs';

beforeEach(mockTracking);

test('主排程（盤前、盤前稽核與晚間收盤）延遲跨午夜時對應原交易日與原月份', async t => {
  const clock = time => ({ date: '2026-12-01', timestamp: '2026-12-01 ' + time, hour: Number(time.slice(0, 2)) });
  for (const dow of ['1-5', '*']) {
    assert.equal(closeScheduleDate(clock('01:00:00'), `0 7 * * ${dow}`), '2026-11-30');
    assert.equal(closeScheduleDate(clock('06:59:59'), `0 7 * * ${dow}`), '2026-11-30');
    assert.equal(closeScheduleDate(clock('07:00:00'), `0 7 * * ${dow}`), '2026-12-01');
    assert.equal(closeScheduleDate(clock('07:19:59'), `20 7 * * ${dow}`), '2026-11-30');
    assert.equal(closeScheduleDate(clock('07:20:00'), `20 7 * * ${dow}`), '2026-12-01');
    assert.equal(closeScheduleDate(clock('00:15:00'), `15 9 * * ${dow}`), '2026-11-30');
    assert.equal(closeScheduleDate(clock('09:14:59'), `15 9 * * ${dow}`), '2026-11-30');
    assert.equal(closeScheduleDate(clock('09:15:00'), `15 9 * * ${dow}`), '2026-12-01');
    assert.equal(closeScheduleDate(clock('02:45:00'), `45 17 * * ${dow}`), '2026-11-30');
    assert.equal(closeScheduleDate(clock('17:00:00'), `0 17 * * ${dow}`), '2026-12-01');
    assert.equal(closeScheduleDate(clock('17:44:59'), `45 17 * * ${dow}`), '2026-11-30');
    assert.equal(closeScheduleDate(clock('17:45:00'), `45 17 * * ${dow}`), '2026-12-01');
  }
  assert.equal(closeScheduleDate(clock('07:00:00'), undefined), '2026-12-01');

  // 盤前排程延遲跨午夜至隔日凌晨：前日資料已齊時不失敗，前日實際缺漏時仍報錯
  const records = await tempRecords(t);
  const prevDay = '2026-11-20';
  const nextMorning = { date: '2026-11-21', timestamp: '2026-11-21 01:00:00', hour: 1 };
  const row = {
    previous_close: '10', forecast_close: '10.50', forecast_direction: '漲',
    forecast_at: prevDay + ' 06:10:00', model_version: forecastVersion
  };
  for (const stock of [...symbols, 'TAIEX']) await records.update(prevDay, stock, row);
  await runForecast(records, prevDay, nextMorning, () => assert.fail('資料已齊不應重抓'), () => nextMorning, '2026-11-19');

  const missingRecords = await tempRecords(t);
  await assert.rejects(
    runForecast(missingRecords, prevDay, nextMorning, () => assert.fail('逾時不應抓取'), () => nextMorning, '2026-11-19'),
    /超出 06:00 至 09:00 前的寫入時段/
  );
});

test('11 月 23 日 04:49:54 備援等到 06:00，即使下一輪排程 09:58 才到仍可交付', async t => {
  const date = '2026-11-23';
  const start = '2026-11-19';
  const at = (time, day = date) => taipeiClock(new Date(`${day}T${time}+08:00`));
  const records = await tempRecords(t);
  let now = at('04:49:54');
  assert.deepEqual(await standbyTask(now), { mode: 'forecast', date });
  assert.equal((await recoveryTask(records, now, start)).date, '2026-11-20');
  const delay = async ms => { assert.equal(ms, 4_206_000); now = at('06:00:00'); };
  await waitForCollection(date, 'forecast', () => now, delay);
  const task = await recoveryTask(records, now, start);
  assert.deepEqual(task, { mode: 'forecast', date, missing: [...symbols, 'TAIEX'] });
  await runForecast(records, date, now, async (_, targets) => targets.map(id => [id, {
    previous_close: 10, forecast_close: 10, forecast_direction: '漲',
    model_version: id === 'TAIEX' ? 'taiex-v1-test' : 'daily-test'
  }]), () => now, start);
  const saved = new MonthlyRecords(records.directory);
  for (const id of task.missing) assert.equal((await saved.get(date, id)).forecast_at, now.timestamp);
  await runForecast(saved, date, at('09:58:11'), () => assert.fail('已有七筆時不可重抓'), undefined, start);
});

test('休市不待命，盤前跨日醒來拒絕交接，重複待命在目標時間後不再等待', async () => {
  const date = '2026-12-24';
  const at = (day, time) => taipeiClock(new Date(day + 'T' + time + '+08:00'));
  const never = () => assert.fail('不應再等待');
  for (const [mode, start, end] of [['forecast', '03:43:00', '06:00:01'], ['retry', '13:23:00', '17:00:01']]) {
    const holiday = at('2026-12-25', start);
    assert.equal(await standbyTask(holiday), null);
    await assert.rejects(waitForCollection(holiday.date, mode, () => holiday, never), /無法為/);
    const first = await standbyTask(at(date, start));
    const next = await standbyTask(at(date, mode === 'forecast' ? '04:43:00' : '14:23:00'));
    assert.deepEqual(first, { date, mode });
    assert.deepEqual(next, first);
    await waitForCollection(next.date, next.mode, () => at(date, end), never);
  }
  let now = at(date, '03:00:00');
  await assert.rejects(waitForCollection(date, 'forecast', () => now, async () => {
    now = at('2026-12-25', '06:00:00');
  }), /待命結束時間異常/);
});

test('12 月延遲案例在備援啟動後待命，到正式時段才補跑', async () => {
  for (const [date, start, mode, target] of [
    ['2026-12-11', '03:55:33', 'forecast', '06:00:00'],
    ['2026-12-14', '03:17:49', 'forecast', '06:00:00'],
    ['2026-12-10', '13:15:35', 'retry', '17:00:00'],
    ['2026-12-14', '13:19:18', 'retry', '17:00:00']
  ]) {
    const at = time => Date.parse(`${date}T${time}+08:00`);
    let now = at(start);
    const clock = () => taipeiClock(new Date(now));
    assert.deepEqual(await standbyTask(clock()), { date, mode });
    await waitForCollection(date, mode, clock, async ms => { now += ms; });
    assert.equal(now, at(target));
    assert.equal(await standbyTask(clock()), null);
  }
});

test('清晨待命遵守交易日及三小時上限，晚起時仍由寫入工作檢查截止', async t => {
  const date = '2026-11-23';
  const at = (time, day = date) => taipeiClock(new Date(`${day}T${time}+08:00`));
  for (const time of ['02:59:59', '06:00:00', '09:58:11']) assert.equal(await standbyTask(at(time)), null);
  for (const time of ['03:00:00', '05:59:59']) assert.deepEqual(await standbyTask(at(time)), { mode: 'forecast', date });
  assert.equal(await standbyTask(at('04:49:54', '2026-11-22')), null);
  const never = () => assert.fail('此情境不可等待');
  await assert.rejects(waitForCollection(date, 'forecast', () => at('02:59:59'), never), /尚未進入/);
  await assert.rejects(waitForCollection(date, 'forecast', () => at('06:01:00', '2026-11-24'), never), /無法為/);
  const late = at('09:58:11');
  await waitForCollection(date, 'forecast', () => late, never);
  const records = await tempRecords(t);
  await assert.rejects(runForecast(records, date, late, never, undefined, '2026-11-19'), /未開始抓取行情/);
  assert.equal(await records.get(date, 'TAIEX'), undefined);
});

test('11 月 23 日 16:58:04 備援先查上個交易日，到 17:00 補齊當日七筆收盤', async t => {
  const date = '2026-11-23';
  const start = '2026-11-19';
  const at = time => taipeiClock(new Date(`${date}T${time}+08:00`));
  const records = await tempRecords(t);
  let now = at('16:58:04');
  const task = await standbyTask(now);
  assert.deepEqual(task, { mode: 'retry', date });
  assert.equal((await recoveryTask(records, now, start)).date, '2026-11-20');
  await waitForCollection(task.date, task.mode, () => now, async ms => {
    assert.equal(ms, 116_000);
    now = at('17:00:00');
  });
  const targets = [...symbols, 'TAIEX'];
  assert.deepEqual(await recoveryTask(records, now, start), { mode: 'retry', date, missing: targets });
  await runClose(records, task.date, now.date, true, false, async (day, missing) => {
    assert.equal(day, date);
    assert.deepEqual(missing, targets);
    return missing.map(id => [id, { actual_close: 100, actual_recorded_at: now.timestamp }]);
  }, start);
  await records.save();
  const disk = new MonthlyRecords(records.directory);
  await checkCloses(disk, await retryDates(date, false), start);
  for (const id of targets) {
    const row = await disk.get(date, id);
    assert.equal(row.actual_recorded_at, now.timestamp);
    assert.equal(row.forecast_close, null);
  }
  assert.equal(await recoveryTask(disk, now, start), null);
});

test('下午待命限於交易日的四小時內，跨月甦醒仍可補原交易日收盤', async () => {
  const date = '2026-11-30';
  const at = (time, day = date) => taipeiClock(new Date(`${day}T${time}+08:00`));
  const never = () => assert.fail('此情境不可等待');
  for (const time of ['13:00:00', '16:59:59']) assert.deepEqual(await standbyTask(at(time)), { mode: 'retry', date });
  for (const time of ['12:59:59', '17:00:00']) assert.equal(await standbyTask(at(time)), null);
  assert.equal(await standbyTask(at('16:58:04', '2026-11-29')), null);
  await assert.rejects(waitForCollection(date, 'retry', () => at('12:59:59'), never), /尚未進入/);
  await waitForCollection(date, 'retry', () => at('00:02:00', '2026-12-01'), never);
});

test('夜間排程延到盤前時只補當天缺檔，休市及全數完成均跳過', async t => {
  const records = await tempRecords(t);
  const date = '2026-11-19';
  const check = (hour, day = date) => recoveryTask(records, { date: day, hour }, date);
  assert.equal(await check(7, '2026-11-21'), null);
  assert.equal(await check(8, '2026-12-25'), null);
  assert.deepEqual((await check(7)).missing, [...symbols, 'TAIEX']);
  for (const stock of symbols) await records.update(date, stock, { forecast_close: 100, forecast_at: date + ' 07:00:00' });
  await records.update('2026-11-18', 'TAIEX', { forecast_close: '39000' });
  assert.deepEqual(await check(8), { mode: 'forecast', date, missing: ['TAIEX'] });
  await records.update(date, 'TAIEX', { forecast_close: 40194.91, previous_close: 40194.91, forecast_at: date + ' 07:10:00', forecast_direction: '漲', model_version: 'taiex-v1-test' });
  assert.equal(await check(8), null);
});

test('收盤備援從 17 時起檢查，跨月及休市追前一交易日，包含大盤且補齊後跳過', async t => {
  const records = await tempRecords(t);
  const date = '2026-11-30';
  const check = async (day, hour) => (await recoveryTask(records, { date: day, hour }, date))?.date ?? null;
  assert.equal(await check(date, 16), '2026-11-27');
  assert.equal(await check(date, 17), date);
  for (const stock of symbols) await records.update(date, stock, { actual_close: '100' });
  assert.equal(await check('2026-12-01', 0), date);
  await records.update(date, 'TAIEX', { actual_close: '0' });
  assert.equal(await check('2026-12-01', 5), date);
  await records.update(date, 'TAIEX', { actual_close: '39000' });
  assert.equal(await check('2026-12-01', 5), null);
  assert.equal(await check(date, 23), null);
  assert.equal(await check('2026-12-26', 18), '2026-12-24');
});

test('週間排程延遲至週末或週一時段前回推至週五，舊每日排程與手動日期不變', () => {
  const at = timestamp => taipeiClock(new Date(timestamp + '+08:00'));
  for (const stamp of ['2026-12-19T18:10:00', '2026-12-20T17:00:00', '2026-12-21T16:59:59']) {
    assert.equal(closeScheduleDate(at(stamp), '0 17 * * 1-5'), '2026-12-18');
  }
  assert.equal(closeScheduleDate(at('2026-12-21T17:00:00'), '0 17 * * 1-5'), '2026-12-21');
  assert.equal(closeScheduleDate(at('2026-12-21T01:00:00'), '0 17 * * *'), '2026-12-20');
  assert.equal(closeScheduleDate(at('2026-12-21T01:00:00')), '2026-12-21');
  assert.equal(closeScheduleDate(at('2026-12-26T18:00:00'), '0 17 * * 1-5'), '2026-12-25');
});
