import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_TAIEX_CONFIG,
  activeTrackedCodesForDate,
  parseTrackedStocksConfig,
  resolveTrackingConfig,
  serializeTrackedStocksJSON
} from '../../shared/tracked-stocks.js';
import tracking from '../fixtures/tracking.json' with { type: 'json' };
import { trackingSymbols } from '../../scripts/daily-price-tracking.mjs';
import { Journal, auditDay, recordedReason } from '../../scripts/tracking-incidents.mjs';
import { MonthlyRecords } from '../../scripts/price-tracking-records.mjs';
import { saveEdition } from '../../scripts/published-paths.mjs';
import { pathCalendar } from '../../shared/five-day.js';
import { livePerformance } from '../../scripts/live-performance.mjs';

test('停止追蹤的標的仍計入最後追蹤日的績效', async () => {
  const targets = date => trackingSymbols(date, tracking.taiex.startDate, tracking);
  assert.deepEqual(targets('2026-12-02'), ['2312', '2317', '2330', '2603', '3231', '3481', 'TAIEX']);
  assert.deepEqual(targets('2026-12-03'), ['2330', '3231', '3481', 'TAIEX']);
  const performance = await livePerformance({ get: async () => undefined }, '2026-12-02', '2026-12-03',
    date => activeTrackedCodesForDate(tracking, date, null));
  assert.equal(performance.expected, 9);
});

test('activeTrackedCodesForDate、auditDay 與 livePerformance 遵守新增標的 startDate 不破壞歷史稽核', async t => {
  const customConfig = parseTrackedStocksConfig({
    taiex: { code: 'TAIEX', startDate: '2026-11-27', enabled: true },
    stocks: [
      ...[...tracking.stocks, ...tracking.retiredStocks].sort((a, b) => a.code.localeCompare(b.code)),
      { code: '2454', name: '聯發科', startDate: '2026-12-01', enabled: true },
      { code: '2609', name: '陽明', startDate: '2026-11-26', enabled: false }
    ]
  });

  // 2026-11-26：6 檔啟用，2454 尚未到啟用日，2609 停用，預設 TAIEX 尚未到 11-27
  assert.deepEqual(
    activeTrackedCodesForDate(customConfig, '2026-11-26'),
    ['2312', '2317', '2330', '2603', '3231', '3481']
  );
  // 2026-11-30：含 TAIEX 共 7 檔（不含 12-01 才啟用的 2454）
  assert.deepEqual(
    activeTrackedCodesForDate(customConfig, '2026-11-30'),
    ['2312', '2317', '2330', '2603', '3231', '3481', 'TAIEX']
  );
  // 2026-12-01：2454 正式納入排程與稽核
  assert.deepEqual(
    activeTrackedCodesForDate(customConfig, '2026-12-01'),
    ['2312', '2317', '2330', '2603', '3231', '3481', '2454', 'TAIEX']
  );
  assert.deepEqual(
    trackingSymbols('2026-11-30', '2026-11-26', customConfig),
    ['2312', '2317', '2330', '2603', '3231', '3481', 'TAIEX']
  );
  assert.deepEqual(
    trackingSymbols('2026-12-01', '2026-11-26', customConfig),
    ['2312', '2317', '2330', '2603', '3231', '3481', '2454', 'TAIEX']
  );

  // 驗證 auditDay：在新增 2454（startDate: 2026-12-01）後重查 2026-11-30 不會產生缺漏異常
  const dir = await mkdtemp(join(tmpdir(), 'tracked-audit-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const records = new MonthlyRecords(dir);
  const journal = new Journal(dir);
  const day = '2026-11-30';
  const crons = ['0 7', '20 7', '15 9', '0 17', '45 17'].map(cron => {
    const [m, h] = cron.split(' ');
    return {
      event: 'schedule',
      display_title: `排程 ${cron} * * *`,
      created_at: `${day}T${h.padStart(2, '0')}:${m.padStart(2, '0')}:02+08:00`,
      html_url: 'https://example.com/run/1'
    };
  });

  const targetsForDay = d => trackingSymbols(d, '2026-11-26', customConfig);
  for (const code of targetsForDay(day)) {
    await records.update(day, code, {
      forecast_close: '100',
      forecast_at: `${day} 07:05:00`,
      actual_close: '102',
      actual_recorded_at: `${day} 17:05:00`,
      model_version: 'workstation-ma20-v2',
      previous_close: '99',
      forecast_direction: '漲'
    });
  }
  const { previous, dates } = pathCalendar(day);
  /** @type {Record<string, unknown>} */
  const edition = {};
  for (const code of targetsForDay(day)) {
    edition[code] = {
      trade_date: day,
      stock_id: code,
      daily_model_version: 'workstation-ma20-v2',
      model_version: 'workstation-ma20-v2',
      history_through: previous,
      generated_at: `${day} 07:05:00`,
      direction: '漲',
      targets: dates.map(d => ({ date: d, method: 'scenario', close: 100 }))
    };
  }
  await saveEdition(records, day, edition);
  await auditDay(day, new Date(`${day}T18:10:00+08:00`), crons, records, journal, targetsForDay);
  assert.equal(journal.added.length, 0);

  // 驗證 livePerformance 支援依日期動態計算應到標的數（11/30 應計 6 檔，12/01 應計 7 檔）
  for (const code of activeTrackedCodesForDate(customConfig, '2026-12-01', null)) {
    if (code === '2454') continue; // 模擬 12/01 新股缺席 1 筆
    await records.update('2026-12-01', code, {
      forecast_close: '100',
      forecast_at: '2026-12-01 07:05:00',
      actual_close: '101',
      previous_close: '99',
      forecast_direction: '漲',
      model_version: 'workstation-ma20-v2'
    });
  }
  const perf = await livePerformance(records, '2026-11-30', '2026-12-01', d => activeTrackedCodesForDate(customConfig, d, null));
  assert.equal(perf.days, 2);
  assert.equal(perf.expected, 6 + 7);
  assert.equal(perf.timely, 6 + 6);
  assert.equal(perf.complete, 1);

  assert.equal(recordedReason('2026-12-01T09:15:10.000Z 缺漏標的：00679B、TAIEX。'), '缺漏標的：00679B、TAIEX。');
});

test('匯入追蹤清單時保留已停止追蹤的標的和生效區間', () => {
  // parseTrackedStocksConfig / serializeTrackedStocksJSON / resolveTrackingConfig 皆保留 retiredStocks
  const roundTripped = parseTrackedStocksConfig(JSON.parse(serializeTrackedStocksJSON(tracking)));
  assert.equal(roundTripped.retiredStocks?.length, 3);
  const withCsvOverride = resolveTrackingConfig(
    serializeTrackedStocksJSON(tracking),
    'code,name\n2330,台積電\n'
  );
  assert.equal(withCsvOverride.retiredStocks?.length, 3);

  // activeTrackedCodesForDate 傳入原始字串代號與 retiredStocks 混合時不拋錯
  const rawMixedConfig = {
    version: 1,
    taiex: { ...DEFAULT_TAIEX_CONFIG, startDate: '2026-11-26' },
    stocks: ['2330', { 股票代號: '3481' }],
    retiredStocks: [{ code: '2317', name: '鴻海', startDate: '2026-11-26', endDate: '2026-12-02', enabled: true }]
  };
  assert.deepEqual(activeTrackedCodesForDate(rawMixedConfig, '2026-12-02'), ['2317', '2330', '3481', 'TAIEX']);
  assert.deepEqual(activeTrackedCodesForDate(rawMixedConfig, '2026-12-03'), ['2330', '3481', 'TAIEX']);
});
