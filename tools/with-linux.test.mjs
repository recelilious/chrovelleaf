import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { writeJson } from './quota/policy.mjs';

const platform = { skip: process.platform !== 'win32', timeout: 25_000 };
const workload = 'printf "%s" "test argument"; exit 23';

async function waitFor(condition) {
  const deadline = Date.now() + 10_000;
  do {
    if (condition()) return;
    await delay(30);
  } while (Date.now() < deadline);
  throw new Error('Fixture did not reach the expected boundary');
}

function fixture(t, graceMs = 10_000) {
  const root = mkdtempSync(join(tmpdir(), 'chrovelleaf-linux-queue-'));
  const local = join(root, '.project-local');
  const slot = `Local\\Chrovelleaf.QueueFixture.${randomUUID()}`;
  const active = new Set();
  t.after(async () => {
    for (const run of active) run.child.kill();
    await Promise.all([...active].map(run => run.done));
    rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
  });
  mkdirSync(join(root, 'tools', 'quota'), { recursive: true });
  mkdirSync(join(local, 'quota'), { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: root });
  writeFileSync(join(local, 'chat-map.json'), '{}');
  writeFileSync(join(root, 'tools', 'with-linux.ps1'), readFileSync(new URL('./with-linux.ps1', import.meta.url), 'utf8')
    .replaceAll('Local\\Chrovelleaf.Fedora', slot)
    .replace('FromSeconds(90)', `FromMilliseconds(${graceMs})`)
    .replace('FromSeconds(15)', 'FromMilliseconds(100)')
    .replace('FromSeconds(5)', 'FromMilliseconds(40)'));
  copyFileSync(new URL('./quota/policy.mjs', import.meta.url), join(root, 'tools', 'quota', 'policy.mjs'));

  // This adapter uses the real gate reader and records each observation. The optional first
  // read models the gate changing just as the fixture launcher takes ownership of the slot.
  writeFileSync(join(root, 'tools', 'quota', 'quota.mjs'), `
    import { appendFileSync, existsSync, readFileSync } from 'node:fs';
    import { setTimeout as delay } from 'node:timers/promises';
    import { checkGate } from './policy.mjs';
    const log = process.env.QUEUE_FIXTURE_LOG;
    const fresh = process.env.QUEUE_FIXTURE_FIRST_OPEN && !existsSync(log);
    if (process.env.QUEUE_FIXTURE_STALL && existsSync(log) && readFileSync(log, 'utf8').includes('unavailable')) {
      appendFileSync(log, 'stalled\\n');
      await delay(60_000);
    }
    const gate = fresh ? { paused: false, checkedAt: new Date().toISOString() }
      : await checkGate(process.env.QUEUE_FIXTURE_LOCAL);
    appendFileSync(log, (gate.paused ? gate.reason : 'open') + '\\n');
    console.log(JSON.stringify(gate));
    process.exitCode = gate.paused ? 75 : 0;
  `);
  writeFileSync(join(root, 'launch.ps1'), `
    $ErrorActionPreference = 'Stop'
    $PSNativeCommandUseErrorActionPreference = $true
    function wsl.exe {
        ConvertTo-Json -InputObject @($args) -Compress | Add-Content -LiteralPath $env:QUEUE_FIXTURE_WORK
        $global:LASTEXITCODE = 23
    }
    & (Join-Path $PSScriptRoot 'tools/with-linux.ps1') -BuildOnly -Worktree $PSScriptRoot -Command $env:QUEUE_FIXTURE_COMMAND
    exit $LASTEXITCODE
  `);
  writeFileSync(join(root, 'mutex.ps1'), `
    param([string]$Name, [string]$Ready, [string]$Release)
    $mutex = [Threading.Mutex]::new($false, $Name)
    $owned = $false
    try {
        try { $owned = $mutex.WaitOne([TimeSpan]::FromSeconds(3)) }
        catch [Threading.AbandonedMutexException] { $owned = $true }
        if (-not $owned) { exit 88 }
        if ($Ready) { [IO.File]::WriteAllText($Ready, 'owned') }
        while ($Release -and -not (Test-Path -LiteralPath $Release)) { Start-Sleep -Milliseconds 25 }
    } finally {
        if ($owned) { $mutex.ReleaseMutex() }
        $mutex.Dispose()
    }
  `);

  function start(script, args = [], extraEnv = {}) {
    const child = spawn('pwsh.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', script, ...args],
      { cwd: root, env: { ...process.env, ...extraEnv }, windowsHide: true });
    let error = '';
    child.stderr.setEncoding('utf8').on('data', chunk => { error += chunk; });
    child.stdout.resume();
    const done = new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', code => { active.delete(run); resolve({ code, error }); });
    });
    const run = { child, done };
    active.add(run);
    return run;
  }

  const work = join(local, 'work.jsonl');
  const log = join(local, 'gate-reads');
  const lines = file => existsSync(file) ? readFileSync(file, 'utf8').trim().split(/\r?\n/) : [];
  return {
    reads: () => lines(log),
    commands: () => lines(work).map(line => JSON.parse(line)),
    launcher: (firstOpen, stall) => start('launch.ps1', [], { QUEUE_FIXTURE_LOG: log, QUEUE_FIXTURE_WORK: work,
      QUEUE_FIXTURE_LOCAL: local, QUEUE_FIXTURE_COMMAND: workload, QUEUE_FIXTURE_FIRST_OPEN: firstOpen ? '1' : '',
      QUEUE_FIXTURE_STALL: stall ? '1' : '' }),
    probe: () => start('mutex.ps1', ['-Name', `${slot}.Build`]).done,
    async hold() {
      const ready = join(local, `${randomUUID()}.ready`);
      const release = `${ready}.release`;
      const holder = start('mutex.ps1', ['-Name', `${slot}.Build`, '-Ready', ready, '-Release', release]);
      await waitFor(() => existsSync(ready));
      return async () => {
        writeFileSync(release, 'release');
        assert.equal((await holder.done).code, 0);
      };
    },
    async gate(reason, fields = {}) {
      const checkedAt = new Date().toISOString();
      for (let attempt = 0; ; attempt++) {
        try {
          await writeJson(join(local, 'quota', 'gate.json'), { paused: reason !== null, checkedAt,
            reason, pauseSince: reason ? checkedAt : null, blockingReason: null, ...fields });
          return;
        } catch (error) {
          if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
          await delay(20);
        }
      }
    },
  };
}

test('a contended queue survives unavailable and preserves the workload exit code', platform, async t => {
  const f = fixture(t);
  await f.gate(null);
  const release = await f.hold();
  const launcher = f.launcher();
  await waitFor(() => f.reads().includes('open'));
  await f.gate('unavailable');
  await waitFor(() => f.reads().includes('unavailable'));
  assert.deepEqual(f.commands(), []);
  await f.gate(null);
  await waitFor(() => f.reads().slice(f.reads().indexOf('unavailable') + 1).includes('open'));
  assert.deepEqual(f.commands(), []);
  await release();
  const result = await launcher.done;
  assert.equal(result.code, 23, result.error);
  assert.equal(f.commands().length, 1);
  assert.equal(f.commands()[0].at(-1), workload);
  assert.match(f.commands()[0].at(-4), /CARGO_TARGET_DIR/);
  assert.equal((await f.probe()).code, 0);
});

test('stale revalidation releases an acquired slot and reacquires before launching', platform, async t => {
  const f = fixture(t);
  await f.gate(null, { checkedAt: new Date(Date.now() - 600_000).toISOString() });
  const launcher = f.launcher(true);
  await waitFor(() => f.reads().includes('no-fresh-reading'));
  const release = await f.hold();
  assert.deepEqual(f.commands(), []);
  await f.gate(null);
  await waitFor(() => f.reads().slice(f.reads().indexOf('no-fresh-reading') + 1).includes('open'));
  assert.deepEqual(f.commands(), []);
  await release();
  const result = await launcher.done;
  assert.equal(result.code, 23, result.error);
  assert.equal(f.commands().length, 1);
});

test('initial closure and hard quota decisions exit immediately without launching', platform, async t => {
  for (const [reason, fields, queued] of [
    ['unavailable', {}, false], ['threshold', {}, true], ['backend', {}, true],
    ['unavailable', { blockingReason: 'backend' }, true],
    ['unavailable', { quotaPause: { id: 'earlier-threshold' }, blockingReason: null }, true],
    ['unavailable', { blockingReason: undefined, pauseSince: new Date(Date.now() - 60_000).toISOString() }, true],
  ]) {
    const f = fixture(t);
    await f.gate(reason, fields);
    const result = await f.launcher(queued).done;
    assert.equal(result.code, 75, result.error);
    assert.equal(f.reads().length, queued ? 2 : 1);
    assert.deepEqual(f.commands(), []);
    assert.equal((await f.probe()).code, 0);
  }
});

test('a queued helper can recheck an unavailable episode from the older gate format', platform, async t => {
  const f = fixture(t);
  const pauseSince = new Date().toISOString();
  await f.gate('unavailable', { blockingReason: undefined, pauseSince, checkedAt: pauseSince });
  const launcher = f.launcher(true);
  await waitFor(() => f.reads().includes('unavailable'));
  await f.gate('unavailable', { blockingReason: undefined, pauseSince });
  await waitFor(() => f.reads().filter(reason => reason === 'unavailable').length >= 2);
  assert.deepEqual(f.commands(), []);
  await f.gate(null);
  const result = await launcher.done;
  assert.equal(result.code, 23, result.error);
  assert.equal(f.commands().length, 1);
});

test('persistent unavailability times out with status 75 and leaves the slot available', platform, async t => {
  const f = fixture(t, 2_500);
  await f.gate('unavailable');
  const result = await f.launcher(true).done;
  assert.equal(result.code, 75, result.error);
  assert.ok(f.reads().filter(reason => reason === 'unavailable').length >= 2);
  assert.deepEqual(f.commands(), []);
  assert.equal((await f.probe()).code, 0);
});

test('a hung local gate probe cannot extend the grace period or launch work', platform, async t => {
  const f = fixture(t, 2_500);
  await f.gate('unavailable');
  const start = Date.now();
  const result = await f.launcher(true, true).done;
  assert.equal(result.code, 75, result.error);
  assert.ok(f.reads().includes('stalled'));
  assert.ok(Date.now() - start < 10_000);
  assert.deepEqual(f.commands(), []);
  assert.equal((await f.probe()).code, 0);
});

test('cancelling a transient wait launches no work and leaves the slot available', platform, async t => {
  const f = fixture(t);
  await f.gate('unavailable');
  const launcher = f.launcher(true);
  await waitFor(() => f.reads().filter(reason => reason === 'unavailable').length >= 2);
  launcher.child.kill();
  assert.notEqual((await launcher.done).code, 0);
  assert.deepEqual(f.commands(), []);
  assert.equal((await f.probe()).code, 0);
});
