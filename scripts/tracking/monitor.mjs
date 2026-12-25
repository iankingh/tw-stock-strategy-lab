import { pathToFileURL } from 'node:url';
import { isWeekday, shiftDate, taipeiClock } from '../../shared/trading-calendar.js';
import { isTradingDate, trackingLabel } from '../price-tracking-market.mjs';
import { MonthlyRecords } from '../price-tracking-records.mjs';
import { forecastGaps } from '../published-paths.mjs';
import { recordsDirectory, summary, trackingSymbols } from './context.mjs';
import { hasClose } from './close.mjs';

export function monitorSlot(now, schedule) {
  const time = now.timestamp.slice(11, 16);
  const morning = '30 8 * * 1-5';
  const evening = '30 17 * * 1-5';
  if (schedule && ![morning, evening].includes(schedule)) throw new Error('未知的監控時段');
  const forecast = schedule ? schedule === morning : time >= '08:30' && time < '17:30';
  const slot = forecast ? '08:30' : '17:30';
  let date = time < slot ? shiftDate(now.date, -1) : now.date;
  while (!isWeekday(date)) date = shiftDate(date, -1);
  return { date, forecast, slot };
}

export async function monitorGaps(records, { date, forecast }, symbols = trackingSymbols(date)) {
  if (forecast) {
    const { daily, paths } = await forecastGaps(records, date, symbols);
    return [...new Set([...daily, ...paths])];
  }
  const missing = [];
  for (const symbol of symbols) {
    const row = await records.get(date, symbol);
    if (!hasClose(row) || !row.actual_recorded_at) missing.push(symbol);
  }
  return missing;
}

async function main() {
  const now = taipeiClock();
  const target = monitorSlot(now, process.env.ACTION_SCHEDULE);
  const { date, forecast, slot } = target;
  await summary(`台灣時間 ${now.timestamp} 檢查 ${date} ${slot} 的${forecast ? '單日與五日預測' : '收盤價'}。`);
  if (!await isTradingDate(date)) return summary('休市，略過檢查。');
  const missing = await monitorGaps(new MonthlyRecords(recordsDirectory), target);
  if (!missing.length) return summary('檢查時資料已齊。實際準時狀態依月報核對。');
  await summary('缺漏標的：' + missing.map(trackingLabel).join('、') + '。');
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
