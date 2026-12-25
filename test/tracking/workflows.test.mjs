import { slots, scheduledMode } from '../../scripts/tracking/slots.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { parse as parseYaml } from 'yaml';
import { standbyTask, waitForCollection } from '../../scripts/daily-price-tracking.mjs';
import { taipeiClock } from '../../shared/trading-calendar.js';

test('備援工作逾時須涵蓋最長待命時間並預留至少 10 分鐘', async () => {
  const file = new URL('../../.github/workflows/premarket-recovery.yml', import.meta.url);
  const workflow = parseYaml(await readFile(file, 'utf8'));
  const timeout = workflow.jobs.standby['timeout-minutes'];
  assert.ok(Number.isInteger(timeout), 'standby 需設定整數分鐘的逾時限制');
  const date = '2026-12-14';
  const midnight = Date.parse(date + 'T00:00:00+08:00');
  const durations = new Map();
  // 待命視窗按整點判斷，從每個可進入的整點實際計算等待分鐘數。
  for (let hour = 0; hour < 24; hour++) {
    const start = midnight + hour * 3_600_000;
    let now = start;
    const clock = () => taipeiClock(new Date(now));
    const slot = await standbyTask(clock());
    if (!slot) continue;
    await waitForCollection(date, slot.mode, clock, async ms => { now += ms; });
    const minutes = (now - start) / 60_000;
    durations.set(slot.mode, Math.max(durations.get(slot.mode) ?? 0, minutes));
  }
  assert.ok(durations.has('forecast') && durations.has('retry'));
  for (const [mode, minutes] of durations) {
    assert.ok(timeout >= minutes + 10, mode + ' 最長待命 ' + minutes + ' 分鐘，逾時限制至少須為 ' + (minutes + 10) + ' 分鐘');
  }
});

test('工作流程排程、fetch-depth、check-paths 與 standby 防護設定一致', async () => {
  const loadWorkflow = async name => parseYaml(await readFile(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8'));

  const daily = await loadWorkflow('daily-price-tracking.yml');
  assert.deepEqual(
    daily.on.schedule.map(entry => entry.cron),
    ['0 7 * * 1-5', '20 7 * * 1-5', '15 9 * * 1-5', '0 17 * * 1-5', '45 17 * * 1-5']
  );
  assert.ok(daily.jobs.record.if.includes("'15 9 * * 1-5'"));
  assert.ok(daily.jobs.audit.if.includes("'15 9 * * 1-5'"));
  const dailyCheckout = daily.jobs.record.steps.find(step => step.uses?.startsWith('actions/checkout@'));
  assert.equal(dailyCheckout.with['fetch-depth'], 20);
  const collectStep = daily.jobs.record.steps.find(step => step.id === 'collect');
  assert.match(collectStep.run, /INPUT_MODE:-scheduled/);
  assert.deepEqual(daily.on.schedule.map(s => s.cron), slots.map(s => s.cron));
  assert.deepEqual(daily.on.schedule.map(s => scheduledMode(s.cron)), ['forecast', 'forecast', 'audit', 'close', 'retry']);
  assert.throws(() => scheduledMode(''), /未知/);
  const checkPathsStep = daily.jobs.record.steps.find(step => step.run?.includes('check-paths'));
  assert.match(checkPathsStep.if, /steps\.collect\.outcome == 'success'/);
  assert.ok(!checkPathsStep.if.includes('!cancelled()'));

  const recovery = await loadWorkflow('premarket-recovery.yml');
  assert.deepEqual(
    recovery.on.schedule.map(entry => entry.cron),
    ['43 0-6 * * 1-6', '43 22-23 * * 0-4', '23 12-21 * * 1-5', '11,41 7-8 * * 1-5']
  );
  assert.match(recovery.jobs.standby.if, /github\.event_name != 'workflow_run'/);
  assert.equal(recovery.jobs.check.permissions.actions, 'read');
  assert.ok(recovery.jobs.check.steps.some(step => step.id === 'dedup'));

  const incidents = await loadWorkflow('tracking-incidents.yml');
  const incidentsCheckout = incidents.jobs.audit.steps.find(step => step.uses?.startsWith('actions/checkout@'));
  assert.equal(incidentsCheckout.with['fetch-depth'], 20);

  const ci = await loadWorkflow('ci.yml');
  const generated = ['data/daily-price-tracking/**', 'data/tracking-incidents/**', 'data/taiex.json'];
  assert.deepEqual(ci.on.push['paths-ignore'], generated);
  assert.deepEqual(ci.on.pull_request['paths-ignore'], generated);
  const ciRuns = ci.jobs.verify.steps.map(step => step.run).filter(Boolean).join('\n');
  for (const cmd of ['npm ci', 'npm test', 'npm run typecheck', 'npm run build:css && git diff --exit-code assets/css/workstation.css']) {
    assert.ok(ciRuns.includes(cmd), `ci.yml 須包含 ${cmd}`);
  }
});

test('行情與稽核共用發布步驟，驗證模式不提交，推送後才重建網站', async () => {
  const load = async path => parseYaml(await readFile(new URL('../../.github/' + path, import.meta.url), 'utf8'));
  const daily = await load('workflows/daily-price-tracking.yml');
  const incidents = await load('workflows/tracking-incidents.yml');
  const publish = job => job.steps.find(step => step.uses === './.github/actions/publish-tracking');
  assert.equal(publish(daily.jobs.record).with.kind, 'prices');
  assert.match(publish(daily.jobs.record).if, /!cancelled\(\).*inputs.mode != 'verify'/);
  assert.equal(publish(incidents.jobs.audit).with.kind, 'incidents');
  assert.deepEqual(incidents.permissions, { contents: 'read' });
  assert.deepEqual(incidents.jobs.audit.permissions, { actions: 'read', contents: 'write', pages: 'write' });
  const action = await load('actions/publish-tracking/action.yml');
  const [save, pages] = action.runs.steps;
  assert.match(save.run, /git push origin HEAD:main[\s\S]+changed=true/);
  assert.match(save.run, /git rebase --abort \|\| true/);
  assert.match(pages.if, /steps.save.outputs.changed == 'true'/);
  assert.equal(pages['continue-on-error'], true);
});

test('外部 Actions 固定到完整提交，本機工作流程沿用相對路徑', async () => {
  const dir = new URL('../../.github/workflows/', import.meta.url);
  for (const file of await readdir(dir)) {
    if (!/\.ya?ml$/.test(file)) continue;
    const workflow = parseYaml(await readFile(new URL(file, dir), 'utf8'));
    for (const job of Object.values(workflow.jobs)) {
      for (const { uses } of [job, ...(job.steps ?? [])]) {
        if (!uses || uses.startsWith('./')) continue;
        assert.match(uses, /@[0-9a-f]{40}$/, file + ' 應固定版本：' + uses);
      }
    }
  }
});
