import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.mjs',
  outputDir: '../../dist/playwright',
  use: { browserName: 'chromium', timezoneId: 'Asia/Taipei', locale: 'zh-TW', actionTimeout: 5000 },
  projects: [
    { name: '桌面', use: { viewport: { width: 1440, height: 960 } } },
    { name: '手機', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }
  ]
});
