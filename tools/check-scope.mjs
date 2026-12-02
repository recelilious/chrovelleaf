import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const file = 'research/exports.json';
const before = readFileSync(file);
execFileSync(process.execPath, ['tools/fetch-upstreams.mjs'], {stdio: 'inherit'});
execFileSync(process.execPath, ['tools/inventory.mjs'], {stdio: 'inherit'});
assert.deepEqual(readFileSync(file), before, 'Inventory drift; review and commit regenerated scope.');
const schedule = JSON.parse(readFileSync('project/schedule.json', 'utf8'));
const tasks = new Map(schedule.tasks.map(t => [t.id,t]));
assert.equal(tasks.size, schedule.tasks.length, 'Duplicate task id');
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
console.log('Scope and schedule checks passed.');
