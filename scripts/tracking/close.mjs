import { barsThrough } from '../taiex.mjs';
import {
  datedTWSEPrices,
  finMindPrices,
  historicalTWSEClose,
  isTradingDate,
  latestTPExPrices,
  latestTWSEPrices,
  shiftDate,
  taipeiClock,
  trackingLabel,
  trackingMarket
} from '../price-tracking-market.mjs';
import { indexStart, summary, trackingSymbols } from './context.mjs';

export async function officialCloses(date, targets, preferLatest, allowFinMind, persist = true) {
  const stocks = targets.filter(code => code !== 'TAIEX');
  const tpexStocks = stocks.filter(code => trackingMarket(code) === 'tpex');
  const twseStocks = stocks.filter(code => trackingMarket(code) !== 'tpex');
  const sourceErrors = [];
  let latest = new Map();
  if (preferLatest && twseStocks.length) {
    latest = await latestTWSEPrices(date).catch((error) => {
      sourceErrors.push(`- 證交所最新行情 OpenAPI：${error.message}`);
      return new Map();
    });
  }

  let tpexLatest = new Map();
  if (preferLatest && tpexStocks.length) {
    tpexLatest = await latestTPExPrices(date).catch((error) => {
      sourceErrors.push(`- 櫃買中心最新行情 OpenAPI：${error.message}`);
      return new Map();
    });
  }

  let daily = new Map();
  const missingTwse = twseStocks.filter(code => !latest.has(code));
  if (missingTwse.length) {
    try {
      daily = await datedTWSEPrices(date);
      const found = missingTwse.filter(code => daily.has(code));
      await summary(`${date} 證交所每日收盤行情取得 ${found.length}/${missingTwse.length} 檔個股。`);
    } catch (error) {
      await summary(`${date} 證交所每日收盤行情：${error.message}。轉查個股月報。`);
    }
  }
  const results = [];
  for (const stock of targets) {
    const isTpex = stock !== 'TAIEX' && trackingMarket(stock) === 'tpex';
    let close = isTpex ? tpexLatest.get(stock) : (latest.get(stock) ?? daily.get(stock));
    let source = isTpex ? 'TPEx' : 'TWSE';
    if (stock === 'TAIEX') {
      const bars = await barsThrough(date, persist).catch(error => {
        sourceErrors.push(`- ${trackingLabel(stock)} 證交所大盤月報：${error.message}`);
        return [];
      });
      close = bars.find(bar => bar.date === date)?.close;
    } else if (close === undefined && !isTpex) {
      close = await historicalTWSEClose(stock, date).catch((error) => {
        sourceErrors.push(`- ${trackingLabel(stock)} 證交所個股月報：${error.message}`);
        return undefined;
      });
    }
    if (stock !== 'TAIEX' && close === undefined && (allowFinMind || isTpex)) {
      source = 'FinMind';
      close = await finMindPrices(stock, date, date)
        .then((quotes) => quotes.get(date))
        .catch((error) => {
          sourceErrors.push(`- ${trackingLabel(stock)} FinMind：${error.message}`);
          return undefined;
        });
    }
    if (close === undefined) {
      sourceErrors.push(`- ${trackingLabel(stock)} 仍缺少指定交易日的收盤價。`);
      continue;
    }
    if (source === 'FinMind') console.log(`${date} ${stock} close collected from FinMind`);
    results.push([stock, {
      actual_close: close.toFixed(2), actual_recorded_at: taipeiClock().timestamp
    }]);
  }
  if (sourceErrors.length) await summary(`${date} 收盤來源查詢紀錄\n\n${sourceErrors.join('\n')}`);
  return results;
}

export function hasClose(row) {
  const price = Number(row?.actual_close);
  return Number.isFinite(price) && price > 0;
}

export async function runClose(records, date, today, allowFinMind, pendingOnly = false, collect = officialCloses, start = indexStart) {
  const missing = [];
  for (const stock of trackingSymbols(date, start)) {
    const row = await records.get(date, stock);
    if (hasClose(row) || (pendingOnly && !row)) continue;
    missing.push(stock);
    await records.update(date, stock, {});
  }
  const results = await collect(date, missing, date === today, allowFinMind);
  for (const [stock, values] of results) await records.update(date, stock, values);
  if (missing.length) console.log(`${date}: recorded ${results.length} closes, ${missing.length - results.length} pending`);
  return results.length;
}

export async function retryDates(date, includeBacklog) {
  const dates = [];
  if (await isTradingDate(date)) dates.push({ date, pendingOnly: false });
  if (includeBacklog) {
    for (let days = 1; days <= 7; days++) dates.push({ date: shiftDate(date, -days), pendingOnly: true });
  }
  return dates;
}

export async function checkCloses(records, dates, start = indexStart) {
  const missing = [];
  for (const { date, pendingOnly } of dates) {
    for (const stock of trackingSymbols(date, start)) {
      const row = await records.get(date, stock);
      if ((!pendingOnly || row) && !hasClose(row)) {
        missing.push(date + ' ' + trackingLabel(stock));
      }
    }
  }
  await summary(missing.length ? '收盤價待補：\n\n' + missing.map(key => '- ' + key).join('\n') : '收盤價檢查完成，無待補紀錄。');
  if (missing.length) throw new Error(`尚缺 ${missing.length} 筆收盤價`);
}
