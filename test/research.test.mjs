import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { readHistory, symbols } from '../research/study.mjs';

const run = promisify(execFile);

test('研究代號順序與封存行情一致', async () => {
  assert.deepEqual(symbols, ['2312', '2317', '2330', '2603', '3231', '3481']);
  const { rows } = await readHistory();
  assert.ok(rows.every(row => row.length === symbols.length + 1));
});

test('正式 CSV 只追蹤台積電時仍能重現三份回測，只有 --write 可更新對應產物', async t => {
  const cwd = await mkdtemp(join(await realpath(tmpdir()), 'stock-research-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const path of ['package.json', 'research', 'shared', 'scripts', 'data/taiex.json',
    'data/stock-defaults.json', 'data/tracked-stocks.json', 'data/retired-tracked-stocks.json']) {
    await cp(new URL('../' + path, import.meta.url), join(cwd, path), { recursive: true });
  }
  await writeFile(join(cwd, 'data/tracked-stocks.csv'), 'code,name\n2330,台積電\n');

  // 由 Node 限制子程序的寫入範圍，連覆寫相同內容也能檢出。
  const readonly = ['--permission', '--allow-fs-read=*'];
  for (const [script, report, params] of [
    ['backtest.mjs', 'results.md', 'daily-model-parameters.json'],
    ['taiex-backtest.mjs', 'taiex-results.md', 'taiex-model-parameters.json'],
    ['five-day-backtest.mjs', 'five-day-results.md', 'five-day-parameters.json']
  ]) {
    const entry = join(cwd, 'research', script);
    const reportFile = join(cwd, 'research/reports', report);
    const paramFile = join(cwd, 'research/parameters', params);
    await rm(reportFile);
    await rm(paramFile);
    const { stdout } = await run(process.execPath, [...readonly, entry], { cwd });
    await run(process.execPath, [
      ...readonly, '--allow-fs-write=' + reportFile, '--allow-fs-write=' + paramFile, entry, '--write'
    ], { cwd });
    assert.equal(await readFile(reportFile, 'utf8'), stdout);
    const { version } = JSON.parse(await readFile(paramFile, 'utf8'));
    assert.ok(version && stdout.includes(version));
  }
});
