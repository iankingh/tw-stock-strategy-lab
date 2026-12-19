import * as calendar from '../../shared/trading-calendar.js';
import { createWorkstation } from '../../assets/js/workstation.js';
import { enrichCandlesWithIndicatorsAndForecast } from '../../assets/js/chart/dataset.js';
import { normalizeStockEntry } from '../../shared/tracked-stocks.js';
import tracking from '../fixtures/tracking.json' with { type: 'json' };

export const home = new URL('../../index.html', import.meta.url);

export function createMemoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    dump() { return Object.fromEntries(map); }
  };
}

export function workstation(options = {}) {
  const elements = new Map();
  let download;
  let downloadFilename = '';
  const document = {
    addEventListener() {},
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, {
          id,
          style: {},
          dataset: {},
          classList: { add() {}, remove() {}, toggle() {} },
          addEventListener() {},
          prepend() {},
          replaceChildren() { this.innerHTML = ''; this.textContent = ''; },
          setAttribute(k, v) { this[k] = v; },
          getAttribute(k) { return this[k] ?? null; },
          querySelector() { return { textContent: '', disabled: false, focus() {} }; }
        });
      }
      return elements.get(id);
    },
    querySelector: () => ({ hidden: false, focus() {} }),
    querySelectorAll: () => [],
    createElement: () => ({
      click() {},
      set download(name) { downloadFilename = name; },
      get download() { return downloadFilename; }
    }),
    body: { appendChild() {}, removeChild() {} }
  };
  const window = {
    document,
    localStorage: options.localStorage,
    fetch: options.fetch,
    addEventListener() {},
    matchMedia: () => ({ matches: true }),
    setTimeout: options.setTimeout ?? (() => 0),
    clearTimeout: options.clearTimeout ?? (() => {}),
    URL: { createObjectURL(blob) { download = blob; return 'blob:mock'; }, revokeObjectURL() {} }
  };
  // 正式清單的生效日與測試行情的交易日分開固定。
  const today = options.today ?? '2026-11-17';
  const app = createWorkstation(window, {
    initialStocks: tracking.stocks.map(normalizeStockEntry),
    clockNow: options.clockNow ?? (() => calendar.taipeiClock(new Date('2026-12-03T08:00:00+08:00'))),
    todayInTaipei: () => today,
    screenshot: options.exportStrategyScreenshot
  });
  function chart(closes, period) {
    const raw = closes.map((close, i) => ({
      open: close, close, high: close, low: close, volume: 1000, date: calendar.shiftDate('2026-03-01', i).replaceAll('-', '/')
    }));
    return enrichCandlesWithIndicatorsAndForecast(raw, period, 2, undefined, false, today);
  }
  return {
    ...app,
    window,
    chart,
    document,
    exported: async () => JSON.parse(await download.text()),
    exportedText: async () => download.text(),
    lastDownloadName: () => downloadFilename
  };
}
