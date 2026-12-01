import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { taipeiClock } from '../shared/trading-calendar.js';
import {
  BUILTIN_STOCK_NAMES,
  TWSE_OPENAPI_ENDPOINTS,
  parseStockNamesPayload,
  parseTwseCompanyInfo,
  parseTwseStockDayAll,
  resolveStockMeta
} from '../shared/stock-dict.js';

export const TPEX_OPENAPI_ENDPOINTS = Object.freeze({
  dailyCloseQuotes: 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes',
  companyInfo: 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O'
});

const defaultOutputPath = fileURLToPath(new URL('../data/tw-stock-names.json', import.meta.url));

async function fetchJsonArray(url, timeoutMs = 20_000) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    throw new Error(`${new URL(url).hostname} HTTP ${response.status}`);
  }
  const data = await response.json();
  if (!Array.isArray(data)) {
    throw new Error(`${url} 未回傳 JSON 陣列`);
  }
  return data;
}

/**
 * 合併內建字典、既有靜態檔、證交所與櫃買中心 OpenAPI 資料，產出精簡排序後的 `tw-stock-names.json` 結構。
 */
export function buildStockNamesPayload({
  stockDayAllRows = [],
  companyInfoRows = [],
  tpexQuoteRows = [],
  tpexCompanyRows = [],
  existingPayload = null,
  updatedAt = taipeiClock().date,
  source = 'twse-openapi'
} = {}) {
  const merged = new Map();

  // 1. 先載入內建字典保底
  for (const code of Object.keys(BUILTIN_STOCK_NAMES)) {
    const meta = resolveStockMeta(code);
    merged.set(code, {
      name: meta.name,
      sector: meta.sector === '台股觀測標的' ? '' : meta.sector,
      market: meta.market || 'twse'
    });
  }

  // 2. 合併既有靜態檔（避免單次 API 部分缺漏洗掉舊紀錄）
  const existingDict = parseStockNamesPayload(existingPayload);
  for (const [code, info] of Object.entries(existingDict)) {
    const prev = merged.get(code);
    merged.set(code, {
      name: info.name || prev?.name || code,
      sector: info.sector || prev?.sector || '',
      market: info.market || prev?.market || 'twse'
    });
  }

  // 3. 合併櫃買中心上櫃基本資料與每日收盤行情（含債券 ETF）
  const tpexCompanyDict = parseTwseCompanyInfo(tpexCompanyRows, 'tpex');
  for (const [code, info] of Object.entries(tpexCompanyDict)) {
    const prev = merged.get(code);
    merged.set(code, {
      name: info.name || prev?.name || code,
      sector: info.sector || prev?.sector || '',
      market: 'tpex'
    });
  }

  const { dict: tpexQuoteDict } = parseTwseStockDayAll(tpexQuoteRows);
  for (const [code, info] of Object.entries(tpexQuoteDict)) {
    const prev = merged.get(code);
    merged.set(code, {
      name: info.name || prev?.name || code,
      sector: prev?.sector || info.sector || '',
      market: 'tpex'
    });
  }

  // 4. 合併證交所上市公司基本資料（補充精確產業別）與 STOCK_DAY_ALL（涵蓋普通股、ETF、TDR、特別股）
  const twseCompanyDict = parseTwseCompanyInfo(companyInfoRows, 'twse');
  for (const [code, info] of Object.entries(twseCompanyDict)) {
    const prev = merged.get(code);
    merged.set(code, {
      name: info.name || prev?.name || code,
      sector: info.sector || prev?.sector || '',
      market: 'twse'
    });
  }

  const { dict: twseDayDict } = parseTwseStockDayAll(stockDayAllRows);
  for (const [code, info] of Object.entries(twseDayDict)) {
    const prev = merged.get(code);
    merged.set(code, {
      name: info.name || prev?.name || code,
      sector: prev?.sector || info.sector || '',
      market: 'twse'
    });
  }

  const sortedCodes = [...merged.keys()].sort((a, b) => a.localeCompare(b));
  /** @type {Record<string, { name: string, sector: string, market: string }>} */
  const stocks = {};
  for (const code of sortedCodes) {
    const entry = merged.get(code);
    if (entry?.name) {
      stocks[code] = {
        name: entry.name,
        sector: entry.sector || (code.startsWith('00') ? 'ETF' : '台股觀測標的'),
        market: entry.market || 'twse'
      };
    }
  }

  return {
    updatedAt,
    source,
    stocks
  };
}

async function writeAtomicJson(targetPath, data) {
  await mkdir(dirname(targetPath), { recursive: true });
  const tempPath = `${targetPath}.tmp`;
  try {
    await writeFile(tempPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
    await rename(tempPath, targetPath);
  } finally {
    await rm(tempPath, { force: true });
  }
}

export async function syncStockNames({ outputPath = defaultOutputPath, offlineSeed = false } = {}) {
  const existingText = await readFile(outputPath, 'utf8').catch(err => {
    if (err && err.code === 'ENOENT') return '';
    throw err;
  });

  if (offlineSeed) {
    const payload = buildStockNamesPayload({
      existingPayload: existingText,
      updatedAt: taipeiClock().date,
      source: 'builtin-seed'
    });
    await writeAtomicJson(outputPath, payload);
    console.log(`已以離線內建字典產出 ${Object.keys(payload.stocks).length} 檔台股／ETF 中文名稱至 ${outputPath}`);
    return payload;
  }

  const [twseDayResult, twseCompanyResult, tpexQuoteResult, tpexCompanyResult] = await Promise.allSettled([
    fetchJsonArray(TWSE_OPENAPI_ENDPOINTS.stockDayAll),
    fetchJsonArray(TWSE_OPENAPI_ENDPOINTS.companyInfo),
    fetchJsonArray(TPEX_OPENAPI_ENDPOINTS.dailyCloseQuotes),
    fetchJsonArray(TPEX_OPENAPI_ENDPOINTS.companyInfo)
  ]);

  const stockDayAllRows = twseDayResult.status === 'fulfilled' ? twseDayResult.value : [];
  const companyInfoRows = twseCompanyResult.status === 'fulfilled' ? twseCompanyResult.value : [];
  const tpexQuoteRows = tpexQuoteResult.status === 'fulfilled' ? tpexQuoteResult.value : [];
  const tpexCompanyRows = tpexCompanyResult.status === 'fulfilled' ? tpexCompanyResult.value : [];

  if (!stockDayAllRows.length && !companyInfoRows.length) {
    const reason = twseDayResult.status === 'rejected' ? twseDayResult.reason?.message : '無有效回傳資料';
    throw new Error(`無法連網取得證交所 OpenAPI 股票清單（${reason}）`);
  }

  const payload = buildStockNamesPayload({
    stockDayAllRows,
    companyInfoRows,
    tpexQuoteRows,
    tpexCompanyRows,
    existingPayload: existingText,
    updatedAt: taipeiClock().date,
    source: 'twse-openapi'
  });

  await writeAtomicJson(outputPath, payload);
  console.log(
    `已同步全市場中文股名共 ${Object.keys(payload.stocks).length} 檔（上市行情 ${stockDayAllRows.length} 筆、上市基本資料 ${companyInfoRows.length} 筆、上櫃行情 ${tpexQuoteRows.length} 筆）。`
  );
  return payload;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const offlineSeed = process.argv.includes('--offline-seed');
  await syncStockNames({ offlineSeed });
}
