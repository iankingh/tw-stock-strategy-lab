import { scheduledMode } from './tracking/slots.mjs';
import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { firstPathDate } from '../shared/five-day.js';
import { onTimeForecast } from '../shared/premarket.js';
import { validDate } from '../shared/trading-calendar.js';
import { isTradingDate, previousTradingDate, taipeiClock, trackingLabel } from './price-tracking-market.mjs';
import { MonthlyRecords } from './price-tracking-records.mjs';
import { forecastGaps } from './published-paths.mjs';
import { indexStart, recordsDirectory, summary, trackingSymbols } from './tracking/context.mjs';
import { auditForecasts, collectForecasts, runForecast } from './tracking/forecast.mjs';
import { checkCloses, officialCloses, retryDates, runClose } from './tracking/close.mjs';
import { closeScheduleDate, closeStartHour, recoveryTask, standbyTask, waitForCollection } from './tracking/schedule.mjs';

export {
  onTimeForecast, validDate, trackingSymbols,
  runForecast, runClose, retryDates, checkCloses,
  closeScheduleDate, recoveryTask, standbyTask, waitForCollection
};

async function main(mode, requestedDate, option) {
  if (mode === 'scheduled') mode = scheduledMode(process.env.ACTION_SCHEDULE);
  if (mode === 'wait-for-premarket') return waitForCollection(requestedDate, 'forecast');
  if (mode === 'wait-for-collection') return waitForCollection(requestedDate, option);
  if (mode === 'check-recovery') {
    const now = taipeiClock();
    const records = new MonthlyRecords(recordsDirectory);
    await summary(`行情備援實際啟動時間（台灣）：${now.timestamp}`);
    const standby = await standbyTask(now);
    if (standby) {
      await summary(`${standby.date} 已安排${standby.mode === 'forecast' ? ' 06:00 盤前預測' : ' 17:00 收盤補抓'}。`);
      if (process.env.GITHUB_OUTPUT) {
        await appendFile(process.env.GITHUB_OUTPUT, `wait_date=${standby.date}\nwait_mode=${standby.mode}\n`);
        // 已啟動的舊版工作只認得盤前的 standby_date。
        if (standby.mode === 'forecast') await appendFile(process.env.GITHUB_OUTPUT, `standby_date=${standby.date}\n`);
      }
    }
    const task = await recoveryTask(records, now, indexStart, firstPathDate);
    if (!task) return summary(standby ? '上一個交易日的收盤價已齊。' : '無需補跑。');
    await summary(`${task.date} 缺${task.mode === 'forecast' ? '單日或五日盤前預測' : '收盤價'}：${task.missing.map(trackingLabel).join('、')}。`);
    if (process.env.GITHUB_OUTPUT) {
      await appendFile(process.env.GITHUB_OUTPUT, `trade_date=${task.date}\nmode=${task.mode}\n`);
    }
    return;
  }
  if (mode === 'check-paths') {
    if (!validDate(requestedDate) || requestedDate < firstPathDate || requestedDate > taipeiClock().date || !await isTradingDate(requestedDate)) throw new Error('無效的五日核對日期');
    const records = new MonthlyRecords(recordsDirectory);
    const targets = trackingSymbols(requestedDate);
    const gaps = await forecastGaps(records, requestedDate, targets);
    if (gaps.daily.length || gaps.paths.length) throw new Error(`單日缺漏：${gaps.daily.map(trackingLabel).join('、') || '無'}。五日缺漏：${gaps.paths.map(trackingLabel).join('、') || '無'}。`);
    await summary(`${requestedDate} 核對通過：${targets.length} 個標的、${targets.length * 5} 個目標價，第 1 天與正式 CSV 的價格、方向、版本一致。`);
    return;
  }
  if (!['forecast', 'close', 'retry', 'verify', 'audit', 'check-close'].includes(mode)) throw new Error('Use forecast, close, retry, check-close, verify or audit');
  const now = taipeiClock();
  const scheduledDate = closeScheduleDate(now, process.env.ACTION_SCHEDULE);
  const date = requestedDate || (mode === 'verify' ? await previousTradingDate(now.date) : scheduledDate);
  if (!validDate(date) || date > now.date) throw new Error(`Invalid trading date: ${date}`);
  if (mode === 'audit') return auditForecasts(date, now);
  if (mode === 'check-close') return checkCloses(new MonthlyRecords(recordsDirectory), await retryDates(date, !requestedDate || option === '--backlog'));
  if (mode === 'forecast') await summary(`盤前工作實際啟動時間（台灣）：${now.timestamp}，目標交易日 ${date}。`);
  if (mode === 'forecast' && requestedDate && date !== now.date) {
    throw new Error('Forecasts can only be recorded on their target trading date');
  }
  if (mode !== 'forecast' && date === now.date && now.hour < closeStartHour) {
    throw new Error('當日收盤價於台灣時間 17:00 後開放');
  }

  const isOpen = await isTradingDate(date);
  if (!isOpen && mode !== 'retry') {
    console.log(`${date}: market closed`);
    return;
  }
  if (mode === 'verify') {
    const targets = trackingSymbols(date, date);
    const forecasts = await collectForecasts(date, targets, false);
    const closes = await officialCloses(date, targets, date === now.date, false, false);
    if (forecasts.length !== targets.length || closes.length !== targets.length) {
      const missing = rows => targets.filter(code => !rows.some(([stock]) => stock === code)).map(trackingLabel).join('、') || '無';
      throw new Error(`${date} 行情驗證缺漏。預測輸入：${missing(forecasts)}。證交所收盤：${missing(closes)}。`);
    }
    console.log(`${date}: verified ${forecasts.length} forecasts and ${closes.length} dated TWSE closes; CSV not modified`);
    return;
  }

  const records = new MonthlyRecords(recordsDirectory);
  if (mode === 'forecast') {
    if (date >= firstPathDate && process.env.GITHUB_OUTPUT) {
      await appendFile(process.env.GITHUB_OUTPUT, `path_date=${date}\n`);
    }
    return runForecast(records, date, now);
  } else if (mode === 'close') {
    await runClose(records, date, now.date, date < now.date);
    await records.save();
    if (option === '--defer-check' && process.env.GITHUB_OUTPUT) {
      await appendFile(process.env.GITHUB_OUTPUT, `retry_date=${date}\nretry_scope=\n`);
      return;
    }
    return checkCloses(records, [{ date, pendingOnly: false }]);
  } else {
    const dates = await retryDates(date, !requestedDate);
    for (const target of dates) await runClose(records, target.date, now.date, true, target.pendingOnly);
    await records.save();
    if (option === '--defer-check' && process.env.GITHUB_OUTPUT) {
      await appendFile(process.env.GITHUB_OUTPUT, `retry_date=${date}\nretry_scope=${requestedDate ? '' : '--backlog'}\n`);
      return;
    }
    return checkCloses(records, dates);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(...process.argv.slice(2)).catch(async error => {
    await summary('行情工作失敗：' + error.message.replace(/\s+/g, ' ').slice(0, 400));
    process.exitCode = 1;
  });
}
