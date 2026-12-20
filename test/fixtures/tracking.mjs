import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MonthlyRecords } from '../../scripts/price-tracking-records.mjs';
import { trackedStocksConfig } from '../../scripts/price-tracking-market.mjs';
import { trackingSymbols } from '../../scripts/daily-price-tracking.mjs';
import tracking from './tracking.json' with { type: 'json' };

export const symbols = trackingSymbols('2026-11-26', null, tracking);

export function mockTracking(t) {
  for (const [key, value] of Object.entries(tracking)) t.mock.property(trackedStocksConfig, key, value);
}

export async function tempRecords(t) {
  const dir = await mkdtemp(join(tmpdir(), 'stock-tracking-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return new MonthlyRecords(dir);
}
