import test from 'node:test';
import assert from 'node:assert/strict';
import { glob, readFile } from 'node:fs/promises';
import { forecastClosePath } from '../../shared/forecast-model.js';
import { home, workstation } from './fixture.mjs';

const html = await readFile(home, 'utf8');

test('盤前與外部多空風向面板維持純淨雙欄、零社群反指標殘留，且與正式模型完全隔離', async () => {
  assert.doesNotMatch(html, /disq\.us/i);
  const jsRoot = new URL('./assets/js/', home);
  const files = await Array.fromAsync(glob('**/*.js', { cwd: jsRoot }));
  assert.ok(files.includes('workstation.js'));
  const source = (await Promise.all(files.map(file => readFile(new URL(file, jsRoot), 'utf8')))).join('\n');
  assert.doesNotMatch(source, /disq\.us/i);
  assert.doesNotMatch(html, /8zz|banini|contrarian/i);
  assert.doesNotMatch(source, /8zz|banini|contrarian/i);
  assert.match(html, /https:\/\/trumpcode\.washinmura\.jp\//);
  assert.match(html, /md:grid-cols-2/);

  const app = workstation({
    fetch: async (url) => {
      const target = String(url);
      if (target.includes('daily_report.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ date: '2026-11-17', signal: 'BULLISH', summary: '關稅緩和訊號偏多', confidence: '78%' })
        };
      }
      if (target.includes('DailyMarketReportFut')) {
        return {
          ok: true,
          status: 200,
          json: async () => ([
            { Date: '2026/11/16', Contract: 'TX', TradingSession: '盤後交易時段', Last: '40250', Change: '+158', ChangePercent: '+0.39%' }
          ])
        };
      }
      return { ok: false, status: 503 };
    }
  });

  const baselinePath = forecastClosePath(Array.from({ length: 20 }, (_, i) => 100 + i), 5, 20);
  await app.signals.loadExternalSignals();

  assert.match(app.document.getElementById('trump-code-summary').textContent, /偏多|BULLISH/);
  assert.match(app.document.getElementById('tx-night-summary').textContent, /40,250/);
  assert.match(app.document.getElementById('tx-night-meta').textContent, /2026[-/]11[-/]16/);

  const afterPath = forecastClosePath(Array.from({ length: 20 }, (_, i) => 100 + i), 5, 20);
  assert.deepEqual(Array.from(afterPath), baselinePath);
});

test('站內排程異常紀錄對話框可解析 Markdown 月報與最近稽核日，並支援無紀錄月份顯示', async () => {
  const sampleMd = [
    '# 2026-11 行情異常紀錄',
    '',
    '時間均為台灣時間。',
    '',
    '| 交易日或執行日 | 工作 | 狀態 | 證據時間 | 詳情 |',
    '| --- | --- | --- | --- | --- |',
    '| 2026-11-26 | 收盤資料 | 同日較晚 | 2026-11-26 18:00:00 | 稽核 |',
    '| 2026-11-26 | 備援 | 待命取消 | 2026-11-26 15:23:00 | standby [第 1 次執行](https://github.com/iankingh/tw-stock-strategy-lab/actions/runs/456/attempts/1) |',
    '| 2026-11-26 | 盤前預測 | 期限內缺資料 | 2026-11-26 09:01:00 | 缺單日預測 |',
    '| 2026-11-26 | 備援 | failure | 2026-11-26 08:41:00 | 取得價格失敗 |',
    '| 2026-11-26 | 07:00 盤前預測 | 延遲建立 | 2026-11-26 12:38:08 | [查看工作](https://github.com/iankingh/tw-stock-strategy-lab/actions/runs/123) | <!-- 2026-11-26/slot-07:00-late -->',
    '| 2026-11-26 | 盤前預測 | 資料已齊 | 2026-11-26 07:19:25 | 依每月 CSV 的實際取得時間核對。 | <!-- 2026-11-26/forecast-complete -->',
    '| 2026-11-27 | 收盤資料 | 最新交易日 | 2026-11-27 18:00:00 | 稽核 |'
  ].join('\n');

  const app = workstation({
    fetch: async (url) => {
      const u = String(url);
      if (u.endsWith('last-check.json')) return { ok: true, status: 200, json: async () => ({ lastCheck: '2026-12-01' }) };
      if (u.endsWith('2026-11.md')) return { ok: true, status: 200, text: async () => sampleMd };
      return { ok: false, status: 404, text: async () => '' };
    }
  });

  await app.incidents.openIncidentsModal('2026-11');
  assert.equal(app.document.getElementById('incidents-modal').hidden, false);
  assert.match(app.document.getElementById('incidents-last-check').textContent, /2026-12-01/);
  const tableHtml = app.document.getElementById('incidents-table-container').innerHTML;
  assert.deepEqual(Array.from(app.state.incidents.rows.map(row => row[2])),
    ['最新交易日', '同日較晚', '待命取消', '延遲建立', '期限內缺資料', 'failure', '資料已齊']);
  assert.match(tableHtml, /text-amber-300[^>]*>待命取消<\/span>/);
  assert.match(tableHtml, /text-rose-300[^>]*>期限內缺資料<\/span>/);
  assert.match(tableHtml, /text-rose-300[^>]*>failure<\/span>/);
  assert.ok(tableHtml.includes('href="https://github.com/iankingh/tw-stock-strategy-lab/actions/runs/456/attempts/1"'));
  assert.match(tableHtml, /07:00 盤前預測/);
  assert.match(tableHtml, /延遲建立/);
  assert.doesNotMatch(tableHtml, /slot-07:00-late/);
  assert.match(tableHtml, /href="https:\/\/github\.com\/iankingh\/tw-stock-strategy-lab\/actions\/runs\/123"/);

  // 切換至尚無檔案的月份時優雅提示
  await app.incidents.loadIncidentsReport('2026-10');
  assert.match(app.document.getElementById('incidents-table-container').innerHTML, /2026-10 目前尚無排程異常紀錄/);
});

test('異常月報快速切月後忽略舊請求，跨年仍可選取上月', async () => {
  let resolveDec;
  const slowDec = new Promise(r => { resolveDec = r; });
  const incApp = workstation({
    fetch: async (url) => {
      const u = String(url);
      if (u.endsWith('2026-12.md')) return slowDec;
      if (u.endsWith('2026-11.md')) {
        return { ok: true, status: 200, text: async () => '| 交易日 | 工作 | 狀態 | 時間 | 詳情 |\n| --- | --- | --- | --- | --- |\n| 2026-11-26 | 盤前 | 資料已齊 | 07:00 | NOV |' };
      }
      return { ok: false, status: 404, text: async () => '' };
    }
  });
  const pendingDec = incApp.incidents.loadIncidentsReport('2026-12');
  await incApp.incidents.loadIncidentsReport('2026-11');
  resolveDec({ ok: true, status: 200, text: async () => '| 交易日 | 工作 | 狀態 | 時間 | 詳情 |\n| --- | --- | --- | --- | --- |\n| 2026-12-01 | 盤前 | 遲到 | 08:00 | DEC |' });
  await pendingDec;
  assert.equal(incApp.state.incidents.month, '2026-11');
  assert.match(incApp.document.getElementById('incidents-table-container').innerHTML, /NOV/);
  assert.doesNotMatch(incApp.document.getElementById('incidents-table-container').innerHTML, /DEC/);
  const months2027 = incApp.incidents.getIncidentMonths('2027-06-01');
  assert.ok(months2027.includes('2026-12'));
  assert.match(incApp.document.getElementById('incidents-table-container').innerHTML, /<thead[^>]*><tr><th/);

  let fetchedBad = false;
  incApp.window.fetch = async () => { fetchedBad = true; return { ok: false, status: 404 }; };
  await incApp.incidents.loadIncidentsReport('../2026-11');
  assert.equal(fetchedBad, false);
  assert.equal(incApp.state.incidents.status, 'error');
});
