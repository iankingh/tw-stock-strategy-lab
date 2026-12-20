import { isPremarketHour, premarketStartHour } from '../../shared/premarket.js';
import { setTimeout as sleep } from 'node:timers/promises';
import { forecastGaps } from '../published-paths.mjs';
import { isTradingDate, previousTradingDate, shiftDate, taipeiClock } from '../price-tracking-market.mjs';
import { validDate } from '../../shared/trading-calendar.js';
import { indexStart, summary, trackingSymbols } from './context.mjs';
import { hasClose } from './close.mjs';

// 依 runner 實際啟動的台灣時間決定要等哪個交易時段。
export const closeStartHour = 17;
const standbyWindows = {
  forecast: { start: 3, target: premarketStartHour },
  retry: { start: 13, target: closeStartHour }
};

export async function standbyTask(now) {
  const slot = Object.entries(standbyWindows).find(([, { start, target }]) => now.hour >= start && now.hour < target);
  if (!slot || !await isTradingDate(now.date)) return null;
  const [mode] = slot;
  return { date: now.date, mode };
}

export async function waitForCollection(date, mode, clock = taipeiClock, delay = sleep) {
  const now = clock();
  if (!Object.hasOwn(standbyWindows, mode) || !validDate(date) || date > now.date ||
      (mode === 'forecast' && now.date !== date) || !await isTradingDate(date)) {
    throw new Error(`無法為 ${date} 待命：${now.timestamp}`);
  }
  const { start, target: targetHour } = standbyWindows[mode];
  if (date === now.date && now.hour < start) throw new Error(`尚未進入 ${date} 的待命時段`);
  const time = String(targetHour).padStart(2, '0') + ':00';
  const target = Date.parse(`${date}T${time}:00+08:00`);
  const remaining = target - Date.parse(now.iso);
  if (remaining > 0) {
    await summary(`台灣時間 ${now.timestamp} 開始待命，目標為 ${date} ${time}。`);
    await delay(remaining);
  }
  const wake = clock();
  if (Date.parse(wake.iso) < target || (mode === 'forecast' && wake.date !== date)) {
    throw new Error(`${date} 待命結束時間異常：${wake.timestamp}`);
  }
  await summary(`台灣時間 ${wake.timestamp} 結束待命，交由正式工作核對 ${date} 的${mode === 'forecast' ? '盤前預測' : '收盤行情'}。`);
}

export async function recoveryTask(records, now, start = indexStart, minCloseDate = '') {
  if (isPremarketHour(now.hour)) {
    if (!await isTradingDate(now.date)) return null;
    const { daily, paths } = await forecastGaps(records, now.date, trackingSymbols(now.date, start));
    const missing = [...new Set([...daily, ...paths])];
    return missing.length ? { mode: 'forecast', date: now.date, missing } : null;
  }
  const date = now.hour >= closeStartHour && await isTradingDate(now.date)
    ? now.date : await previousTradingDate(now.date);
  if (minCloseDate && date < minCloseDate) return null;
  const missing = [];
  for (const symbol of trackingSymbols(date, start)) {
    if (!hasClose(await records.get(date, symbol))) missing.push(symbol);
  }
  return missing.length ? { mode: 'retry', date, missing } : null;
}

// 排程延遲跨午夜時，各主排程仍屬於最近一次已到期的台灣排程。
const scheduleSlots = {
  '0 7 * * 1-5': '07:00', '20 7 * * 1-5': '07:20', '15 9 * * 1-5': '09:15',
  '0 17 * * 1-5': '17:00', '45 17 * * 1-5': '17:45',
  '0 7 * * *': '07:00', '20 7 * * *': '07:20', '15 9 * * *': '09:15',
  '0 17 * * *': '17:00', '45 17 * * *': '17:45'
};
export function closeScheduleDate(now, schedule) {
  const slot = scheduleSlots[schedule];
  return slot && now.timestamp.slice(11, 16) < slot ? shiftDate(now.date, -1) : now.date;
}
