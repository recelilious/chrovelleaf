// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [referencePath, ...sessions] = process.argv.slice(2);
assert(referencePath && sessions.length, 'Pass the pinned Chromium focus JSON and the native session directories');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const reference = read(referencePath);
assert.equal(reference.browser, '141.0.7390.37');
assert.equal(reference.commit, '064154814f6de5cd96968947b982431f8e6ff605');
const key = entry => `${entry.lifetime}/${entry.key}`;
const phases = ['closed', 'first', 'second'];
const expected = new Map(reference.results.map(result => [key(result), result]));
assert.equal(expected.size, 9);
const platforms = ['windows', 'wayland', 'x11'];
const seen = new Set();

function browserTarget(node) {
  return node.tag === 'BODY' ? 'Document boundary' : node.row || node.text;
}

function nativeTarget(sample) {
  const focus = sample.focused ?? (sample.focus ? [sample.focus] : []);
  const controls = focus.filter(node => !['frame', 'window', 'ControlType.Window'].includes(node.role));
  assert(controls.length <= 1, 'The native provider reported multiple focused controls');
  return controls[0]?.name ?? 'No focused child';
}

const runs = sessions.map(directory => {
  const run = read(join(directory, 'restoration.json'));
  assert(platforms.includes(run.protocol));
  assert(expected.has(key(run)), 'The native key sequence is missing from the pinned reference');
  const id = `${run.protocol}/${key(run)}`;
  assert(!seen.has(id), `Duplicate native case ${id}`);
  seen.add(id);
  const copy = run.before.copy;
  assert(copy?.path || copy?.id, 'Missing initial Copy provider identity');
  for (const stage of [run.before, run.firstClip, run.reversal, run.finalClip]) {
    assert(stage.copy?.focused || stage.copy?.states?.includes('focused'), `Copy lost focus before removal in ${id}`);
    assert.deepEqual(stage.copy.path ?? stage.copy.id, copy.path ?? copy.id, `Copy identity changed in ${id}`);
  }
  assert(!run.closed.copy && !run.closed.app.presented);
  const comparisons = phases.map(phase => {
    const sample = run[phase];
    const chromium = browserTarget(expected.get(key(run))[phase]);
    const native = nativeTarget(sample);
    const comparable = chromium === 'Document boundary' && native === 'No focused child' ? 'boundary' :
      chromium === native ? 'matched' : 'different';
    return {phase, chromium, native, comparable, reader: sample.orca?.name ?? null};
  });
  return {protocol: run.protocol, lifetime: run.lifetime, key: run.key, comparisons};
});

const missing = platforms.flatMap(platform => [...expected.keys()].map(test => `${platform}/${test}`))
  .filter(id => !seen.has(id));
console.log(JSON.stringify({runs, missing}, null, 2));
if (missing.length || runs.some(run => run.comparisons.some(phase => phase.comparable === 'different'))) {
  process.exitCode = 1;
}
