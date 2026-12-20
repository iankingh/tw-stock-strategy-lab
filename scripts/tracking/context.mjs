import { appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { readStart } from '../taiex.mjs';
import { firstPathDate } from '../../shared/five-day.js';
import { activeTrackedCodesForDate } from '../../shared/tracked-stocks.js';
import { trackedStocksConfig } from '../price-tracking-market.mjs';

export const recordsDirectory = fileURLToPath(new URL('../../data/daily-price-tracking', import.meta.url));
const recordedIndexStart = await readStart();
export const indexStart = recordedIndexStart || trackedStocksConfig.taiex?.startDate || null;

export function trackingSymbols(date, start = indexStart, config = trackedStocksConfig) {
  const stockDate = date && date < firstPathDate ? firstPathDate : date;
  const effectiveTaiexStart = start && date >= start ? stockDate : null;
  return activeTrackedCodesForDate(config, stockDate, effectiveTaiexStart);
}

export async function summary(report) {
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report + '\n');
}
