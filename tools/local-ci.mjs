import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkGate } from './quota/policy.mjs';

const run = (file, args) => execFileSync(file, args, {encoding: 'utf8'}).trim();
const reporting = process.argv.includes('--report');
const statusContext = process.platform === 'win32' ? 'local/verification' : 'local/verification/' + process.platform;
const sha = run('git', ['rev-parse', 'HEAD']);
const common = run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir']);
const local = resolve(common, '..', '.project-local');
const gatePath = join(local, 'quota', 'gate.json');
const checks = JSON.parse(readFileSync('project/local-ci.json', 'utf8'));
const evidence = {commit: sha, started: new Date().toISOString(), platform: process.platform, checks: []};

async function requireOpenGate() {
  if (existsSync(gatePath) || existsSync(join(local, 'chat-map.json'))) {
    const gate = await checkGate(local);
    if (gate.paused) throw new Error('Project quota gate closed: ' + gate.reason);
  }
}

function requireCleanCommit() {
  if (run('git', ['status', '--porcelain']) || run('git', ['rev-parse', 'HEAD']) !== sha) {
    throw new Error('Reporting requires the clean reviewed commit throughout validation.');
  }
}

function report(state, description) {
  if (reporting) {
    execFileSync('gh', ['api', '--method', 'POST', 'repos/recelilious/chrovelleaf/statuses/' + sha,
      '-f', 'context=' + statusContext, '-f', 'state=' + state, '-f', 'description=' + description],
      {stdio: ['ignore', 'ignore', 'inherit']});
  }
}

await requireOpenGate();
if (reporting) requireCleanCommit();
report('pending', 'Running reviewed checks on the local host');
try {
  for (const check of checks) {
    if (check.platform && check.platform !== process.platform) {
      evidence.checks.push({name: check.name, result: 'other-platform', platform: check.platform});
      continue;
    }
    await requireOpenGate();
    const start = Date.now();
    const record = {name: check.name, result: 'failed'};
    evidence.checks.push(record);
    try {
      execFileSync(check.program === 'node' ? process.execPath : check.program, check.args, {stdio: 'inherit'});
      record.result = 'passed';
    } finally {
      record.elapsedMs = Date.now() - start;
    }
  }
  if (reporting) requireCleanCommit();
  report('success', 'All configured local checks passed');
} catch (err) {
  report('failure', 'Local verification did not complete successfully');
  throw err;
} finally {
  const dir = join(local, 'ci', sha);
  mkdirSync(dir, {recursive: true});
  evidence.finished = new Date().toISOString();
  writeFileSync(join(dir, Date.now() + '.json'), JSON.stringify(evidence, null, 2));
}
