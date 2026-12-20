import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { readAccountLimits } from './app-server.mjs';
import { accountWindows, checkGate, observe, readJson, saveCheckpoint, writeJson } from './policy.mjs';
import { publishRootRecovery, waitForRootRecovery } from './recovery.mjs';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'chrovelleaf-quota-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

const time = new Date('2031-01-02T03:00:00Z');
const reset = Date.parse('2031-01-02T08:00:00Z') / 1000;
const window = (usedPercent, resetsAt = reset) => ({ usedPercent, resetsAt, windowDurationMins: 300 });
const reading = (usedPercent, resetsAt, ordinaryUsageAllowed) => accountWindows({
  rateLimits: { limitId: 'codex', primary: window(usedPercent, resetsAt) }, ordinaryUsageAllowed,
});

test('maps all reported windows from the multi-bucket account view without duplicating its legacy view', () => {
  const { windows } = accountWindows({
    rateLimits: { limitId: 'base', primary: window(99) },
    rateLimitsByLimitId: {
      base: { primary: window(12), secondary: { usedPercent: 27 } },
      additional: { primary: window(88) },
      invalid: { primary: window(-1), secondary: { usedPercent: '100' } },
    },
  });
  assert.deepEqual(windows.map(({ id, slot, usedPercent }) => [id, slot, usedPercent]), [
    ['base', 'primary', 12], ['base', 'secondary', 27], ['additional', 'primary', 88],
  ]);
  assert.equal(windows[1].minutes, null);
  assert.equal(windows[1].resetAt, null);
  assert.throws(() => accountWindows({ rateLimits: { primary: window(-1) } }), /No valid app-server quota windows/);
  assert.throws(() => accountWindows({ rateLimits: {} }), /No valid app-server quota windows/);
});

test('the gate and both thresholds use the same highest window with deterministic ties', async t => {
  const first = ['alpha', { secondary: window(86), primary: window(86) }];
  const second = ['beta', { primary: window(86), secondary: window(85) }];
  for (const buckets of [[first, second], [second, first]]) {
    const local = await fixture(t);
    const notifications = [];
    const limits = accountWindows({ rateLimitsByLimitId: Object.fromEntries(buckets) });
    const gate = await observe(local, limits, alert => notifications.push(alert), time);
    assert.equal(gate.maxUsedPercent, 86);
    assert.equal(gate.paused, true);
    assert.deepEqual(notifications.map(({ threshold, window }) => [threshold, window]), [
      [80, 'alpha primary window (300 min)'], [60, 'alpha primary window (300 min)'],
    ]);
  }
});

test('applies strict thresholds, checkpoints cooperatively, and reopens on recovery', async t => {
  const local = await fixture(t);
  const notifications = [];
  const notify = alert => notifications.push(alert);
  assert.equal((await checkGate(local, time)).reason, 'no-fresh-reading');
  assert.equal((await observe(local, reading(60), notify, time)).paused, false);
  assert.equal(notifications.length, 0);
  assert.equal((await observe(local, reading(61), notify, time)).paused, false);
  assert.deepEqual(notifications.map(a => a.threshold), [60]);
  assert.equal((await observe(local, reading(80), notify, time)).paused, false);

  const paused = await observe(local, accountWindows({
    rateLimitsByLimitId: { base: { primary: window(22), secondary: window(81) } },
  }), notify, time);
  assert.equal(paused.paused, true);
  assert.equal(paused.maxUsedPercent, 81);
  assert.equal(paused.checkedAt, time.toISOString());
  assert.deepEqual(notifications.map(a => a.threshold), [60, 80, 60]);
  assert.match(notifications[1].window, /base secondary.*300 min/);
  assert.equal(notifications[1].resetAt, '2031-01-02T08:00:00.000Z');

  const outage = new Date(time.getTime() + 60_000);
  assert.equal((await observe(local, undefined, notify, outage)).reason, 'unavailable');
  assert.equal((await checkGate(local, outage)).blockingReason, 'threshold');
  assert.equal((await checkGate(local, outage)).pauseSince, time.toISOString());
  await saveCheckpoint(local, 'quota', 'Resume from the isolated fixture.', outage);
  assert.match(await readFile(join(local, 'checkpoints', 'quota.md'), 'utf8'), /isolated fixture/);
  await assert.rejects(saveCheckpoint(local, '../quota', 'Invalid alias'), /project chat alias/);
  await assert.rejects(saveCheckpoint(local, 'quota-supervisor', 'Reserved alias'), /project chat alias/);

  const recovered = new Date(time.getTime() + 120_000);
  assert.equal((await observe(local, reading(22, reset, false), notify, recovered)).reason, 'backend');
  assert.equal((await observe(local, undefined, notify, recovered)).blockingReason, 'backend');
  assert.equal((await observe(local, undefined, notify, recovered)).blockingReason, 'backend');
  assert.equal((await observe(local, reading(80, reset, true), notify, recovered)).recoveredAt, recovered.toISOString());
  assert.equal((await checkGate(local, recovered)).paused, false);
  assert.equal((await checkGate(local, recovered)).blockingReason, null);
  assert.match(await readFile(join(local, 'checkpoints', 'quota-supervisor.md'), 'utf8'), /Dispatch reopened/);
  assert.match(await readFile(join(local, 'checkpoints', 'quota.md'), 'utf8'), /isolated fixture/);
  assert.equal((await checkGate(local, new Date(recovered.getTime() + 180_001))).paused, true);
});

test('deduplicates across reads, retries failed delivery, and alerts again for a new reset', async t => {
  const local = await fixture(t);
  const failures = [];
  const delivered = [];
  await observe(local, reading(81), alert => {
    failures.push(alert.tag);
    throw new Error('Simulated Windows notification failure');
  }, time);
  const notify = alert => delivered.push(alert.tag);
  await observe(local, undefined, notify, time);
  assert.deepEqual(delivered, []);
  await observe(local, reading(82, reset + 1), notify, time);
  assert.deepEqual(delivered, failures);
  await observe(local, reading(92), notify, time);
  assert.equal(delivered.length, 2);
  await observe(local, reading(81, reset + 18_000), notify, time);
  assert.equal(new Set(delivered).size, 4);
});

test('rollover recovery drops both failed alerts without sending them after the gate reopens', async t => {
  const rollover = new Date((reset + 60) * 1000);
  for (const bucket of ['codex', 'replacement']) {
    const local = await fixture(t);
    const ledger = join(local, 'quota', 'alerts.json');
    const fail = () => { throw new Error('Windows refused the notification'); };
    assert.equal((await observe(local, reading(86), fail, time)).paused, true);
    assert.equal(Object.keys((await readJson(ledger)).pending).length, 2);

    const sent = [];
    const current = accountWindows({ rateLimitsByLimitId: { [bucket]: { primary: window(1, reset + 18_000) } } });
    const recovered = await observe(local, current, alert => sent.push(alert), rollover);
    assert.equal(recovered.paused, false);
    assert.equal(recovered.quotaRecovery.recoveredAt, rollover.toISOString());
    assert.deepEqual(sent, []);
    const saved = await readJson(ledger);
    assert.deepEqual(saved.pending, {});
    assert.deepEqual(saved.held, {});
  }
});

test('only the current highest window can retry and each retry must still exceed its own threshold', async t => {
  const local = await fixture(t);
  const failed = [];
  await observe(local, reading(86), alert => {
    failed.push(alert);
    throw new Error('Simulated failure after notification submission');
  }, time);
  const sent = [];
  const notify = alert => sent.push(alert);
  const sample = (initial, highest) => accountWindows({ rateLimitsByLimitId: {
    codex: { primary: window(initial, reset + 1) }, new: { primary: window(highest, reset) },
  } });
  await observe(local, sample(86, 87), notify, time);
  assert.equal(sent.length, 2);
  assert.ok(sent.every(alert => alert.window.startsWith('new ')));

  sent.length = 0;
  await observe(local, sample(80, 20), notify, time);
  assert.deepEqual(sent.map(({ tag, usedPercent }) => [tag, usedPercent]), [[failed[1].tag, 80]]);
  await observe(local, sample(81, 20), notify, time);
  assert.deepEqual(sent.map(({ tag, usedPercent }) => [tag, usedPercent]), [[failed[1].tag, 80], [failed[0].tag, 81]]);
});

test('reset jitter across a minute preserves the pending crash tag and distinct escalation', async t => {
  const local = await fixture(t);
  let pendingTag;
  await observe(local, reading(75, reset - 1), alert => {
    pendingTag = alert.tag;
    throw new Error('Windows accepted the toast before the receipt was saved');
  }, time);
  const sent = [];
  const notify = alert => sent.push(alert);
  await observe(local, reading(75, reset + 1), notify, time);
  assert.deepEqual(sent.map(alert => alert.tag), [pendingTag]);
  assert.equal(sent[0].resetAt, new Date((reset - 1) * 1000).toISOString());
  assert.equal((await observe(local, reading(80, reset + 1), notify, time)).paused, false);
  assert.equal((await observe(local, reading(81, reset + 1), notify, time)).paused, true);
  assert.deepEqual(sent.map(alert => alert.threshold), [60, 80]);
  assert.notEqual(sent[1].tag, pendingTag);
  await observe(local, reading(77, reset + 20), notify, time);
  await observe(local, reading(77, reset + 40), notify, time);
  assert.deepEqual(sent.map(alert => alert.threshold), [60, 80, 60]);
});

const isoReset = seconds => new Date(seconds * 1000).toISOString();
const legacyTag = (id, slot, resetAt, threshold) => createHash('sha256')
  .update(JSON.stringify([id, slot, resetAt, threshold])).digest('hex').slice(0, 16);

test('migrates matching legacy receipts without claiming unrelated bucket, slot or threshold hashes', async t => {
  const local = await fixture(t);
  const alerts = join(local, 'quota', 'alerts.json');
  const migrated = [isoReset(reset - 1), isoReset(reset + 1)];
  const receipts = Object.fromEntries(migrated.map(instant => [legacyTag('first', 'primary', instant, 60), instant]));
  for (const [bucket, slot] of [['other', 'primary'], ['first', 'secondary']]) {
    const instant = isoReset(reset);
    receipts[legacyTag(bucket, slot, instant, 80)] = instant;
  }
  const oldPendingTag = legacyTag('first', 'primary', isoReset(reset), 60);
  const oldPending = { tag: oldPendingTag, threshold: 60, usedPercent: 72,
    window: 'first primary window (300 min)', resetAt: isoReset(reset) };
  await writeJson(alerts, { delivered: receipts, pending: { [oldPendingTag]: oldPending } });
  const sample = (accountId, id = 'first', used = 81) => accountWindows({ accountId,
    rateLimitsByLimitId: { [id]: { primary: window(used) } } });
  const sent = [];
  const notify = alert => sent.push(alert);
  await observe(local, sample('fixture account A'), notify, time);
  assert.deepEqual(sent.map(({ threshold }) => threshold), [80]);
  const ledger = await readJson(alerts);
  for (const instant of migrated) assert.equal(ledger.delivered[legacyTag('first', 'primary', instant, 60)].windowResetAt, instant);
  assert.equal(Object.values(ledger.delivered).filter(value => typeof value === 'string').length, 2);
  assert.deepEqual(ledger.pending, {});
  assert.doesNotMatch(await readFile(alerts, 'utf8'), /fixture account/);

  await observe(local, sample('fixture account B'), notify, time);
  assert.deepEqual(sent.map(({ threshold }) => threshold), [80, 80, 60]);
  await observe(local, sample('fixture account B', 'new-bucket', 71), notify, time);
  assert.deepEqual(sent.map(({ threshold }) => threshold), [80, 80, 60, 60]);
  assert.equal(new Set(sent.map(alert => alert.tag)).size, 4);
});

test('adopts a legacy pending tag with an unknown reset, then permits a later rollover', async t => {
  const local = await fixture(t);
  const tag = legacyTag('codex', 'primary', null, 60);
  const legacyAlert = { tag, threshold: 60, usedPercent: 74, window: 'codex primary window (300 min)', resetAt: null };
  await writeJson(join(local, 'quota', 'alerts.json'), { delivered: {}, pending: { [tag]: legacyAlert } });
  const sent = [];
  const notify = alert => sent.push(alert);
  await observe(local, reading(75, null), notify, time);
  await observe(local, reading(75, reset), notify, time);
  await observe(local, reading(75, null), notify, time);
  assert.deepEqual(sent.map(alert => alert.tag), [tag]);
  await observe(local, reading(75, reset + 18_000), notify, time);
  assert.equal(sent.length, 2);
  assert.notEqual(sent[1].tag, tag);
});

test('the app-server client sends only the handshake and one read-only quota request', async t => {
  const local = await fixture(t);
  const fake = join(local, 'app-server.mjs');
  const requests = join(local, 'requests.json');
  await writeFile(fake, `
    import { createInterface } from 'node:readline';
    import { writeFileSync } from 'node:fs';
    const methods = [];
    for await (const line of createInterface({ input: process.stdin })) {
      const { id, method } = JSON.parse(line);
      methods.push(method);
      if (method === 'initialize') console.log(JSON.stringify({ id, result: {} }));
      if (method === 'account/rateLimits/read') {
        writeFileSync(process.argv[2], JSON.stringify(methods));
        console.log(JSON.stringify({ id, result: { rateLimits: { primary: { usedPercent: 70 } } } }));
      }
    }
  `);
  const result = await readAccountLimits(process.execPath, local, { args: [fake, requests] });
  assert.equal(accountWindows(result).windows[0].usedPercent, 70);
  assert.deepEqual(JSON.parse(await readFile(requests, 'utf8')), [
    'initialize', 'initialized', 'account/rateLimits/read',
  ]);
});

async function rootFixture(t) {
  const project = await fixture(t);
  const local = join(project, '.project-local');
  const schedule = join(project, 'project', 'schedule.json');
  const setStatus = status => writeJson(schedule, {
    chats: [{ alias: 'root' }, { alias: 'quota' }],
    tasks: [{ id: 'coordination', owner: 'root', status }, { id: 'quota', owner: 'quota', status: 'in-progress' }],
  });
  await setStatus('in-progress');
  await writeJson(join(local, 'chat-map.json'), { root: '00000000-0000-4000-8000-000000000001' });
  const paused = await observe(local, reading(81), () => {});
  const recovery = join(local, 'quota', 'recovery', paused.quotaPause.id);
  return { local, project, setStatus, recovery };
}

test('a live root wait receives one inbox delivery after the supervisor retries recovery', { timeout: 12_000 }, async t => {
  const { local, project, recovery } = await rootFixture(t);
  const quota = fileURLToPath(new URL('./quota.mjs', import.meta.url));
  const child = spawn(process.execPath, [quota, 'wait-root', project, 'coordination'], { windowsHide: true });
  let output = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const closed = new Promise(resolve => child.on('close', resolve));
  t.after(async () => {
    if (child.exitCode === null) child.kill();
    await closed;
  });
  child.stdin.end('Resume coordination from the test checkpoint.');
  const request = join(recovery, 'root-wait.json');
  for (let attempt = 0; attempt < 200 && !await readJson(request); attempt++) await delay(20);
  assert.ok(await readJson(request), stderr);
  assert.equal(child.exitCode, null);
  assert.equal(output, '');
  await assert.rejects(waitForRootRecovery(project, local, 'quota', 'Unrelated work'), /active root-owned task/);

  const inbox = join(recovery, 'root-inbox.json');
  await mkdir(inbox);
  const reopened = await observe(local, reading(80), () => {});
  await assert.rejects(publishRootRecovery(project, local, reopened));
  assert.equal(child.exitCode, null);
  await rm(inbox, { recursive: true });
  const later = await observe(local, reading(70), () => {});
  assert.deepEqual(later.quotaRecovery, reopened.quotaRecovery);
  await publishRootRecovery(project, local, later);
  await publishRootRecovery(project, local, later);

  assert.equal(await closed, 0, stderr);
  assert.deepEqual(JSON.parse(output), await readJson(join(recovery, 'root-claimed.json')));
  assert.match(await readFile(join(local, 'checkpoints', 'root.md'), 'utf8'), /test checkpoint/);
  await assert.rejects(waitForRootRecovery(project, local, 'coordination', ''), /already claimed/);
});

test('outages alone create no recovery event and completed root work receives no wake', { timeout: 10_000 }, async t => {
  const { local, project, setStatus, recovery } = await rootFixture(t);
  const outageOnly = await fixture(t);
  await observe(outageOnly, undefined, () => {});
  assert.equal((await observe(outageOnly, reading(50), () => {})).quotaRecovery, null);

  const result = assert.rejects(waitForRootRecovery(project, local, 'coordination', 'Fixture notes.', 10),
    /no longer eligible/);
  const request = join(recovery, 'root-wait.json');
  for (let attempt = 0; attempt < 100 && !await readJson(request); attempt++) await delay(10);
  assert.ok(await readJson(request));
  await setStatus('done');
  await result;
  const reopened = await observe(local, reading(70), () => {});
  await publishRootRecovery(project, local, reopened);
  assert.equal(await readJson(join(recovery, 'root-inbox.json')), null);
});

test('the Windows monitor task definition is valid and retries indefinitely', { skip: process.platform !== 'win32' }, () => {
  const script = fileURLToPath(new URL('./scheduled-task.test.ps1', import.meta.url));
  execFileSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
    { windowsHide: true, timeout: 20_000 });
});

test('a Windows project rejects overlapping monitor starts and accepts a replacement', { skip: process.platform !== 'win32', timeout: 15_000 }, async t => {
  const project = await fixture(t);
  const local = join(project, '.project-local');
  const quota = fileURLToPath(new URL('./quota.mjs', import.meta.url));
  const startMonitor = () => {
    // Node acts as a fake, unavailable app-server for this temp project.
    const child = spawn(process.execPath, [quota, 'monitor', project, process.execPath], { windowsHide: true });
    let error = '';
    child.stderr.setEncoding('utf8').on('data', chunk => { error += chunk; });
    const closed = new Promise(resolve => child.on('close', code => resolve({ code, error })));
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await closed;
    });
    return { child, closed };
  };

  const first = startMonitor();
  const gate = join(local, 'quota', 'gate.json');
  for (let attempt = 0; attempt < 200 && !await readJson(gate); attempt++) await delay(20);
  const initial = await readJson(gate);
  assert.equal(initial?.reason, 'unavailable');
  const alerts = join(local, 'quota', 'alerts.json');
  const receipts = { delivered: { fixture: null }, pending: {}, held: {} };
  await writeJson(alerts, receipts);
  const second = await startMonitor().closed;
  assert.equal(second.code, 1);
  assert.match(second.error, /EADDRINUSE/);
  assert.equal(first.child.exitCode, null);
  first.child.kill();
  await first.closed;

  const replacement = startMonitor();
  for (let attempt = 0; attempt < 200 && (await readJson(gate)).checkedAt === initial.checkedAt; attempt++) await delay(20);
  const refreshed = await readJson(gate);
  assert.equal(refreshed.reason, 'unavailable');
  assert.ok(Date.parse(refreshed.checkedAt) > Date.parse(initial.checkedAt));
  assert.deepEqual(await readJson(alerts), receipts);
  assert.equal(replacement.child.exitCode, null);
  replacement.child.kill();
  await replacement.closed;
});
