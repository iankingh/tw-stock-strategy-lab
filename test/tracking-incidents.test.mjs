import { pathCalendar } from '../shared/five-day.js';
import { saveEdition } from '../scripts/published-paths.mjs';
import test, { beforeEach } from 'node:test';
import tracking from './fixtures/tracking.json' with { type: 'json' };
import { trackedStocksConfig } from '../scripts/price-tracking-market.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Journal, auditDay, auditFailure, recordedReason } from '../scripts/tracking-incidents.mjs';
import { trackingSymbols } from '../scripts/daily-price-tracking.mjs';
import { MonthlyRecords } from '../scripts/price-tracking-records.mjs';

beforeEach(t => {
  for (const [key, value] of Object.entries(tracking)) t.mock.property(trackedStocksConfig, key, value);
});

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'tracking-audit-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, records: new MonthlyRecords(dir), journal: new Journal(dir) };
}
const url = 'https://github.com/iankingh/tw-stock-strategy-lab/actions/runs/123';
const day = '2026-11-30';
const crons = ['0 7', '20 7', '15 9', '0 17', '45 17'];
function scheduled(cron, stamp, dow = '1-5') {
  return { event: 'schedule', display_title: `排程 ${cron} * * ${dow}`, created_at: stamp + '+08:00', html_url: url };
}
function onTimeRuns(dow = '1-5') {
  return crons.map(cron => {
    const [m, h] = cron.split(' ');
    return scheduled(cron, day + 'T' + h.padStart(2, '0') + ':' + m.padStart(2, '0') + ':02', dow);
  });
}

test('稽核忽略休市與寬限期，完整交易日不新增異常', async t => {
  const { records, journal } = await fixture(t);
  await auditDay('2026-11-28', new Date('2026-11-30T22:00:00+08:00'), [], records, journal);
  await auditDay(day, new Date(day + 'T07:14:59+08:00'), [], records, journal);
  assert.equal(journal.added.length, 0);
  for (const stock of trackingSymbols(day)) {
    await records.update(day, stock, { forecast_close: '1', forecast_at: day + ' 07:00:01', actual_close: '2',
      actual_recorded_at: day + ' 17:01:00', model_version: stock === 'TAIEX' ? 'taiex-v1-test' : 'daily-v2-test', previous_close: '1', forecast_direction: '漲' });
  }
  const { previous, dates } = pathCalendar(day);
  const edition = {};
  for (const stock of trackingSymbols(day)) {
    const row = await records.get(day, stock);
    edition[stock] = { trade_date: day, stock_id: stock, daily_model_version: row.model_version, model_version: 'five-day-test',
      history_through: previous, generated_at: row.forecast_at, direction: row.forecast_direction,
      targets: dates.map(date => ({ date, method: 'previous', close: row.forecast_close })) };
  }
  await saveEdition(records, day, edition);
  await auditDay(day, new Date(day + 'T18:00:00+08:00'), onTimeRuns(), records, journal);
  assert.equal(journal.added.length, 0);
});

test('主排程失聯、跨月晚到與補齊分列，手動成功不會掩蓋缺席，重查不重複', async t => {
  const { dir, records, journal } = await fixture(t);
  const runs = onTimeRuns().slice(0, 3);
  runs.push({ ...onTimeRuns()[3], event: 'workflow_dispatch' });
  await auditDay(day, new Date(day + 'T18:30:00+08:00'), runs, records, journal);
  assert.ok(journal.added.some(line => line.includes('17:00 收盤 | 查無排程紀錄')));
  assert.ok(journal.added.some(line => line.includes('期限內缺資料') && line.includes('2330 台積電') && line.includes('TAIEX 台灣加權指數')));
  await journal.save();
  for (const stock of trackingSymbols(day)) await records.update(day, stock, { actual_close: '2', actual_recorded_at: '2026-12-01 01:20:00' });
  const later = scheduled('0 17', '2026-12-01T01:19:30');
  const next = new Journal(dir);
  const reconcile = () => auditDay(day, new Date('2026-12-01T01:30:00+08:00'), [...runs, later], records, next);
  await reconcile();
  await reconcile();
  assert.equal(next.added.length, 2);
  assert.match(next.added.join('\n'), /延遲建立/);
  assert.match(next.added.join('\n'), /資料已齊/);
  await next.save();
  assert.match(await readFile(join(dir, '2026-11.md'), 'utf8'), /查無排程紀錄/);
});

test('盤前工作逾時後五日核對也失敗，月報保留最初的失敗原因', () => {
  const reason = '2026-12-11 盤前工作於台灣時間 2026-12-11 19:52:42 啟動，超出 06:00 至 09:00 前的寫入時段，本次未開始抓取行情。';
  const log = [
    'record\t取得並記錄價格\t2026-12-11T11:52:42.9143073Z 行情工作失敗：' + reason,
    'record\t核對已保存的五日預估與首日 CSV\t2026-12-11T11:52:43.0162637Z 行情工作失敗：單日缺漏：2330 台積電。五日缺漏：2330 台積電。'
  ].join('\n');
  assert.equal(recordedReason(log), reason);
});

test('僅備援待命取消時保留執行證據，重查不重複，也不影響缺漏稽核', async t => {
  const { records, journal } = await fixture(t);
  const run = { id: 123, updated_at: '2026-11-30T07:23:00Z', conclusion: 'cancelled',
    run_attempt: 1, html_url: url, name: '台股盤前與收盤備援', path: '.github/workflows/premarket-recovery.yml' };
  const jobs = () => [
    { name: 'check', conclusion: 'success' },
    { name: 'standby', conclusion: 'cancelled', steps: null },
    { name: 'record-after-standby', conclusion: 'skipped' }
  ];
  await auditFailure(run, journal, jobs);
  await auditFailure(run, journal, () => assert.fail('同一嘗試不應重查'));
  assert.equal(journal.added.length, 1);
  assert.match(journal.added[0], /\| 待命取消 \| 2026-11-30 15:23:00 \| standby、GitHub 狀態 cancelled，取消原因未確認/);
  assert.ok(journal.added[0].includes(url + '/attempts/1'));
  assert.equal(journal.newGaps, 0);
  await auditDay(day, new Date(day + 'T18:01:00+08:00'), onTimeRuns(), records, journal);
  assert.ok(journal.added.some(line => line.includes('收盤資料 | 期限內缺資料')));
  assert.ok(journal.newGaps > 0);
});

test('待命以外的取消、失敗步驟、逾時或已知錯誤不可降為待命提示', async t => {
  const { journal } = await fixture(t);
  const standby = { name: 'standby', conclusion: 'cancelled' };
  const run = { updated_at: '2026-11-30T07:23:00Z', conclusion: 'cancelled', html_url: url, name: '台股盤前與收盤備援' };
  for (const [overrides, jobs, reason] of [
    [{}, []],
    [{ path: '.github/workflows/daily-price-tracking.yml' }, [standby]],
    [{}, [{ name: 'record', conclusion: 'cancelled' }]],
    [{}, [standby, { name: 'recover', conclusion: 'failure' }]],
    [{}, [standby, { name: 'recover', conclusion: 'cancelled' }]],
    [{}, [{ ...standby, steps: [{ name: '等待', conclusion: 'failure' }] }]],
    [{ conclusion: 'timed_out' }, [{ ...standby, conclusion: 'timed_out' }]],
    [{}, [standby], '尚缺 1 筆收盤價']
  ]) {
    const attempt = { ...run, ...overrides, id: 200 + journal.added.length };
    await auditFailure(attempt, journal, () => jobs, () => reason);
    const line = journal.added.at(-1);
    assert.ok(line.includes('| ' + attempt.conclusion + ' |'));
    assert.ok(line.includes('run-' + attempt.id + '-1'));
    if (reason) assert.ok(line.includes(reason));
  }
});

test('每個失敗嘗試保留失敗步驟與原因，成功重跑不覆寫', async t => {
  const { journal } = await fixture(t);
  const run = { id: 123, updated_at: '2026-11-19T10:00:00Z', conclusion: 'failure', run_attempt: 1, html_url: url, name: '收盤' };
  const jobs = () => [{ name: 'record', conclusion: 'failure', steps: [{ name: '取得價格', conclusion: 'failure' }] }];
  const reason = () => recordedReason('other output\nrecord\t取得價格\t2026-11-19T10:00:00.123Z 行情工作失敗：尚缺 1 筆收盤價\n');
  await auditFailure(run, journal, jobs, reason);
  await auditFailure(run, journal, () => assert.fail());
  await auditFailure({ ...run, conclusion: 'success', run_attempt: 2 }, journal, jobs);
  assert.equal(journal.added.length, 1);
  assert.match(journal.added[0], /record \/ 取得價格、尚缺 1 筆收盤價/);
  assert.equal(recordedReason('2026-11-19T10:00:00Z other output'), '');
});

test('主排程延遲未出現但資料已齊時只記日誌不計入 newGaps，實際缺資料才計入 newGaps', async t => {
  const { records, journal } = await fixture(t);
  for (const stock of trackingSymbols(day)) {
    await records.update(day, stock, {
      forecast_close: '1', forecast_at: day + ' 06:10:00', actual_close: '2',
      actual_recorded_at: day + ' 17:20:00', model_version: 'workstation-ma20-v2',
      previous_close: '1', forecast_direction: '漲'
    });
  }
  const { previous, dates } = pathCalendar(day);
  const edition = {};
  for (const stock of trackingSymbols(day)) {
    const row = await records.get(day, stock);
    edition[stock] = {
      trade_date: day, stock_id: stock, daily_model_version: row.model_version, model_version: 'workstation-ma20-v2',
      history_through: previous, generated_at: row.forecast_at, direction: row.forecast_direction,
      targets: dates.map(date => ({ date, method: 'scenario', close: row.forecast_close }))
    };
  }
  await saveEdition(records, day, edition);

  // 所有主排程皆延遲未出現，但備援已準時補齊所有單日、五日與收盤資料
  await auditDay(day, new Date(day + 'T18:30:00+08:00'), [], records, journal);
  assert.ok(journal.added.some(line => line.includes('07:00 盤前預測 | 查無排程紀錄')));
  assert.ok(journal.added.some(line => line.includes('盤前預測 | 資料已齊')));
  assert.ok(journal.added.some(line => line.includes('收盤資料 | 資料已齊')));
  assert.equal(journal.newGaps, 0);

  // 若另一交易日實際缺少資料，newGaps 必須 > 0 以觸發工作失敗警示
  const missingFixture = await fixture(t);
  await auditDay(day, new Date(day + 'T18:30:00+08:00'), [], missingFixture.records, missingFixture.journal);
  assert.ok(missingFixture.journal.newGaps > 0);
  assert.ok(missingFixture.journal.added.some(line => line.includes('期限內缺資料')));
});

test('稽核過渡期同時相容舊版 * * * 與新版 * * 1-5 排程標題，不誤報缺漏', async t => {
  const { records, journal } = await fixture(t);
  for (const stock of trackingSymbols(day)) {
    await records.update(day, stock, {
      forecast_close: '1', forecast_at: day + ' 07:00:01', actual_close: '2',
      actual_recorded_at: day + ' 17:01:00', model_version: 'workstation-ma20-v2',
      previous_close: '1', forecast_direction: '漲'
    });
  }
  const { previous, dates } = pathCalendar(day);
  const edition = {};
  for (const stock of trackingSymbols(day)) {
    const row = await records.get(day, stock);
    edition[stock] = {
      trade_date: day, stock_id: stock, daily_model_version: row.model_version, model_version: 'workstation-ma20-v2',
      history_through: previous, generated_at: row.forecast_at, direction: row.forecast_direction,
      targets: dates.map(date => ({ date, method: 'scenario', close: row.forecast_close }))
    };
  }
  await saveEdition(records, day, edition);

  // 全舊版 * * * 與混用新舊排程標題皆應判定為準時完整，不產生異常紀錄
  await auditDay(day, new Date(day + 'T18:00:00+08:00'), onTimeRuns('*'), records, journal);
  assert.equal(journal.added.length, 0);

  const mixed = [...onTimeRuns('*').slice(0, 2), ...onTimeRuns('1-5').slice(2)];
  await auditDay(day, new Date(day + 'T18:00:00+08:00'), mixed, records, journal);
  assert.equal(journal.added.length, 0);
});
