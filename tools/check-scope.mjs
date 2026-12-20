import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkPackagedGuides } from './distribution/inventory.mjs';

checkPackagedGuides(process.cwd());
const file = 'research/exports.json';
execFileSync(process.execPath, ['tools/fetch-upstreams.mjs', '--archives-only'], {stdio: 'inherit'});
const dir = mkdtempSync(join(tmpdir(), 'chrovelleaf-exports-'));
try {
  const pin = JSON.parse(readFileSync('research/upstreams.json', 'utf8')).s2;
  const archive = join('.project-local', 's2', pin.tarball.split('/').pop());
  execFileSync('tar', ['-xf', archive, '-C', dir, 'package/exports', 'package/src',
    'package/style', 'package/package.json', 'package/page.css']);
  const output = join(dir, 'exports.json');
  execFileSync(process.execPath, ['tools/inventory.mjs', join(dir, 'package/exports'), output], {stdio: 'inherit'});
  assert(readFileSync(output).equals(readFileSync(file)), 'Export inventory differs from the locked archive.');
  const s2 = join(dir, 'package');
  execFileSync(process.execPath, ['tools/coverage.mjs', '--check', '--s2-dir', s2], {stdio: 'inherit'});
  execFileSync(process.execPath, ['--test', 'tools/coverage.test.mjs'], {
    stdio: 'inherit', env: {...process.env, CHROVELLEAF_S2_DIR: s2}
  });
} finally {
  rmSync(dir, {recursive: true, force: true});
}
const schedule = JSON.parse(readFileSync('project/schedule.json', 'utf8'));
const tasks = new Map(schedule.tasks.map(t => [t.id,t]));
assert.equal(tasks.size, schedule.tasks.length, 'Duplicate task id');
assert.equal(new Set(schedule.tasks.map(task => task.issue)).size, tasks.size, 'Duplicate project issue');
const complete = new Set();
function visit(id, chain) {
  if (complete.has(id)) return;
  assert(tasks.has(id), 'Unknown dependency: ' + id);
  assert(!chain.includes(id), 'Dependency cycle: ' + [...chain,id].join(' -> '));
  for (const dep of tasks.get(id).needs) visit(dep, [...chain,id]);
  complete.add(id);
}
for (const task of tasks.values()) {
  assert(task.issue > 0 && task.acceptance && task.resume);
  assert(task.owner == null || schedule.chats.some(c => c.alias === task.owner), 'Unknown owner');
  visit(task.id, []);
}
const assigned = schedule.tasks.flatMap(task => task.controls ?? []).sort();
const surfaces = JSON.parse(readFileSync(file)).filter(item => item.kind === 'component-or-part');
assert.deepEqual(assigned, surfaces.map(item => item.name).sort(), 'Assign every public surface exactly once.');
const delivery = JSON.parse(execFileSync(process.execPath, ['tools/delivery-status.mjs', '--json'],
  {encoding: 'utf8', maxBuffer: 8 * 1024 * 1024}));
assert.equal(delivery.total, surfaces.length);
console.log(delivery.publicCount + '/' + delivery.total + ' scoped names exported by the Slint entry point.');
console.log('Scope and schedule checks passed.');
