import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BUILTIN_STOCK_NAMES,
  TWSE_OPENAPI_ENDPOINTS,
  parseFinMindStockInfo,
  parseStockNamesPayload,
  parseTwseCompanyInfo,
  parseTwseStockDayAll,
  resolveStockMeta,
  searchStockSuggestions
} from '../../shared/stock-dict.js';
import { buildStockNamesPayload, syncStockNames } from '../../scripts/sync-stock-names.mjs';
import tracking from '../fixtures/tracking.json' with { type: 'json' };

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
  const namesFileText = await readFile(new URL('../../data/tw-stock-names.json', import.meta.url), 'utf8');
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
