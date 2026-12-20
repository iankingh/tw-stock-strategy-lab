import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MonthlyRecords } from '../../scripts/price-tracking-records.mjs';
import { onTimeForecast } from '../../scripts/daily-price-tracking.mjs';
import { livePerformance } from '../../scripts/live-performance.mjs';
import { version as forecastVersion } from '../../shared/forecast-model.js';
import { mockTracking, symbols, tempRecords } from '../fixtures/tracking.mjs';

beforeEach(mockTracking);

test('讀取舊中英文 CSV，新版更新保留價格、時間及既有昨收', async t => {
  const records = await tempRecords(t);
  const cn = '交易日,股票代號,預測收盤價,預測時間,實際收盤價,收盤價取得時間,策略版本';
  const en = 'trade_date,stock_id,forecast_close,forecast_at,history_through,previous_close,model_version,actual_close,actual_recorded_at,actual_source';
  await writeFile(join(records.directory, '2026-10.csv'), en + '\n2026-10-30,2330,41,2026-10-30T07:00:00+08:00,2026-10-29,40,v1,,,\n');
  await writeFile(join(records.directory, '2026-11.csv'), cn + '\n2026-11-02,2330,42,2026-11-02 07:00:00,,,v1\n');
  for (const date of ['2026-10-30', '2026-11-02']) await records.update(date, '2330', { actual_close: '43' });
  await records.save();
  const disk = new MonthlyRecords(records.directory);
  const old = await disk.get('2026-10-30', '2330');
  assert.deepEqual([old.forecast_close, old.forecast_at, old.previous_close, old.forecast_direction], [41, '2026-10-30 07:00:00', 40, null]);
  const recent = await disk.get('2026-11-02', '2330');
  assert.deepEqual([recent.forecast_close, recent.forecast_direction, recent.previous_close], [42, null, null]);
  assert.ok(onTimeForecast(recent, '2026-11-02'));
});

test('準時率包含全日缺席，價差與方向只計入已配對的實盤紀錄', async t => {
  const records = await tempRecords(t);
  const day = '2026-11-20';
  const row = { previous_close: '10', forecast_close: '10', forecast_direction: '漲', forecast_at: day + ' 07:00:00', model_version: forecastVersion };
  for (const stock of symbols) await records.update(day, stock, row);
  await records.update(day, '2330', { actual_close: '11' });
  await records.update('2026-11-23', '2312', { ...row, forecast_at: '2026-11-23 09:05:00' });
  const result = await livePerformance(records, day, '2026-11-24', symbols);
  assert.deepEqual([result.days, result.complete, result.timely], [3, 1, 6]);
  assert.deepEqual(result.versions.get(forecastVersion), {
    onTime: 6, scored: 1, abs: 1, pct: 10, normalized: 1, correct: 1, classified: 1
  });
});
