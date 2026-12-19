import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_TAIEX_CONFIG,
  DEFAULT_TRACKED_STOCKS,
  activeTrackedCodesForDate,
  normalizeStockCode,
  normalizeStockEntry,
  parseTrackedStocksConfig,
  parseTrackedStocksText,
  resolveTrackingConfig,
  serializeTrackedStocksCSV,
  serializeTrackedStocksJSON
} from '../shared/tracked-stocks.js';
import {
  BUILTIN_STOCK_NAMES,
  TWSE_OPENAPI_ENDPOINTS,
  parseFinMindStockInfo,
  parseStockNamesPayload,
  parseTwseCompanyInfo,
  parseTwseStockDayAll,
  resolveStockMeta,
  searchStockSuggestions
} from '../shared/stock-dict.js';
import { buildStockNamesPayload, syncStockNames } from '../scripts/sync-stock-names.mjs';
import { latestTPExPrices, loadTrackedStocksConfig, trackedStocksConfig } from '../scripts/price-tracking-market.mjs';
import tracking from './fixtures/tracking.json' with { type: 'json' };
import defaults from '../data/stock-defaults.json' with { type: 'json' };
import { trackingSymbols } from '../scripts/daily-price-tracking.mjs';
import { Journal, auditDay, recordedReason } from '../scripts/tracking-incidents.mjs';
import { MonthlyRecords } from '../scripts/price-tracking-records.mjs';
import { saveEdition } from '../scripts/published-paths.mjs';
import { pathCalendar } from '../shared/five-day.js';
import { livePerformance } from '../scripts/live-performance.mjs';

test('集中式 data/tracked-stocks.json 與 DEFAULT_TRACKED_STOCKS 對齊，且共用模組不含 node:fs', async () => {
  const trackedRaw = await readFile(new URL('../data/tracked-stocks.json', import.meta.url), 'utf8');
  const jsonData = JSON.parse(trackedRaw);
  assert.ok(Array.isArray(jsonData));
  for (const item of jsonData) {
    assert.deepEqual(Object.keys(item).sort(), ['code', 'name']);
    assert.equal(typeof item.code, 'string');
    assert.ok(item.code && item.code === normalizeStockCode(item.code) && item.code !== 'TAIEX');
    assert.ok(typeof item.name === 'string' && item.name.trim());
  }
  assert.equal(new Set(jsonData.map(item => item.code)).size, jsonData.length);
  assert.deepEqual(parseTrackedStocksText(trackedRaw), DEFAULT_TRACKED_STOCKS);
  assert.deepEqual(parseTrackedStocksText(serializeTrackedStocksCSV(jsonData)), DEFAULT_TRACKED_STOCKS);
  for (const [code, preset] of Object.entries(defaults)) {
    const entry = normalizeStockEntry(code);
    if (preset.enName) assert.equal(entry.enName, preset.enName);
    if (preset.basePrice != null) assert.equal(entry.basePrice, Number(preset.basePrice));
  }
  for (const item of trackedStocksConfig.stocks) {
    if (item.enabled) assert.ok(item.startDate, item.code + ' 缺少排程啟用日');
  }
  for (const item of trackedStocksConfig.retiredStocks) {
    const entry = normalizeStockEntry(item);
    assert.ok(entry.startDate && entry.endDate, entry.code + ' 缺少歷史追蹤期間');
  }
  assert.deepEqual(DEFAULT_TAIEX_CONFIG.startDate, '2026-11-27');

  for (const rel of ['../shared/tracked-stocks.js', '../shared/stock-dict.js']) {
    const src = await readFile(new URL(rel, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /node:fs|from\s+['"]fs/);
  }
});

test('停止追蹤的標的仍計入最後追蹤日的績效', async () => {
  const targets = date => trackingSymbols(date, tracking.taiex.startDate, tracking);
  assert.deepEqual(targets('2026-12-02'), ['2312', '2317', '2330', '2603', '3231', '3481', 'TAIEX']);
  assert.deepEqual(targets('2026-12-03'), ['2330', '3231', '3481', 'TAIEX']);
  const performance = await livePerformance({ get: async () => undefined }, '2026-12-02', '2026-12-03',
    date => activeTrackedCodesForDate(tracking, date, null));
  assert.equal(performance.expected, 9);
});

test('normalizeStockEntry 正規化代號、內建名稱補齊、啟用狀態與選填日期／價格', () => {
  assert.equal(normalizeStockCode(' 2330.tw '), '2330');
  assert.equal(normalizeStockCode('00679b.TWO'), '00679B');
  assert.equal(normalizeStockCode('taiex'), 'TAIEX');
  assert.equal(normalizeStockCode('bad-code!'), '');

  const mtk = normalizeStockEntry({ code: '2454.TW', startDate: '2026/12/01' });
  assert.equal(mtk.code, '2454');
  assert.equal(mtk.name, '聯發科');
  assert.ok(mtk.sector.includes('IC 設計'));
  assert.equal(mtk.startDate, '2026-12-01');
  assert.equal(mtk.enabled, true);
  assert.equal(mtk.basePrice, null);

  const bondEtf = normalizeStockEntry({
    股票代號: '00679b',
    產業分類: '長天期美債',
    啟用日: '2026-12-02',
    啟用: '停用',
    basePrice: '29.85'
  });
  assert.deepEqual(bondEtf, {
    code: '00679B',
    name: '元大美債20年',
    enName: '',
    sector: '長天期美債',
    startDate: '2026-12-02',
    enabled: false,
    basePrice: 29.85,
    peakPrice: null,
    dipPrice: null
  });

  assert.throws(() => normalizeStockEntry({ code: 'INVALID' }), /無效的股票代號/);
  assert.throws(() => normalizeStockEntry({ code: '2330', startDate: '2026-02-30' }), /無效的啟用日期/);
});

test('parseTrackedStocksText 支援 JSON 與中英文 CSV 雙向序列化無損往返', () => {
  const csvCn = [
    '\uFEFF股票代號,中文名稱,產業分類,啟用日,啟用',
    '2330,台積電,"晶圓代工, 權值核心",2026-11-26,是',
    '2454,聯發科,IC 設計龍頭,2026-12-01,true',
    '0050,,市值型 ETF,2026-12-05,否',
    'TAIEX,台灣加權指數,大盤,2026-11-27,true'
  ].join('\r\n');

  const parsedCn = parseTrackedStocksText(csvCn);
  assert.equal(parsedCn.length, 3);
  assert.equal(parsedCn[0].sector, '晶圓代工, 權值核心');
  assert.equal(parsedCn[1].name, '聯發科');
  assert.equal(parsedCn[2].code, '0050');
  assert.equal(parsedCn[2].name, '元大台灣50');
  assert.equal(parsedCn[2].enabled, false);

  const csvOut = serializeTrackedStocksCSV(parsedCn);
  assert.deepEqual(parseTrackedStocksText(csvOut), parsedCn);

  const jsonOut = serializeTrackedStocksJSON(parsedCn);
  assert.deepEqual(parseTrackedStocksText(jsonOut), parsedCn);
  assert.deepEqual(parseTrackedStocksText(JSON.stringify(parsedCn)), parsedCn);

  // 同代號重複匯入時自動去重並以最新設定覆蓋
  const deduped = parseTrackedStocksText('code,name,enabled\n2330,台積電舊名,true\n2330,台積電,false');
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].name, '台積電');
  assert.equal(deduped[0].enabled, false);

  assert.throws(() => parseTrackedStocksText('foo,bar\nabc,def'), /缺少股票代號/);
  assert.throws(() => parseTrackedStocksText('code,name\n2330,"未閉合引號'), /引號/);
});

test('activeTrackedCodesForDate、auditDay 與 livePerformance 遵守新增標的 startDate 不破壞歷史稽核', async t => {
  const customConfig = parseTrackedStocksConfig({
    taiex: { code: 'TAIEX', startDate: '2026-11-27', enabled: true },
    stocks: [
      ...[...tracking.stocks, ...tracking.retiredStocks].sort((a, b) => a.code.localeCompare(b.code)),
      { code: '2454', name: '聯發科', startDate: '2026-12-01', enabled: true },
      { code: '2609', name: '陽明', startDate: '2026-11-26', enabled: false }
    ]
  });

  // 2026-11-26：6 檔啟用，2454 尚未到啟用日，2609 停用，預設 TAIEX 尚未到 11-27
  assert.deepEqual(
    activeTrackedCodesForDate(customConfig, '2026-11-26'),
    ['2312', '2317', '2330', '2603', '3231', '3481']
  );
  // 2026-11-30：含 TAIEX 共 7 檔（不含 12-01 才啟用的 2454）
  assert.deepEqual(
    activeTrackedCodesForDate(customConfig, '2026-11-30'),
    ['2312', '2317', '2330', '2603', '3231', '3481', 'TAIEX']
  );
  // 2026-12-01：2454 正式納入排程與稽核
  assert.deepEqual(
    activeTrackedCodesForDate(customConfig, '2026-12-01'),
    ['2312', '2317', '2330', '2603', '3231', '3481', '2454', 'TAIEX']
  );
  assert.deepEqual(
    trackingSymbols('2026-11-30', '2026-11-26', customConfig),
    ['2312', '2317', '2330', '2603', '3231', '3481', 'TAIEX']
  );
  assert.deepEqual(
    trackingSymbols('2026-12-01', '2026-11-26', customConfig),
    ['2312', '2317', '2330', '2603', '3231', '3481', '2454', 'TAIEX']
  );

  // 驗證 auditDay：在新增 2454（startDate: 2026-12-01）後重查 2026-11-30 不會產生缺漏異常
  const dir = await mkdtemp(join(tmpdir(), 'tracked-audit-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const records = new MonthlyRecords(dir);
  const journal = new Journal(dir);
  const day = '2026-11-30';
  const crons = ['0 7', '20 7', '15 9', '0 17', '45 17'].map(cron => {
    const [m, h] = cron.split(' ');
    return {
      event: 'schedule',
      display_title: `排程 ${cron} * * *`,
      created_at: `${day}T${h.padStart(2, '0')}:${m.padStart(2, '0')}:02+08:00`,
      html_url: 'https://example.com/run/1'
    };
  });

  const targetsForDay = d => trackingSymbols(d, '2026-11-26', customConfig);
  for (const code of targetsForDay(day)) {
    await records.update(day, code, {
      forecast_close: '100',
      forecast_at: `${day} 07:05:00`,
      actual_close: '102',
      actual_recorded_at: `${day} 17:05:00`,
      model_version: 'workstation-ma20-v2',
      previous_close: '99',
      forecast_direction: '漲'
    });
  }
  const { previous, dates } = pathCalendar(day);
  /** @type {Record<string, unknown>} */
  const edition = {};
  for (const code of targetsForDay(day)) {
    edition[code] = {
      trade_date: day,
      stock_id: code,
      daily_model_version: 'workstation-ma20-v2',
      model_version: 'workstation-ma20-v2',
      history_through: previous,
      generated_at: `${day} 07:05:00`,
      direction: '漲',
      targets: dates.map(d => ({ date: d, method: 'scenario', close: 100 }))
    };
  }
  await saveEdition(records, day, edition);
  await auditDay(day, new Date(`${day}T18:10:00+08:00`), crons, records, journal, targetsForDay);
  assert.equal(journal.added.length, 0);

  // 驗證 livePerformance 支援依日期動態計算應到標的數（11/30 應計 6 檔，12/01 應計 7 檔）
  for (const code of activeTrackedCodesForDate(customConfig, '2026-12-01', null)) {
    if (code === '2454') continue; // 模擬 12/01 新股缺席 1 筆
    await records.update('2026-12-01', code, {
      forecast_close: '100',
      forecast_at: '2026-12-01 07:05:00',
      actual_close: '101',
      previous_close: '99',
      forecast_direction: '漲',
      model_version: 'workstation-ma20-v2'
    });
  }
  const perf = await livePerformance(records, '2026-11-30', '2026-12-01', d => activeTrackedCodesForDate(customConfig, d, null));
  assert.equal(perf.days, 2);
  assert.equal(perf.expected, 6 + 7);
  assert.equal(perf.timely, 6 + 6);
  assert.equal(perf.complete, 1);

  assert.equal(recordedReason('2026-12-01T09:15:10.000Z 缺漏標的：00679B、TAIEX。'), '缺漏標的：00679B、TAIEX。');
});

test('loadTrackedStocksConfig 支援 CSV 優先覆寫與缺檔保底退回預設清單', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'tracked-loader-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const missingJson = join(dir, 'none.json');
  const missingCsv = join(dir, 'none.csv');
  const fallback = await loadTrackedStocksConfig({ jsonFile: missingJson, csvFile: missingCsv });
  assert.deepEqual(fallback.stocks, DEFAULT_TRACKED_STOCKS);

  const customJson = join(dir, 'tracked-stocks.json');
  const customCsv = join(dir, 'tracked-stocks.csv');
  await writeFile(customJson, JSON.stringify({
    version: 1,
    taiex: { code: 'TAIEX', startDate: '2026-11-28', enabled: true },
    stocks: [{ code: '2330', name: '台積電', startDate: '2026-11-26', enabled: true }]
  }));
  await writeFile(customCsv, '股票代號,中文名稱,啟用日,啟用\n2454,聯發科,2026-12-01,true\n0050,元大台灣50,2026-12-01,true\n');

  const loaded = await loadTrackedStocksConfig({ jsonFile: customJson, csvFile: customCsv });
  assert.equal(loaded.taiex.startDate, '2026-11-28');
  assert.deepEqual(loaded.stocks.map(s => s.code), ['2454', '0050']);
});

test('stock-dict 涵蓋熱門權值與 ETF、FinMind 轉板去重、名稱合併與關鍵字搜尋', () => {
  for (const code of ['0050', '0056', '006208', '00878', '00919', '00929', '00940', '00679B', '00631L', '00632R', '00713', '2330', '2454', '2409']) {
    assert.equal(typeof BUILTIN_STOCK_NAMES[code], 'string');
    assert.ok(BUILTIN_STOCK_NAMES[code].length > 0);
  }

  // FinMind 轉板重複：優先最新 date，同日優先 twse/tpex 次之 emerging
  const finMindDict = parseFinMindStockInfo([
    { stock_id: '6446', stock_name: '藥華藥(興櫃)', industry_category: '生技醫療', type: 'emerging', date: '2024-01-01' },
    { stock_id: '6446', stock_name: '藥華藥', industry_category: '生技醫療業', type: 'tpex', date: '2024-01-01' },
    { stock_id: '6446', stock_name: '藥華藥新上市', industry_category: '生技醫療業', type: 'twse', date: '2026-05-01' },
    { stock_id: '6770', stock_name: '力積電興櫃', industry_category: '半導體業', type: 'emerging', date: '2021-12-06' },
    { stock_id: '6770', stock_name: '力積電', industry_category: '半導體業', type: 'twse', date: '2021-12-06' }
  ]);
  assert.deepEqual(finMindDict['6446'], { name: '藥華藥新上市', sector: '生技醫療業', market: 'twse' });
  assert.deepEqual(finMindDict['6770'], { name: '力積電', sector: '半導體業', market: 'twse' });

  // resolveStockMeta 合併優先序與 TAIEX / 未知代碼防退化
  assert.deepEqual(resolveStockMeta('TAIEX'), {
    code: 'TAIEX',
    name: '台灣加權指數',
    enName: 'TAIEX',
    sector: '大盤加權指數',
    market: 'twse',
    isKnown: true
  });

  const resolvedCustom = resolveStockMeta('2330', {
    customNames: { '2330': '台積電(自訂)' },
    presets: tracking.stocks,
    dynamicDict: finMindDict
  });
  assert.equal(resolvedCustom.name, '台積電(自訂)');
  assert.equal(resolvedCustom.enName, 'TSMC');
  assert.equal(resolvedCustom.isKnown, true);

  const resolvedDynamic = resolveStockMeta('8888', {
    dynamicDict: { '8888': { name: '測試新股', sector: '電子工業', market: 'twse' } }
  });
  assert.equal(resolvedDynamic.name, '測試新股');
  assert.equal(resolvedDynamic.sector, '電子工業');
  assert.equal(resolvedDynamic.isKnown, true);

  const unknown = resolveStockMeta('9999');
  assert.equal(unknown.code, '9999');
  assert.equal(unknown.name, '9999');
  assert.doesNotMatch(unknown.name, /^台股\s+/);
  assert.equal(unknown.isKnown, false);

  // searchStockSuggestions 支援中文股名、部分代號與複合輸入
  const byName = searchStockSuggestions('台積', { presets: tracking.stocks, limit: 5 });
  assert.equal(byName[0]?.code, '2330');
  assert.equal(byName[0]?.name, '台積電');

  const byExactName = searchStockSuggestions('友達', { limit: 3 });
  assert.equal(byExactName[0]?.code, '2409');

  const byEtf = searchStockSuggestions('0050', { limit: 3 });
  assert.equal(byEtf[0]?.code, '0050');
  assert.equal(byEtf[0]?.name, '元大台灣50');

  const byCombo = searchStockSuggestions('2409 友達', { limit: 3 });
  assert.equal(byCombo[0]?.code, '2409');
  assert.equal(searchStockSuggestions('   ').length, 0);
});

test('證交所 OpenAPI 解析器（parseTwseStockDayAll、parseTwseCompanyInfo）與 data/tw-stock-names.json 完整對齊', async t => {
  assert.equal(TWSE_OPENAPI_ENDPOINTS.stockDayAll, 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL');
  assert.equal(TWSE_OPENAPI_ENDPOINTS.companyInfo, 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L');
  assert.equal(TWSE_OPENAPI_ENDPOINTS.miIndex, 'https://openapi.twse.com.tw/v1/exchangeReport/MI_INDEX');
  assert.equal(TWSE_OPENAPI_ENDPOINTS.fmtqik, 'https://openapi.twse.com.tw/v1/exchangeReport/FMTQIK');

  const { dict, quotes } = parseTwseStockDayAll([
    {
      Date: '1151201',
      Code: '2330',
      Name: '台積電',
      TradeVolume: '32,456,789',
      OpeningPrice: '2,140.00',
      HighestPrice: '2,160.00',
      LowestPrice: '2,135.00',
      ClosingPrice: '2,155.00',
      Change: '+15.0000'
    },
    {
      Date: '115/12/01',
      Code: '0056',
      Name: '元大高股息',
      TradeVolume: '0',
      OpeningPrice: '--',
      HighestPrice: '--',
      LowestPrice: '--',
      ClosingPrice: '38.25',
      Change: 'X0.00'
    },
    null
  ]);

  assert.equal(dict['2330']?.name, '台積電');
  assert.equal(dict['2330']?.market, 'twse');
  assert.deepEqual(quotes['2330'], {
    code: '2330',
    name: '台積電',
    date: '2026-12-01',
    open: 2140,
    high: 2160,
    low: 2135,
    close: 2155,
    change: 15,
    volume: 32456789
  });
  assert.equal(quotes['0056']?.date, '2026-12-01');
  assert.equal(quotes['0056']?.close, 38.25);
  assert.equal(quotes['0056']?.open, null);
  assert.equal(quotes['0056']?.change, null);
  assert.equal(quotes['0056']?.volume, 0);
  assert.deepEqual(parseTwseStockDayAll(null), { dict: {}, quotes: {} });

  // 證交所 t187ap03_L 二碼產業代碼（24 -> 半導體業）轉換測試
  const companyDict = parseTwseCompanyInfo([
    { 公司代號: '2330', 公司簡稱: '台積電', 產業別: '24' },
    { 公司代號: '2881', 公司簡稱: '富邦金', 產業別: '17' }
  ]);
  assert.deepEqual(companyDict['2330'], { name: '台積電', sector: '半導體業', market: 'twse' });
  assert.deepEqual(companyDict['2881'], { name: '富邦金', sector: '金融保險業', market: 'twse' });

  // 驗證已產出的 data/tw-stock-names.json 結構與全市場覆蓋率
  const namesFileText = await readFile(new URL('../data/tw-stock-names.json', import.meta.url), 'utf8');
  const namesPayload = JSON.parse(namesFileText);
  assert.match(namesPayload.updatedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(typeof namesPayload.source, 'string');
  const parsedDict = parseStockNamesPayload(namesFileText);
  assert.ok(Object.keys(parsedDict).length >= 200);
  assert.equal(parsedDict['2330']?.name, '台積電');
  assert.equal(parsedDict['0050']?.name, '元大台灣50');
  assert.equal(parsedDict['00679B']?.name, '元大美債20年');
  assert.equal(parsedDict['00679B']?.market, 'tpex');
  assert.deepEqual(parseStockNamesPayload('invalid-json{'), {});

  // 驗證離線保底種子產出（--offline-seed）
  const dir = await mkdtemp(join(tmpdir(), 'stock-names-seed-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const tempOut = join(dir, 'tw-stock-names.json');
  const seeded = await syncStockNames({ outputPath: tempOut, offlineSeed: true });
  assert.equal(seeded.source, 'builtin-seed');
  assert.ok(Object.keys(seeded.stocks).length >= Object.keys(BUILTIN_STOCK_NAMES).length);
  const built = buildStockNamesPayload({
    stockDayAllRows: [{ Code: '9958', Name: '世紀鋼', ClosingPrice: '210.00', Date: '1151201' }],
    companyInfoRows: [{ 公司代號: '9958', 公司簡稱: '世紀鋼', 產業別: '10' }],
    updatedAt: '2026-12-01'
  });
  assert.deepEqual(built.stocks['9958'], { name: '世紀鋼', sector: '鋼鐵工業', market: 'twse' });
});

test('retiredStocks 保留防呆、中文缺漏日誌與上櫃 OpenAPI 收盤', async t => {
  // parseTrackedStocksConfig / serializeTrackedStocksJSON / resolveTrackingConfig 皆保留 retiredStocks
  const roundTripped = parseTrackedStocksConfig(JSON.parse(serializeTrackedStocksJSON(tracking)));
  assert.equal(roundTripped.retiredStocks?.length, 3);
  const withCsvOverride = resolveTrackingConfig(
    serializeTrackedStocksJSON(tracking),
    'code,name\n2330,台積電\n'
  );
  assert.equal(withCsvOverride.retiredStocks?.length, 3);

  // activeTrackedCodesForDate 傳入原始字串代號與 retiredStocks 混合時不拋錯
  const rawMixedConfig = {
    version: 1,
    taiex: { ...DEFAULT_TAIEX_CONFIG, startDate: '2026-11-26' },
    stocks: ['2330', { 股票代號: '3481' }],
    retiredStocks: [{ code: '2317', name: '鴻海', startDate: '2026-11-26', endDate: '2026-12-02', enabled: true }]
  };
  assert.deepEqual(activeTrackedCodesForDate(rawMixedConfig, '2026-12-02'), ['2317', '2330', '3481', 'TAIEX']);
  assert.deepEqual(activeTrackedCodesForDate(rawMixedConfig, '2026-12-03'), ['2330', '3481', 'TAIEX']);

  // recordedReason 支援含中文名稱的缺漏標的日誌格式
  assert.equal(
    recordedReason('2026-12-03T09:15:10.000Z 缺漏標的：2330 台積電、00679B 元大美債20年。'),
    '缺漏標的：2330 台積電、00679B 元大美債20年。'
  );

  // latestTPExPrices 正確解析櫃買 OpenAPI 民國日期與上櫃／債券 ETF 收盤價
  t.mock.method(globalThis, 'fetch', async () => Response.json([
    { Date: '1151203', SecuritiesCompanyCode: '00679B', CompanyName: '元大美債20年', Close: '29.85' },
    { Date: '1151203', SecuritiesCompanyCode: '6488', CompanyName: '環球晶', Close: '420.50' },
    { Date: '1151202', SecuritiesCompanyCode: '8069', CompanyName: '元太', Close: '280.00' }
  ]));
  const tpexQuotes = await latestTPExPrices('2026-12-03');
  assert.equal(tpexQuotes.get('00679B'), 29.85);
  assert.equal(tpexQuotes.get('6488'), 420.5);
  assert.equal(tpexQuotes.has('8069'), false);
});
