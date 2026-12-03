import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { receiptStore } from './local-ci-receipt.mjs';
import { recordProcess } from './local-ci-process.mjs';
import { checkGate } from './quota/policy.mjs';

const git = args => execFileSync('git', args, { encoding: 'utf8' }).trim();
const { values: options } = parseArgs({ options: { report: { type: 'boolean' }, resume: { type: 'string' } } });
const platform = process.platform;
const statusContext = platform === 'win32' ? 'local/verification' : 'local/verification/' + platform;
const sha = git(['rev-parse', 'HEAD']);
const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir']);
const local = resolve(common, '..', '.project-local');
const gatePath = join(local, 'quota', 'gate.json');
const gateBlockPath = join(local, 'quota', 'gate-write-block.json');
const checks = JSON.parse(readFileSync('project/local-ci.json', 'utf8'));
if (!Array.isArray(checks) || !checks.length || !checks.every(check => typeof check?.name === 'string' &&
    typeof check.program === 'string' && Array.isArray(check.args) && check.args.every(arg => typeof arg === 'string') &&
    (check.platform === undefined || (typeof check.platform === 'string' && check.platform.length > 0)))) {
  throw new Error('Invalid local CI check plan');
}
const receipts = receiptStore(join(local, 'ci'), sha, platform, process.arch, checks);

class GateClosed extends Error {}

async function requireOpenGate() {
  if (existsSync(gatePath) || existsSync(gateBlockPath) || existsSync(join(local, 'chat-map.json'))) {
    const gate = await checkGate(local);
    if (gate.paused) throw new GateClosed('Project quota gate closed: ' + gate.reason);
  }
}

function cleanWorkspace() {
  if (git(['rev-parse', 'HEAD']) !== sha) throw new Error('The checked commit changed during validation');
  return !git(['status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none']);
}

function report(state, description) {
  execFileSync('gh', ['api', '--method', 'POST', 'repos/recelilious/chrovelleaf/statuses/' + sha,
    '-f', 'context=' + statusContext, '-f', 'state=' + state, '-f', 'description=' + description],
  { stdio: ['ignore', 'ignore', 'inherit'] });
}

function execute(check, recordPid) {
  return new Promise((done, reject) => {
    const child = spawn(check.program === 'node' ? process.execPath : check.program, check.args, { stdio: 'inherit' });
    let saveError;
    child.once('error', reject);
    child.once('close', (status, signal) => {
      if (saveError) reject(saveError);
      else if (status === 0) done();
      else reject(new Error(`${check.name} failed (${signal ?? `exit ${status}`})`));
    });
    try {
      if (child.pid) recordPid(child.pid);
    } catch (error) {
      saveError = error;
      child.kill();
    }
  });
}

async function main() {
  const strict = options.report || options.resume !== undefined;
  const clean = cleanWorkspace();
  if (strict && !clean) throw new Error('Reporting and resuming require a clean reviewed commit');
  const source = options.resume === undefined ? null : receipts.load(options.resume);
  const evidence = receipts.start(source, clean);
  console.log(`Local CI run ${evidence.id}`);
  if (source) console.log(`Reusing ${evidence.checks.length} of ${checks.length} cases from ${source.id}`);

  function verifyWorkspace() {
    try {
      if (cleanWorkspace()) return;
    } catch (error) {
      evidence.resumable = false;
      throw error;
    }
    evidence.resumable = false;
    if (strict) throw new Error('Reporting and resuming require the clean reviewed commit throughout validation');
  }

  let reportStarted = false;
  try {
    await requireOpenGate();
    verifyWorkspace();
    if (options.report) {
      report('pending', 'Running reviewed checks on the local host');
      reportStarted = true;
    }
    for (let index = evidence.checks.length; index < checks.length; index++) {
      const check = checks[index];
      await requireOpenGate();
      verifyWorkspace();
      if (check.platform && check.platform !== platform) {
        evidence.checks.push({ index, name: check.name, result: 'other-platform', platform: check.platform });
      } else {
        const start = Date.now();
        evidence.active = { index, name: check.name, result: 'running', started: new Date(start).toISOString() };
        receipts.save(evidence);
        await execute(check, pid => {
          Object.assign(evidence.active, recordProcess(pid));
          receipts.save(evidence);
        });
        verifyWorkspace();
        evidence.checks.push({ index, name: check.name, result: 'passed', elapsedMs: Math.max(0, Date.now() - start) });
        evidence.active = null;
      }
      receipts.save(evidence);
    }
    await requireOpenGate();
    verifyWorkspace();
    evidence.status = reportStarted ? 'verified' : 'complete';
    evidence.finished = new Date().toISOString();
    receipts.save(evidence);
    if (reportStarted) {
      await requireOpenGate();
      verifyWorkspace();
      report('success', 'All configured local checks passed');
      evidence.status = 'complete';
      receipts.save(evidence);
    }
  } catch (error) {
    if (evidence.active) {
      evidence.active.result = 'failed';
      evidence.active.elapsedMs = Math.max(0, Date.now() - Date.parse(evidence.active.started));
    }
    // A failed check can leave tracked or untracked files behind.
    try { verifyWorkspace(); } catch { /* Keep the original failure. */ }
    evidence.status = error instanceof GateClosed ? 'paused' : 'failed';
    evidence.finished = new Date().toISOString();
    receipts.save(evidence);
    if (reportStarted) report('failure', 'Local verification did not complete successfully');
    throw error;
  }
}

await main();
