import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { recordProcess, recordedProcessIsLive } from './local-ci-process.mjs';

const hasBirthIdentity = ['linux', 'win32'].includes(process.platform);

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'chrovelleaf-local-ci-'));
  const state = join(cwd, '.project-local');
  const active = new Set();
  t.after(async () => {
    if (active.size) {
      writeFileSync(join(state, 'release'), 'release');
      for (const run of active) run.child.kill();
      await Promise.all([...active].map(run => run.done));
    }
    rmSync(cwd, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
  });
  const dir = join(state, 'ci');
  const gate = join(state, 'quota', 'gate.json');
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  for (const path of ['tools/quota', 'project', '.project-local/quota']) mkdirSync(join(cwd, path), { recursive: true });
  for (const path of ['local-ci.mjs', 'local-ci-receipt.mjs', 'local-ci-process.mjs', 'quota/policy.mjs']) {
    copyFileSync(new URL(`./${path}`, import.meta.url), join(cwd, 'tools', path));
  }
  writeFileSync(join(cwd, '.gitignore'), '/.project-local/\n');
  const checks = ['first', 'skip', 'partial', 'last'].map(name => ({ name, program: 'node', args: ['case.mjs', name] }));
  checks[1].platform = process.platform === 'win32' ? 'linux' : 'win32';
  writeFileSync(join(cwd, 'project', 'local-ci.json'), JSON.stringify(checks));
  writeFileSync(join(cwd, 'case.mjs'), `
    import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { setTimeout as delay } from 'node:timers/promises';
    const name = process.argv[2];
    const mode = process.env.LOCAL_CI_FIXTURE_MODE;
    const local = process.env.LOCAL_CI_FIXTURE_STATE;
    appendFileSync(join(local, process.env.LOCAL_CI_FIXTURE_LOG), name + '\\n');
    if (mode === 'pause' && name === 'first') writeFileSync(join(local, 'quota', 'gate.json'),
      JSON.stringify({ paused: true, checkedAt: new Date().toISOString(), reason: 'fixture' }));
    if (mode === 'dirty' && name === 'partial') writeFileSync('unexpected.txt', 'dirty');
    if (mode === 'fail' && name === 'partial') process.exit(1);
    if (mode === 'hold' && name === 'partial') {
      writeFileSync(join(local, 'held'), String(process.pid));
      while (!existsSync(join(local, 'release'))) await delay(25);
    }
  `);
  writeFileSync(join(cwd, 'api'), `
    const fs = require('node:fs');
    const state = process.argv.find(arg => arg.startsWith('state='));
    const commit = process.argv.find(arg => arg.startsWith('repos/')).split('/').at(-1);
    const dir = '.project-local/ci/' + commit;
    const receipts = fs.readdirSync(dir).filter(name => name.endsWith('.json'));
    const complete = receipts.some(name => {
      const evidence = JSON.parse(fs.readFileSync(dir + '/' + name, 'utf8'));
      return ['complete', 'verified'].includes(evidence.status) && evidence.checks.length === 4 && !evidence.active;
    });
    fs.appendFileSync('.project-local/github.log', JSON.stringify({ state, complete, args: process.argv.slice(2) }) + '\\n');
    if (state === 'state=success' && process.env.LOCAL_CI_FIXTURE_MODE === 'report-interrupt') {
      process.kill(process.ppid, 'SIGKILL');
    }
  `);
  git('init', '-q', '-b', 'main');
  git('config', 'core.autocrlf', 'false');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false',
    'commit', '-qm', 'Local CI fixture');
  const commit = git('rev-parse', 'HEAD');
  const evidenceDir = join(dir, commit);
  const receipt = id => join(evidenceDir, `${id}.json`);
  const read = id => JSON.parse(readFileSync(receipt(id), 'utf8'));
  function writeSigned(evidence) {
    const signature = createHmac('sha256', readFileSync(join(dir, 'receipt-key')))
      .update(JSON.stringify(evidence)).digest('hex');
    writeFileSync(receipt(evidence.id), JSON.stringify({ ...evidence, signature }));
  }
  const writeGate = paused => writeFileSync(gate, JSON.stringify({ paused, checkedAt: new Date().toISOString() }));
  const log = (name = 'cases.log') => existsSync(join(state, name))
    ? readFileSync(join(state, name), 'utf8').trim().split('\n') : [];

  function start({ args = [], mode = '', name = 'cases.log', ghBin, checkout = cwd } = {}) {
    const env = { ...process.env, LOCAL_CI_FIXTURE_MODE: mode, LOCAL_CI_FIXTURE_LOG: name, LOCAL_CI_FIXTURE_STATE: state };
    if (ghBin) env[Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH'] =
      ghBin + delimiter + process.env.PATH;
    const child = spawn(process.execPath, ['tools/local-ci.mjs', ...args], { cwd: checkout, env, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    const done = new Promise(resolve => child.on('close', (status, signal) => {
      active.delete(run);
      resolve({ status, signal, stdout, stderr, id: stdout.match(/Local CI run ([0-9a-f-]+)/)?.[1] });
    }));
    const run = { child, done };
    active.add(run);
    return run;
  }

  return { cwd, state, dir, evidenceDir, commit, git, read, receipt, writeGate, writeSigned, log, start,
    run: parameters => start(parameters).done };
}

async function waitFor(observe) {
  for (let attempt = 0; attempt < 250; attempt++) {
    const observed = observe();
    if (observed) return observed;
    await delay(20);
  }
  throw new Error('Fixture did not reach the expected boundary');
}

test('fresh concurrent runs persist independent complete receipts and preserve platform skips', async t => {
  const f = fixture(t);
  const attempts = [f.start({ name: 'a.log' }), f.start({ name: 'b.log' })];
  let verifiedSnapshots = 0;
  while (attempts.some(({ child }) => child.exitCode === null && child.signalCode === null)) {
    if (existsSync(f.evidenceDir)) {
      for (const file of readdirSync(f.evidenceDir).filter(name => name.endsWith('.json'))) {
        const { signature, ...snapshot } = f.read(file.slice(0, -5));
        const hash = createHmac('sha256', readFileSync(join(f.dir, 'receipt-key')))
          .update(JSON.stringify(snapshot)).digest('hex');
        assert.equal(signature, hash);
        verifiedSnapshots++;
      }
    }
    await delay(15);
  }
  assert.ok(verifiedSnapshots > 1);
  const results = await Promise.all(attempts.map(attempt => attempt.done));
  assert.equal(new Set(results.map(result => result.id)).size, 2);
  for (const result of results) {
    assert.equal(result.status, 0, result.stderr);
    assert.equal(f.read(result.id).status, 'complete');
    assert.deepEqual(f.read(result.id).checks.map(item => item.result), ['passed', 'other-platform', 'passed', 'passed']);
  }
  assert.deepEqual(f.log('a.log'), ['first', 'partial', 'last']);
  assert.deepEqual(f.log('b.log'), f.log('a.log'));
  assert.equal(readFileSync(join(f.dir, 'receipt-key')).length, 32);
  assert.equal(readdirSync(f.evidenceDir).length, 2);
  const completed = await f.run({ args: ['--resume', results[0].id] });
  assert.match(completed.stderr, /run is not resumable/);
});

test('a hard interruption preserves the complete prefix and reruns the in-flight case', { timeout: 20_000 }, async t => {
  const f = fixture(t);
  const run = f.start({ mode: 'hold' });
  const release = join(f.state, 'release');
  const id = await waitFor(() => {
    if (!existsSync(join(f.state, 'held'))) return null;
    const [file] = readdirSync(f.evidenceDir).filter(name => name.endsWith('.json'));
    const id = file?.slice(0, -5);
    return id && f.read(id).active?.pid ? id : null;
  });
  const original = readFileSync(f.receipt(id), 'utf8');
  assert.deepEqual(f.read(id).checks.map(check => check.name), ['first', 'skip']);
  assert.equal(f.read(id).active.name, 'partial');
  if (hasBirthIdentity) {
    assert.equal(typeof f.read(id).owner.birth, 'string');
    assert.equal(typeof f.read(id).active.birth, 'string');
  }

  const overlap = await f.run({ args: ['--resume', id] });
  assert.match(overlap.stderr, /unfinished check is still running/);
  const exited = new Promise(resolve => run.child.once('exit', resolve));
  run.child.kill('SIGKILL');
  await exited;
  if (recordedProcessIsLive(f.read(id).active)) {
    const orphan = await f.run({ args: ['--resume', id] });
    assert.match(orphan.stderr, /unfinished check is still running/);
  }
  writeFileSync(release, 'release');
  assert.notEqual((await run.done).status, 0);

  const linked = join(f.state, 'linked');
  f.git('worktree', 'add', '-q', '--detach', linked, f.commit);
  const resumed = await f.run({ args: ['--resume', id], checkout: linked });
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.match(resumed.stdout, /Reusing 2 of 4 cases/);
  assert.equal(f.read(resumed.id).resumedFrom, id);
  assert.equal(f.read(resumed.id).status, 'complete');
  assert.equal(existsSync(join(linked, '.project-local', 'ci')), false);
  assert.equal(readFileSync(f.receipt(id), 'utf8'), original);
  assert.deepEqual(f.log(), ['first', 'partial', 'partial', 'last']);
});

test('a reused PID differs from the recorded writer and child instances', { timeout: 30_000, skip: !hasBirthIdentity }, async t => {
  const f = fixture(t);
  const failed = await f.run({ mode: 'fail' });
  assert.notEqual(failed.status, 0);
  const { signature, ...source } = f.read(failed.id);
  const args = ['--resume', failed.id];
  const current = recordProcess(process.pid);
  assert.equal(typeof current.birth, 'string');
  const previous = { ...current, birth: current.birth.replace(/\d+$/, ticks => String(BigInt(ticks) - 1n)) };
  source.status = 'running';
  source.active.result = 'running';

  // With the same numeric PID, either matching birth is sufficient to refuse overlap.
  for (const [owner, active] of [[current, previous], [previous, current]]) {
    f.writeSigned({ ...source, owner: { ...source.owner, ...owner }, active: { ...source.active, ...active } });
    const blocked = await f.run({ args });
    assert.match(blocked.stderr, /unfinished check is still running/);
  }
  f.writeSigned({ ...source, owner: { ...source.owner, ...previous }, active: { ...source.active, ...previous } });
  const resumed = await f.run({ args });
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.match(resumed.stdout, /Reusing 2 of 4 cases/);
  assert.deepEqual(f.log(), ['first', 'partial', 'partial', 'last']);
});

test('a gate closure keeps the durable boundary and fails both an initial and an in-progress run', async t => {
  const f = fixture(t);
  const block = join(f.state, 'quota', 'gate-write-block.json');
  writeFileSync(block, JSON.stringify({ paused: true, checkedAt: new Date().toISOString(), reason: 'threshold' }));
  const blocked = await f.run();
  assert.notEqual(blocked.status, 0);
  assert.equal(f.read(blocked.id).status, 'paused');
  assert.deepEqual(f.read(blocked.id).checks, []);
  assert.deepEqual(f.log(), []);

  rmSync(block);
  f.writeGate(false);
  const paused = await f.run({ mode: 'pause' });
  assert.notEqual(paused.status, 0);
  assert.equal(f.read(paused.id).status, 'paused');
  assert.deepEqual(f.read(paused.id).checks.map(check => check.name), ['first']);
  f.writeGate(false);
  const resumed = await f.run({ args: ['--resume', paused.id] });
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.match(resumed.stdout, /Reusing 1 of 4 cases/);
  assert.deepEqual(f.log(), ['first', 'partial', 'last']);
});

test('failed attempts can resume but dirty, altered, out-of-scope and invalid prefixes are rejected', async t => {
  const f = fixture(t);
  const failed = await f.run({ mode: 'fail' });
  assert.notEqual(failed.status, 0);
  const original = f.read(failed.id);
  assert.equal(original.status, 'failed');
  assert.equal(original.active.result, 'failed');
  const args = ['--resume', failed.id];
  const altered = (change, sign = true) => {
    const { signature, ...value } = structuredClone(original);
    change(value);
    if (sign) f.writeSigned(value);
    else writeFileSync(f.receipt(failed.id), JSON.stringify({ ...value, signature }));
  };
  altered(value => { value.checks[0].elapsedMs++; }, false);
  assert.match((await f.run({ args })).stderr, /authentication failed/);
  for (const mismatch of [{ platform: 'different' }, { planHash: 'outdated' }, { commit: 'different' }]) {
    altered(value => Object.assign(value, mismatch));
    assert.match((await f.run({ args })).stderr, /does not match the current commit, platform or ordered checks/);
  }
  altered(value => value.checks.reverse());
  assert.match((await f.run({ args })).stderr, /complete ordered prefix/);
  altered(value => { value.active.index++; });
  assert.match((await f.run({ args })).stderr, /incompatible unfinished check/);
  altered(value => { value.resumable = false; });
  assert.match((await f.run({ args })).stderr, /original run did not remain on a clean commit/);

  writeFileSync(f.receipt(failed.id), JSON.stringify(original));
  const dirty = join(f.cwd, 'local-edit.txt');
  writeFileSync(dirty, 'dirty');
  assert.match((await f.run({ args })).stderr, /require a clean reviewed commit/);
  const unreported = await f.run();
  assert.equal(unreported.status, 0, unreported.stderr);
  assert.equal(f.read(unreported.id).resumable, false);
  rmSync(dirty);
  const resumed = await f.run({ args });
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.match(resumed.stdout, /Reusing 2 of 4 cases/);
});

test('--report retains commit statuses and records a complete clean suite before posting success', async t => {
  const f = fixture(t);
  const ghBin = join(f.state, 'bin');
  mkdirSync(ghBin);
  copyFileSync(process.execPath, join(ghBin, process.platform === 'win32' ? 'gh.exe' : 'gh'));
  const changed = await f.run({ args: ['--report'], mode: 'dirty', ghBin });
  assert.notEqual(changed.status, 0);
  assert.equal(f.read(changed.id).resumable, false);
  rmSync(join(f.cwd, 'unexpected.txt'));
  const valid = await f.run({ args: ['--report'], ghBin });
  assert.equal(valid.status, 0, valid.stderr);
  const requests = f.log('github.log').map(line => JSON.parse(line));
  assert.deepEqual(requests.map(({ state, complete }) => [state, complete]), [
    ['state=pending', false], ['state=failure', false], ['state=pending', false], ['state=success', true],
  ]);
  const context = process.platform === 'win32' ? 'local/verification' : `local/verification/${process.platform}`;
  assert.ok(requests.every(entry => entry.args.includes(`context=${context}`) &&
    entry.args.includes(`repos/recelilious/chrovelleaf/statuses/${f.commit}`)));
});

test('a reporting interruption can reuse the entire verified suite', { timeout: 20_000 }, async t => {
  const f = fixture(t);
  const ghBin = join(f.state, 'bin');
  mkdirSync(ghBin);
  copyFileSync(process.execPath, join(ghBin, process.platform === 'win32' ? 'gh.exe' : 'gh'));
  const interrupted = await f.run({ args: ['--report'], mode: 'report-interrupt', ghBin });
  assert.notEqual(interrupted.status, 0);
  assert.equal(f.read(interrupted.id).status, 'verified');
  const resumed = await f.run({ args: ['--resume', interrupted.id, '--report'], ghBin });
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.match(resumed.stdout, /Reusing 4 of 4 cases/);
  assert.equal(f.read(resumed.id).status, 'complete');
  assert.deepEqual(f.log(), ['first', 'partial', 'last']);
});
