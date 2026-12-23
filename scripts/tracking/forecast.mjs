import { isQuoteDate } from '../../shared/trading-calendar.js';
import { isPremarketHour } from '../../shared/premarket.js';
import { barsThrough } from '../taiex.mjs';
import { firstPathDate, pathCalendar, matchesDaily } from '../../shared/five-day.js';
import { forecastGaps, readEdition, saveEdition } from '../published-paths.mjs';
import { direction } from '../../shared/daily-model.js';
import { defaultMAPeriod, forecastClosePath, version as forecastVersion } from '../../shared/forecast-model.js';
import { MonthlyRecords } from '../price-tracking-records.mjs';
import {
  finMindPrices,
  isTradingDate,
  previousTradingDate,
  shiftDate,
  taipeiClock,
  trackingLabel
} from '../price-tracking-market.mjs';
import { indexStart, recordsDirectory, summary, trackingSymbols } from './context.mjs';

async function forecastFor(stock, previous, persist, expected) {
  const index = stock === 'TAIEX';
  const series = index
    ? new Map((await barsThrough(previous, persist)).map(row => [row.date, row.close]))
    : await finMindPrices(stock, shiftDate(previous, -120), previous);
  // 依交易日曆取值，額外的休市日或較早的行情都不能補進視窗。
  // 五日發布啟用前的研究行情只要求最後 21 筆有效日 K 與昨收。
  const dates = expected ?? [...series.keys()].filter(day => isQuoteDate(day, previous)).sort().slice(-21);
  if (dates.length !== 21 || dates.at(-1) !== previous ||
      !dates.every(day => Number.isFinite(series.get(day)) && series.get(day) > 0)) {
    throw new Error(`needs 21 daily records through ${previous}`);
  }
  const closes = dates.map((date) => Number(series.get(date).toFixed(2)));
  const previousClose = closes.at(-1);
  const pathCloses = forecastClosePath(closes, 5, defaultMAPeriod);
  const forecastClose = pathCloses[0];
  return {
    forecast_close: forecastClose.toFixed(2), previous_close: previousClose.toFixed(2),
    forecast_direction: direction(forecastClose - previousClose), model_version: forecastVersion,
    path_closes: pathCloses, history_through: previous,
    complete_window: true, priceMethod: 'scenario'
  };
}

const FORECAST_CONCURRENCY = 3;

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const runWorker = async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      try {
        results[index] = { status: 'fulfilled', value: await worker(items[index], index) };
      } catch (reason) {
        results[index] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runWorker));
  return results;
}

export async function collectForecasts(date, targets, persist = true) {
  if (!targets.length) return [];
  const previous = await previousTradingDate(date);
  const expected = date >= firstPathDate ? [previous] : null;
  if (expected) {
    while (expected.length < 21) expected.unshift(await previousTradingDate(expected[0]));
  }
  const results = await mapWithConcurrency(targets, FORECAST_CONCURRENCY, symbol => forecastFor(symbol, previous, persist, expected));
  const forecasts = [];
  const errors = [];
  for (const [i, result] of results.entries()) {
    const stock = targets[i];
    if (result.status === 'fulfilled') forecasts.push([stock, result.value]);
    else errors.push(`- ${trackingLabel(stock)}（${stock === 'TAIEX' ? '證交所大盤日 K' : 'FinMind'}）：${result.reason.message}`);
  }
  if (errors.length) await summary(`${date} 盤前行情或預測計算失敗\n\n${errors.join('\n')}\n`);
  return forecasts;
}

export async function runForecast(records, date, started, collect = collectForecasts, clock = taipeiClock, start = indexStart) {
  const symbols = trackingSymbols(date, start);
  const edition = date >= firstPathDate ? await readEdition(records, date) : {};
  const gaps = await forecastGaps(records, date, symbols, edition);
  const targets = [...new Set([...gaps.daily, ...gaps.paths])];
  if (!targets.length) return summary(date + ' 所有適用的盤前預測已齊。');
  if (gaps.daily.length) await summary(date + ' 單日預測待補：' + gaps.daily.map(trackingLabel).join('、'));
  if (gaps.paths.length) await summary(date + ' 五日預估待補：' + gaps.paths.map(trackingLabel).join('、'));
  if (started.date !== date || !isPremarketHour(started.hour)) {
    throw new Error(`${date} 盤前工作於台灣時間 ${started.timestamp} 啟動，超出 06:00 至 09:00 前的寫入時段，本次未開始抓取行情。`);
  }
  const needsCollection = targets.filter(code => gaps.daily.includes(code) || !Object.hasOwn(edition, code));
  const forecasts = needsCollection.length ? await collect(date, needsCollection) : [];
  const pending = [];
  for (const [code, values] of forecasts) {
    if (!gaps.paths.includes(code) || Object.hasOwn(edition, code)) continue;
    try {
      const daily = gaps.daily.includes(code) ? values : await records.get(date, code);
      if (daily.model_version !== values.model_version || Number(daily.previous_close) !== Number(values.previous_close)) {
        throw new Error('重跑的輸入或模型版本與已發布單日紀錄不符');
      }
      const { dates, previous } = pathCalendar(date);
      if (!values.complete_window) throw new Error('缺少連續 21 個交易日收盤');
      if (values.history_through !== previous) throw new Error('行情截止日與交易日曆不符');
      const targets = [{ date, close: Number(daily.forecast_close), method: values.priceMethod }];
      for (let i = 1; i < 5; i++) {
        targets.push({ date: dates[i], close: values.path_closes[i], method: values.priceMethod });
      }
      pending.push({ stock_id: code, trade_date: date, history_through: previous,
        model_version: forecastVersion, daily_model_version: daily.model_version, direction: daily.forecast_direction, targets });
    } catch (error) {
      await summary(date + ' ' + trackingLabel(code) + ' 五日預估失敗：' + error.message);
    }
  }
  const recorded = clock();
  if (recorded.date !== date || !isPremarketHour(recorded.hour)) {
    throw new Error(`${date} 盤前預測於台灣時間 ${recorded.timestamp} 才完成，超出寫入時段，預測留白。`);
  }
  for (const [code, values] of forecasts) {
    if (gaps.daily.includes(code)) await records.update(date, code, { ...values, forecast_at: recorded.timestamp });
  }
  await records.save();
  let added = 0;
  for (const candidate of pending) {
    const path = { ...candidate, generated_at: recorded.timestamp };
    if (matchesDaily(path, await records.get(date, path.stock_id))) {
      edition[path.stock_id] = path;
      added++;
    }
  }
  // 發布檔已落盤但索引寫入曾失敗時，只修復索引。
  if (added || gaps.paths.some(code => Object.hasOwn(edition, code))) await saveEdition(records, date, edition);
  const remaining = await forecastGaps(records, date, symbols);
  await summary(`${date} 單日預測已齊 ${symbols.length - remaining.daily.length}/${symbols.length}。`);
  if (date >= firstPathDate) await summary(`五日預估已齊 ${symbols.length - remaining.paths.length}/${symbols.length}，逐檔核對五個目標日與第 1 天 CSV。`);
  const failures = [];
  if (remaining.daily.length) failures.push('盤前預測待補：' + remaining.daily.map(trackingLabel).join('、'));
  if (remaining.paths.length) failures.push('五日預估待補：' + remaining.paths.map(trackingLabel).join('、'));
  if (failures.length) throw new Error(date + ' ' + failures.join('。'));
}

export async function auditForecasts(date, now, start = indexStart) {
  let message;
  let failure;
  if (!await isTradingDate(date)) {
    message = '休市日，跳過檢查。';
  } else if (date === now.date && now.hour < 9) {
    message = '盤前預測仍可寫入，請於台灣時間 09:00 後檢查當日紀錄。';
    failure = message;
  } else {
    const records = new MonthlyRecords(recordsDirectory);
    const symbols = trackingSymbols(date, start);
    const gaps = await forecastGaps(records, date, symbols);
    message = `單日預測完成 ${symbols.length - gaps.daily.length}/${symbols.length}。`;
    if (date >= firstPathDate) message += ` 五日預估完成 ${symbols.length - gaps.paths.length}/${symbols.length}。`;
    const issues = [];
    if (gaps.daily.length) issues.push('單日缺漏標的：' + gaps.daily.map(trackingLabel).join('、'));
    if (gaps.paths.length) issues.push('五日缺漏標的：' + gaps.paths.map(trackingLabel).join('、'));
    if (issues.length) { failure = issues.join('。'); message += '\n\n' + failure; }
  }

  await summary(`## ${date} 盤前預測檢查\n\n${message}\n`);
  if (failure) throw new Error(failure);
}
