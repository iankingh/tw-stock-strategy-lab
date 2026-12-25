import test from 'node:test';
import assert from 'node:assert/strict';
import { monitorSlot, monitorGaps } from '../../scripts/tracking/monitor.mjs';

test('預警依台灣時間切換，延遲跨週仍對應原時段', () => {
  const now = time => ({ date: '2026-11-30', timestamp: '2026-11-30 ' + time });
  assert.equal(monitorSlot(now('08:29:59')).date, '2026-11-27');
  assert.equal(monitorSlot(now('08:30:00')).forecast, true);
  assert.equal(monitorSlot(now('17:29:59')).forecast, true);
  assert.equal(monitorSlot(now('17:30:00')).forecast, false);
  assert.equal(monitorSlot(now('04:00:00'), '30 17 * * 1-5').date, '2026-11-27');
  assert.equal(monitorSlot(now('19:00:00'), '30 8 * * 1-5').forecast, true);
});

test('收盤缺價或時間時預警，補齊後唯讀重查通過', async () => {
  const slot = { date: '2026-11-30', forecast: false };
  const rows = { A: { actual_close: '17' }, B: { actual_close: '20', actual_recorded_at: '2026-11-30 17:01:00' } };
  const records = { get: async (date, code) => rows[code] };
  assert.deepEqual(await monitorGaps(records, slot, ['A', 'B', 'C']), ['A', 'C']);
  rows.A.actual_recorded_at = '2026-11-30 18:05:00';
  assert.deepEqual(await monitorGaps(records, slot, ['A', 'B']), []);
});

test('單日和五日均缺少時只列一次', async () => {
  const records = { directory: 'test/fixtures/empty-monitor', get: async () => undefined };
  assert.deepEqual(await monitorGaps(records, { date: '2026-11-30', forecast: true }, ['A']), ['A']);
});
