import test from 'node:test';
import assert from 'node:assert/strict';
import { GRANVILLE_RULE_ORDER, computeTechnicalIndicators } from '../../shared/indicators.js';
import {
  prepareStandaloneChartSVG,
  renderStrategyCardToBlob,
  exportStrategyScreenshot,
  sanitizeScreenshotFilename
} from '../../shared/screenshot-card.js';
import { buildBars } from '../fixtures/bars.mjs';

test('prepareStandaloneChartSVG 補齊深色底圖、顯式寬高、xmlns、繁中字型與買賣點價位日期標籤', () => {
  const bars = buildBars([...Array(20).fill(100), 102, 101, 102, 103]);
  computeTechnicalIndicators(bars, 20, 2);

  const mockSvg = {
    getAttribute(name) {
      if (name === 'viewBox') return '0 0 920 513';
      return null;
    },
    innerHTML: `
      <g data-bar-index="22" class="cursor-pointer">
        <rect x="406" y="180" width="28" height="16" rx="4" fill="#0f172a" stroke="#f87171" />
        <text x="420" y="192" fill="#f8fafc" font-size="11" text-anchor="middle">B2</text>
      </g>
    `
  };

  const { svgString, width, height } = prepareStandaloneChartSVG(mockSvg, {
    chartData: bars,
    isIndex: false
  });

  assert.equal(width, 920);
  assert.equal(height, 513);
  assert.match(svgString, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svgString, /width="920"/);
  assert.match(svgString, /height="513"/);
  assert.match(svgString, /fill="#131722"/);
  assert.match(svgString, /PingFang TC/);
  assert.match(svgString, /102\.00/);
  assert.match(svgString, new RegExp(bars[22].date.slice(5)));
});

test('renderStrategyCardToBlob 與 exportStrategyScreenshot 合成 2x PNG 圖卡並支援 Safari ClipboardItem 與自動下載退回', async () => {
  const bars = buildBars([...Array(20).fill(38000), 38760, 38380, 38760, 39140], {});
  bars.forEach((b) => { b.source = 'twse'; });
  computeTechnicalIndicators(bars, 20, 2);

  /** @type {string[]} */
  const drawnTexts = [];
  let createdCanvas = null;
  let downloadedAnchor = null;

  const mockDoc = {
    createElement(tag) {
      if (tag === 'canvas') {
        const c = {
          width: 0,
          height: 0,
          getContext() {
            return {
              fillStyle: '',
              strokeStyle: '',
              lineWidth: 1,
              font: '',
              textAlign: 'left',
              textBaseline: 'alphabetic',
              scale() {},
              fillRect() {},
              strokeRect() {},
              beginPath() {},
              roundRect() {},
              fill() {},
              stroke() {},
              drawImage() {},
              fillText(text) {
                drawnTexts.push(String(text));
              }
            };
          },
          toBlob(cb) {
            cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
          }
        };
        createdCanvas = c;
        return c;
      }
      if (tag === 'a') {
        const a = { href: '', download: '', click() { downloadedAnchor = a; } };
        return a;
      }
      return {};
    },
    body: { appendChild() {}, removeChild() {} }
  };

  const payload = {
    stock: { code: 'TAIEX', name: '台灣加權指數', sector: '台股大盤基準指數' },
    isIndex: true,
    latestPrice: 39140,
    previousClose: 38760,
    latestDate: '2026-08-26',
    maPeriod: 20,
    bbStd: 2.0,
    premarket: { price: 39280, previousClose: 39140, direction: '漲', time: '07:10:00' },
    bars,
    currentBarIndex: 23,
    now: new Date('2026-11-30T01:05:09Z'), // 台灣時間 2026-11-30 09:05:09
    svgString: '<svg viewBox="0 0 960 480"></svg>',
    document: mockDoc,
    Image: null
  };

  // 1. 驗證 2x 畫布尺寸、大盤無 $ 號、台灣時間戳與八大買賣點全列
  const blob = await renderStrategyCardToBlob(payload);
  assert.equal(blob.type, 'image/png');
  assert.ok(createdCanvas.width >= 1960, '應以 2x 高解析像素寬度建立畫布');
  const allText = drawnTexts.join('\n');
  assert.match(allText, /台灣加權指數（TAIEX）/);
  assert.match(allText, /39,140\.00 點/);
  assert.match(allText, /\+380\.00 點 \(\+0\.98%\)/);
  assert.match(allText, /台灣時間 2026-11-30 09:05:09 \(Asia\/Taipei\)/);
  assert.match(allText, /盤前預估/);
  assert.doesNotMatch(allText, /\$/);
  for (const ruleId of GRANVILLE_RULE_ORDER) {
    assert.match(allText, new RegExp(ruleId), `圖卡底部一覽表須包含 ${ruleId}`);
  }

  // 2. 驗證 Safari 同步 ClipboardItem（接收 Promise<Blob>）複製成功路徑
  let clipboardReceivedPromiseValue = false;
  class MockSafariClipboardItem {
    constructor(items) {
      clipboardReceivedPromiseValue = items['image/png'] instanceof Promise;
      this.items = items;
    }
  }
  const copyRes = await exportStrategyScreenshot(payload, {
    mode: 'copy',
    document: mockDoc,
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
    ClipboardItem: MockSafariClipboardItem,
    clipboard: { async write(items) { await items[0].items['image/png']; } }
  });
  assert.equal(clipboardReceivedPromiseValue, true, 'Safari 相容性要求將 Promise<Blob> 同步傳入 ClipboardItem');
  assert.equal(copyRes.copied, true);
  assert.equal(copyRes.fallback, false);

  // 3. 驗證剪貼簿拒絕權限時自動退回 PNG 下載，且檔名過濾特殊字元
  const fallbackRes = await exportStrategyScreenshot(
    { ...payload, stock: { code: '2330', name: '台積電/ADR' }, isIndex: false },
    {
      mode: 'copy',
      document: mockDoc,
      URL: { createObjectURL: () => 'blob:fallback', revokeObjectURL() {} },
      ClipboardItem: MockSafariClipboardItem,
      clipboard: { async write() { throw new Error('NotAllowedError'); } }
    }
  );
  assert.equal(fallbackRes.copied, false);
  assert.equal(fallbackRes.downloaded, true);
  assert.equal(fallbackRes.fallback, true);
  assert.ok(downloadedAnchor?.download.endsWith('.png'));
  assert.doesNotMatch(downloadedAnchor?.download ?? '', /[\\/]/);
  assert.equal(sanitizeScreenshotFilename('2409/友達\\光電'), '2409_友達_光電');
});

test('相容前端 workstation buildScreenshotPayload 欄位結構（closePrice、closeDate、data-price/data-date 標記）', async () => {
  const mockSvg = {
    getAttribute(name) {
      return name === 'viewBox' ? '0 0 920 513' : null;
    },
    innerHTML: `
      <g data-bar-index="22" data-rule="B2" data-price="1020" data-date="2026/11/17" class="cursor-pointer">
        <rect x="400" y="180" width="60" height="18" rx="4" fill="#0f172a" stroke="#f87171" />
        <text x="430" y="193" fill="#f8fafc" font-size="10.5">B2 1020.00</text>
      </g>
    `
  };

  // 當 SVG 標記已含價格但未含日期、且未傳入 bars 時，應自動以 data-date 補上短日期而不重複價格
  const prepared = prepareStandaloneChartSVG(mockSvg);
  assert.match(prepared.svgString, /11\/17/);

  /** @type {string[]} */
  const texts = [];
  const mockDoc = {
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            scale() {}, fillRect() {}, strokeRect() {}, beginPath() {}, roundRect() {}, fill() {}, stroke() {}, drawImage() {},
            fillText(t) { texts.push(String(t)); }
          };
        },
        toBlob(cb) { cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })); }
      };
    }
  };

  const blob = await renderStrategyCardToBlob({
    svgElement: mockSvg,
    stock: { code: '2330', name: '台積電', sector: '晶圓代工龍頭', isIndex: false, unit: '元' },
    code: '2330',
    name: '台積電',
    isIndex: false,
    closePrice: 1020,
    change: 15,
    changePct: 1.49,
    deltaFormatted: '+15.00 (+1.49%)',
    closeDate: '2026-11-17',
    maPeriod: 20,
    bbStd: 2.0,
    maValue: 1005.5,
    premarket: { price: 1025, direction: '漲', time: '07:12:00', deltaFormatted: '+5.00 (+0.49%)' },
    taipeiTimestamp: '2026-11-17 08:30:00',
    document: mockDoc,
    Image: null
  });
  assert.equal(blob.type, 'image/png');
  const joined = texts.join('\n');
  assert.match(joined, /2330 台積電/);
  assert.match(joined, /\$1020\.00/);
  assert.match(joined, /\+15\.00 \(\+1\.49%\)/);
  assert.match(joined, /2026-11-17 08:30:00/);
  assert.match(joined, /盤前預估：\$1025\.00 漲 \+5\.00 \(\+0\.49%\) \(07:12:00\)/);

  // 未知四碼（未傳 name 或 name === code）：不可退化為「台股 9999」或重複為「9999 9999」／「9999_9999_...」
  texts.length = 0;
  let unknownDownloadName = '';
  const mockUnknownDoc = {
    createElement(tag) {
      if (tag === 'a') {
        return {
          href: '',
          download: '',
          click() { unknownDownloadName = this.download; }
        };
      }
      return mockDoc.createElement(tag);
    },
    body: { appendChild() {}, removeChild() {} }
  };

  const unknownRes = await exportStrategyScreenshot(
    {
      stock: { code: '9999', name: '9999' },
      code: '9999',
      isIndex: false,
      closePrice: 58.5,
      closeDate: '2026-11-17',
      capturedAt: '2026-11-17 08:35:00',
      svgString: '<svg viewBox="0 0 920 513"></svg>',
      document: mockUnknownDoc,
      Image: null
    },
    {
      mode: 'download',
      document: mockUnknownDoc,
      URL: { createObjectURL: () => 'blob:unknown', revokeObjectURL() {} }
    }
  );
  const unknownText = texts.join('\n');
  assert.doesNotMatch(unknownText, /台股\s*9999/);
  assert.doesNotMatch(unknownText, /9999\s+9999/);
  assert.ok(texts.includes('9999'), '圖卡標題應單獨顯示代號 9999');
  assert.equal(unknownRes.filename, '9999_葛蘭碧策略圖卡_2026-11-17.png');
  assert.equal(unknownDownloadName, '9999_葛蘭碧策略圖卡_2026-11-17.png');

  // 手機窄寬度 SVG（340x353）：高度上限受控不爆表，且缺代號不誤判為 TAIEX
  let mobileCanvas = null;
  /** @type {Array<{text: string, maxWidth: number|undefined}>} */
  const mobileTextCalls = [];
  const mockMobileDoc = {
    createElement() {
      mobileCanvas = {
        width: 0,
        height: 0,
        getContext() {
          return {
            scale() {}, fillRect() {}, strokeRect() {}, beginPath() {}, roundRect() {}, fill() {}, stroke() {}, drawImage() {},
            fillText(t, _x, _y, maxWidth) { mobileTextCalls.push({ text: String(t), maxWidth }); }
          };
        },
        toBlob(cb) { cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })); }
      };
      return mobileCanvas;
    }
  };
  await renderStrategyCardToBlob({
    svgString: '<svg viewBox="0 0 340 353"></svg>',
    closePrice: 42.5,
    closeDate: '2026-12-07',
    capturedAt: '2026-12-07 20:00:00',
    document: mockMobileDoc,
    Image: null
  });
  assert.ok(mobileCanvas.height <= (108 + 600 + 228 + 30 + 24) * 2, '手機窄版 SVG 不應將畫布高度過度拉長');
  assert.equal(mobileTextCalls.some((c) => c.text.includes('TAIEX')), false, '未指定代號且非大盤時不可誤標為 TAIEX');
  assert.ok(mobileTextCalls.some((c) => c.text.startsWith('日期：') && typeof c.maxWidth === 'number'), '八大買賣點日期欄位應具 maxWidth 防文字重疊');
});
