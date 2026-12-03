import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs, { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { accountWindows, checkGate, observe, readJson, saveCheckpoint } from './policy.mjs';

const windows = { skip: process.platform !== 'win32', timeout: 20_000 };
const isSharingError = error => ['EPERM', 'EACCES', 'EBUSY'].includes(error.code) && error.syscall === 'rename';
const now = new Date('2031-01-02T03:00:00Z');
const later = new Date(now.getTime() + 1_000);
const reading = usedPercent => accountWindows({ rateLimits: { primary: { usedPercent, windowDurationMins: 300,
  resetsAt: Date.parse('2031-01-02T08:00:00Z') / 1000 } } });

async function fixture(t) {
  const local = await mkdtemp(join(tmpdir(), 'chrovelleaf-quota-sharing-'));
  const holders = new Set();
  t.after(async () => {
    await Promise.all([...holders].map(holder => holder.release()));
    await rm(local, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
  });

  async function hold(file, share = 'Read') {
    const script = `
      $ErrorActionPreference = 'Stop'
      $file = [IO.File]::Open($env:QUOTA_SHARING_DEST, 'Open', 'Read', [IO.FileShare]$env:QUOTA_SHARING_MODE)
      try {
          [Console]::WriteLine('locked')
          $null = [Console]::ReadLine()
      } finally { $file.Dispose() }
    `;
    const holder = spawn('pwsh.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64')], {
      windowsHide: true, env: { ...process.env, QUOTA_SHARING_DEST: file, QUOTA_SHARING_MODE: share },
    });
    const done = new Promise((resolve, reject) => {
      holder.once('close', resolve);
      holder.once('error', reject);
    });
    // The close result can be awaited again by cleanup if a test stops before reading it.
    done.catch(() => {});
    let error = '';
    holder.stderr.setEncoding('utf8').on('data', chunk => { error += chunk; });
    holder.stdin.on('error', () => {});
    const guard = { async release() {
      holder.stdin.end('\n');
      assert.equal(await done, 0, error);
      holders.delete(guard);
    } };
    holders.add(guard);
    const lines = createInterface({ input: holder.stdout });
    const result = await lines[Symbol.asyncIterator]().next();
    lines.close();
    assert.equal(result.value, 'locked', error);
    return guard.release;
  }

  return { local, hold };
}

async function observeFirstConflict(file, onConflict, operation) {
  const original = fs.rename;
  let count = 0;
  fs.rename = async (source, destination) => {
    try { return await original(source, destination); }
    catch (error) {
      if (destination === file && isSharingError(error) && count++ === 0) await onConflict(error);
      throw error;
    }
  };
  syncBuiltinESMExports();
  try {
    const result = await operation();
    assert.ok(count > 0, 'The fixture must observe a real blocked replacement');
    return result;
  } finally {
    fs.rename = original;
    syncBuiltinESMExports();
  }
}

async function noTemporaryFiles(directory) {
  assert.deepEqual((await readdir(directory)).filter(name => name.endsWith('.tmp')), []);
}

async function waitForGateBlock(local, reason) {
  const deadline = performance.now() + 2_500;
  while (performance.now() < deadline) {
    const gate = await checkGate(local, later);
    if (gate.paused && gate.reason === reason) return gate;
    await delay(10);
  }
  throw new Error('The locked gate never closed dispatch');
}

test('a checkpoint replaces the complete old record after the conflicting handle closes', windows, async t => {
  const { local, hold } = await fixture(t);
  const directory = join(local, 'checkpoints');
  const file = join(directory, 'quota.md');
  await saveCheckpoint(local, 'quota', 'Previous resume location.', now);
  const previous = await readFile(file, 'utf8');
  const release = await hold(file);

  await observeFirstConflict(file, async () => {
    assert.equal(await readFile(file, 'utf8'), previous);
    await release();
  }, () => saveCheckpoint(local, 'quota', 'Next resume location.', later));
  assert.equal(await readFile(file, 'utf8'), `# quota checkpoint\n\nRecorded ${later.toISOString()}\n\nNext resume location.\n`);
  await noTemporaryFiles(directory);
});

test('a sustained supervisor checkpoint lock preserves its contents and the hard quota decision', windows, async t => {
  const { local, hold } = await fixture(t);
  const directory = join(local, 'checkpoints');
  const file = join(directory, 'quota-supervisor.md');
  const notifications = [];
  const notify = alert => notifications.push(alert);
  await observe(local, undefined, notify, now);
  const previous = await readFile(file, 'utf8');
  const release = await hold(file);

  const started = performance.now();
  await assert.rejects(observe(local, reading(82), notify, later), isSharingError);
  assert.ok(performance.now() - started < 5_000, 'The retained handle must not make replacement unbounded');
  assert.equal(await readFile(file, 'utf8'), previous);
  assert.equal((await checkGate(local, later)).reason, 'threshold');
  assert.deepEqual(notifications, []);
  await noTemporaryFiles(directory);
  await release();
});

test('a blocked gate pauses during a transient conflict and commits when the handle closes', windows, async t => {
  const { local, hold } = await fixture(t);
  const directory = join(local, 'quota');
  const file = join(directory, 'gate.json');
  await observe(local, reading(10), () => {}, now);
  const previous = await readFile(file, 'utf8');
  const release = await hold(file);
  const update = observe(local, reading(82), () => {}, later);
  update.catch(() => {});

  const block = await waitForGateBlock(local, 'threshold');
  assert.equal(block.blockingReason, 'threshold');
  assert.equal(await readFile(file, 'utf8'), previous);
  await release();
  assert.equal((await update).paused, true);
  assert.equal((await readJson(file)).reason, 'threshold');
  assert.equal(await readJson(join(directory, 'gate-write-block.json')), null);
  await noTemporaryFiles(directory);
});

test('a sustained gate lock preserves the last record but withholds dispatch until a successful publication', windows, async t => {
  const { local, hold } = await fixture(t);
  const directory = join(local, 'quota');
  const file = join(directory, 'gate.json');
  await observe(local, reading(10), () => {}, now);
  const previous = await readFile(file, 'utf8');
  const release = await hold(file);

  const started = performance.now();
  await assert.rejects(observe(local, reading(82), () => {}, later), isSharingError);
  assert.ok(performance.now() - started < 5_000);
  assert.equal(await readFile(file, 'utf8'), previous);
  const blocked = await checkGate(local, later);
  assert.equal(blocked.paused, true);
  assert.equal(blocked.reason, 'threshold');
  await noTemporaryFiles(directory);
  await release();

  const unavailable = await observe(local, undefined, () => {}, later);
  assert.equal(unavailable.blockingReason, 'threshold');
  const recovered = await observe(local, reading(30), () => {}, later);
  assert.equal(recovered.quotaRecovery.id, blocked.quotaPause.id);
  assert.equal((await checkGate(local, later)).paused, false);
  assert.equal(await readJson(join(directory, 'gate-write-block.json')), null);
});

test('an exclusive gate reader lock also withholds the prior open snapshot after unlock', windows, async t => {
  const { local, hold } = await fixture(t);
  const file = join(local, 'quota', 'gate.json');
  await observe(local, reading(10), () => {}, now);
  const previous = await readFile(file, 'utf8');
  const release = await hold(file, 'None');

  await assert.rejects(observe(local, reading(82), () => {}, later), { syscall: 'open' });
  await release();
  assert.equal(await readFile(file, 'utf8'), previous);
  assert.equal((await checkGate(local, later)).reason, 'threshold');
});

test('a locked alert ledger preserves the pending toast and its original tag for a retry', windows, async t => {
  const { local, hold } = await fixture(t);
  const directory = join(local, 'quota');
  const file = join(directory, 'alerts.json');
  await observe(local, reading(10), () => {}, now);
  const previous = await readFile(file, 'utf8');
  const attempted = [];
  const record = alert => attempted.push(alert.tag);
  const releaseBeforeToast = await hold(file);
  await assert.rejects(observe(local, reading(70), record, later), isSharingError);
  assert.deepEqual(attempted, []);
  assert.equal(await readFile(file, 'utf8'), previous);
  await releaseBeforeToast();

  let releaseAfterToast;
  let pending;
  await assert.rejects(observe(local, reading(70), async alert => {
    record(alert);
    pending = await readFile(file, 'utf8');
    releaseAfterToast = await hold(file);
  }, later), isSharingError);
  assert.equal(await readFile(file, 'utf8'), pending);
  assert.equal((await readJson(file)).pending[attempted[0]].tag, attempted[0]);
  await releaseAfterToast();
  await observe(local, reading(70), record, later);
  assert.equal(attempted.length, 2);
  assert.equal(attempted[0], attempted[1]);
  await noTemporaryFiles(directory);
});
