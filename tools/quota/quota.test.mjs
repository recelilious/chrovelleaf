import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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
    },
  });
  assert.deepEqual(windows.map(({ id, slot, usedPercent }) => [id, slot, usedPercent]), [
    ['base', 'primary', 12], ['base', 'secondary', 27], ['additional', 'primary', 88],
  ]);
  assert.equal(windows[1].minutes, null);
  assert.equal(windows[1].resetAt, null);
  assert.throws(() => accountWindows({ rateLimits: { primary: window(-1) } }), /Invalid/);
  assert.throws(() => accountWindows({ rateLimits: {} }), /No app-server quota windows/);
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
  assert.equal((await checkGate(local, outage)).pauseSince, time.toISOString());
  await saveCheckpoint(local, 'quota', 'Resume from the isolated fixture.', outage);
  assert.match(await readFile(join(local, 'checkpoints', 'quota.md'), 'utf8'), /isolated fixture/);
  await assert.rejects(saveCheckpoint(local, '../quota', 'Invalid alias'), /project chat alias/);
  await assert.rejects(saveCheckpoint(local, 'quota-supervisor', 'Reserved alias'), /project chat alias/);

  const recovered = new Date(time.getTime() + 120_000);
  assert.equal((await observe(local, reading(22, reset, false), notify, recovered)).reason, 'backend');
  assert.equal((await observe(local, reading(80, reset, true), notify, recovered)).recoveredAt, recovered.toISOString());
  assert.equal((await checkGate(local, recovered)).paused, false);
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
  assert.deepEqual(delivered, failures);
  await observe(local, reading(92), notify, time);
  assert.equal(delivered.length, 2);
  await observe(local, reading(81, reset + 18_000), notify, time);
  assert.equal(new Set(delivered).size, 4);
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

test('a Windows project has one monitor writer', { skip: process.platform !== 'win32', timeout: 10_000 }, async t => {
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
      if (child.exitCode === null) child.kill();
      await closed;
    });
    return { child, closed };
  };

  const first = startMonitor();
  const gate = join(local, 'quota', 'gate.json');
  for (let attempt = 0; attempt < 200 && !await readJson(gate); attempt++) await delay(20);
  assert.equal((await readJson(gate))?.reason, 'unavailable');
  const second = await startMonitor().closed;
  assert.equal(second.code, 1);
  assert.match(second.error, /EADDRINUSE/);
  assert.equal(first.child.exitCode, null);
  first.child.kill();
  await first.closed;
});
