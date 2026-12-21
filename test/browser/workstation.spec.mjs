import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isTradingDate, shiftDate } from '../../shared/trading-calendar.js';

const root = new URL('../../', import.meta.url);
const bars = [];
for (let date = '2026-08-01'; date <= '2026-12-18'; date = shiftDate(date, 1)) {
  if (isTradingDate(date)) bars.push({ date, open: 100, high: 110, low: 95, close: 100 + bars.length % 8 });
}

test.beforeEach(async ({ page, isMobile }) => {
  const base = 'https://workstation.test/' + (isMobile ? 'tw-stock-strategy-lab/' : '');
  await page.clock.setFixedTime(new Date('2026-12-18T18:00:00+08:00'));
  if (isMobile) await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }));
  // 真實載入網站模組及樣式，所有行情、清單及外部訊號固定在測試內。
  await page.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(base)) return route.fulfill({ status: 503 });
    const path = url.slice(base.length) || 'index.html';
    if (path === 'data/taiex.json') return route.fulfill({ json: bars });
    if (path === 'data/tracked-stocks.json') return route.fulfill({ json: [{ code: '2330', name: '台積電' }] });
    if (path === 'data/stock-defaults.json') return route.fulfill({ json: { '2330': { startDate: '2026-11-26' } } });
    if (path.startsWith('data/')) return route.fulfill({ status: 404 });
    if (/^(assets\/|shared\/|index\.html$)/.test(path)) {
      return route.fulfill({ path: fileURLToPath(new URL(path, root)) });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto(base);
  await expect(page.locator('#chart-selection-status')).toContainText('2026/12/18');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('日期、圖層與放大模式保留選取，策略卡能下載 PNG', async ({ page, isMobile }) => {
  const status = page.locator('#chart-selection-status');
  const next = page.locator('[data-day-step="1"]');
  if (isMobile) await next.tap();
  else await page.locator('#main-strategy-svg').press('ArrowRight');
  await expect(status).toContainText('已選取 2026/12/21');
  await page.locator('#chart-tools summary').click();
  await page.locator('#filter-btn-macd').click();
  const expand = page.locator('#chart-expand');
  await expand.click();
  await expect(expand).toHaveAttribute('aria-pressed', 'true');
  if (isMobile) await expect(page.locator('#chart-overlay')).toBeVisible();
  else await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('chart-panel');
  await expand.click();
  await expect(expand).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('已選取 2026/12/21');
  await expect(page.locator('#filter-btn-macd')).toHaveAttribute('aria-pressed', 'false');
  const download = page.waitForEvent('download');
  await page.locator('#btn-screenshot-download').click();
  const png = await readFile(await (await download).path());
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(png.readUInt32BE(16)).toBeGreaterThan(300);
});

test('個股晚回應不能覆蓋大盤，缺少歷史日 K 時不造出預測', async ({ page, isMobile }) => {
  const select = async code => {
    if (isMobile) await page.locator('#stock-controls-toggle').click();
    await page.locator(`#preset-buttons-container [data-stock="${code}"]`).click();
  };
  const first = Promise.withResolvers();
  const pending = Promise.withResolvers();
  let calls = 0;
  await page.route('**/api/v4/data?dataset=TaiwanStockPrice*', async route => {
    if (++calls === 1) {
      first.resolve();
      await pending.promise;
    }
    const data = [{ date: '2026-12-17', open: 100, close: 101, max: 102, min: 90, stock_id: '2330' }];
    await route.fulfill({ json: { msg: 'success', data } });
  });
  await select('2330');
  await first.promise;
  await select('TAIEX');
  const done = page.waitForResponse(r => r.url().includes('dataset=TaiwanStockPrice'));
  pending.resolve();
  await done;
  await expect(page.locator('#status-badge-text')).toContainText('2026/12/18');
  await expect(page.locator('#main-strategy-svg')).toContainText('未來情境模擬');
  await select('2330');
  await expect(page.locator('#chart-data-source')).toContainText('至少需要 20 筆日 K');
  await expect(page.locator('#main-strategy-svg')).not.toContainText('未來情境模擬');
});

test('清單持久化、匯出合併、取代和重設確認、鍵盤焦點', async ({ page }) => {
  const open = page.locator('#open-watchlist-btn');
  const code = page.locator('#watchlist-add-code');
  const name = page.locator('[data-watchlist-name="0050"]');
  const action = key => page.locator(`[data-watchlist-action="${key}"]`).click();
  await open.click();
  await expect(code).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#close-watchlist-btn')).toBeFocused();
  await page.keyboard.press('Tab');
  await code.fill('0050');
  await page.locator('#watchlist-add-name').fill('長期觀察');
  await page.locator('#watchlist-add-form button').click();
  await page.reload();
  await open.click();
  await expect(name).toHaveValue('長期觀察');
  const download = page.waitForEvent('download');
  await action('export-csv');
  await page.locator('#watchlist-import-file').setInputFiles(await (await download).path());
  await action('merge');
  await expect(name).toHaveValue('長期觀察');
  await page.locator('#watchlist-paste-details summary').click();
  await page.locator('#watchlist-import-textarea').fill('code,name\n2454,聯發科');
  await action('import-text');
  for (const key of ['replace', 'reset']) {
    page.once('dialog', dialog => dialog.dismiss());
    await action(key);
    await expect(key === 'replace' ? name : page.locator('[data-watchlist-name="2454"]')).toHaveCount(1);
    page.once('dialog', dialog => dialog.accept());
    await action(key);
  }
  await expect(page.locator('[data-watchlist-name="2454"]')).toHaveCount(0);
  await expect(page.locator('[data-watchlist-name="2330"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
});
