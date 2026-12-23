import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_TAIEX_CONFIG,
  DEFAULT_TRACKED_STOCKS,
  normalizeStockCode,
  normalizeStockEntry,
  parseTrackedStocksConfig,
  parseTrackedStocksText,
  serializeTrackedStocksCSV,
  serializeTrackedStocksJSON
} from '../../shared/tracked-stocks.js';
import { loadTrackedStocksConfig, trackedStocksConfig } from '../../scripts/price-tracking-market.mjs';
import defaults from '../../data/stock-defaults.json' with { type: 'json' };

test('集中式 data/tracked-stocks.json 與 DEFAULT_TRACKED_STOCKS 對齊，且共用模組不含 node:fs', async () => {
  const trackedRaw = await readFile(new URL('../../data/tracked-stocks.json', import.meta.url), 'utf8');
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

  const files = ['tracked-stocks.js', 'stock-dict.js'];
  for (const name of await readdir(new URL('../../shared/stocks/', import.meta.url))) {
    if (name.endsWith('.js')) files.push('stocks/' + name);
  }
  for (const file of files) {
    const rel = '../../shared/' + file;
    const src = await readFile(new URL(rel, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /node:fs|from\s+['"]fs/);
  }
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

test('無表頭 CSV 與 JSON 陣列共用代號正規化及大盤設定', () => {
  const csv = '# 清單\n2330.tw,台積電\nTAIEX,大盤,指數,2026-11-27,否\n2330,新名稱';
  const rows = [
    { code: '2330.tw', name: '台積電' },
    { code: 'TAIEX', name: '大盤', sector: '指數', startDate: '2026-11-27', enabled: false },
    { code: '2330', name: '新名稱' }
  ];
  const config = parseTrackedStocksConfig(csv);
  assert.deepEqual(config, parseTrackedStocksConfig(rows));
  assert.equal(config.taiex.enabled, false);
  assert.deepEqual(config.stocks.map(({ code, name }) => [code, name]), [['2330', '新名稱']]);
  assert.deepEqual(parseTrackedStocksText('# 空清單'), []);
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

test('escapeCSVCell 中和試算表公式注入字元，同時保留負數與正常數值', async () => {
  const { escapeCSVCell } = await import('../../shared/tracked-stocks.js');
  assert.equal(escapeCSVCell(-1.25), '-1.25');
  assert.equal(escapeCSVCell('-1.25'), '-1.25');
  assert.equal(escapeCSVCell('+3.50'), '+3.50');
  assert.equal(escapeCSVCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCSVCell('+cmd|\' /C calc\'!A0'), "'+cmd|' /C calc'!A0");
  assert.equal(escapeCSVCell('-1+1'), "'-1+1");
  assert.equal(escapeCSVCell('@SUM(1+1)'), "'@SUM(1+1)");
  assert.equal(escapeCSVCell('\t=1+1'), "'\t=1+1");
  assert.equal(escapeCSVCell('\r=1+1'), "\"'\r=1+1\"");
  assert.equal(escapeCSVCell('=CMD("a,b")'), "\"'=CMD(\"\"a,b\"\")\"");
});
