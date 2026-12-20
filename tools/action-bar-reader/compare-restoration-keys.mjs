// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const args = process.argv.slice(2);
const candidate = args[0] === '--candidate';
if (candidate) args.shift();
const [referencePath, ...sessions] = args;
assert(referencePath && sessions.length, 'Pass the pinned Chromium focus JSON and the native session directories');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const readLines = path => readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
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

function verifyInput(directory, run) {
  if (run.protocol === 'windows') {
    const keys = readLines(join(directory, 'input.jsonl'));
    assert.equal(keys.length, 2);
    for (const input of keys) {
      assert.equal(input.key, run.key);
      assert.equal(input.pid, run.pid);
      assert.equal(input.hwnd, run.hwnd);
    }
    assert(keys[0].ms < keys[1].ms, 'Windows key chords did not arrive in order');
    return;
  }

  const key = run.key === 'ArrowDown' ? 'arrow-down' : 'tab';
  const chord = run.key === 'Shift+Tab' ? [['shift', true], [key, true], [key, false], ['shift', false]]
    : [[key, true], [key, false]];
  const inputs = readLines(join(directory, 'rail-actions.jsonl'));
  assert.deepEqual(inputs.map(input => [input.operation, input.request.down]), [...chord, ...chord]);
  for (const input of inputs) {
    assert.equal(input.request.source, run.projectedWindow);
    assert.equal(input.reply, 'ok');
  }
}

const runs = sessions.map(directory => {
  const run = read(join(directory, 'restoration.json'));
  assert(platforms.includes(run.protocol));
  assert(expected.has(key(run)), 'The native key sequence is missing from the pinned reference');
  const id = `${run.protocol}/${key(run)}`;
  assert(!seen.has(id), `Duplicate native case ${id}`);
  seen.add(id);
  verifyInput(directory, run);
  const copy = run.before.copy;
  assert(copy?.path || copy?.id, 'Missing initial Copy provider identity');
  for (const stage of [run.before, run.firstClip, run.reversal, run.finalClip]) {
    assert(stage.copy?.focused || stage.copy?.states?.includes('focused'), `Copy lost focus before removal in ${id}`);
    assert.deepEqual(stage.copy.path ?? stage.copy.id, copy.path ?? copy.id, `Copy identity changed in ${id}`);
  }
  assert(!run.closed.copy && !run.closed.app.presented);
  for (const stage of [run.firstClip, run.finalClip]) {
    assert(stage.copy.offscreen || !stage.copy.states?.includes('showing') && stage.copy.states?.includes('visible'),
      `Copy was not clipped in ${id}`);
  }
  if (candidate) {
    const expectedOrigin = run.lifetime === 'live' ? 1 : 0;
    assert.equal(run.closed.app.restoreOrigin, expectedOrigin, `Origin restoration count in ${id}`);
    assert.equal(run.closed.app.restoreAnchor, 1 - expectedOrigin, `Anchor restoration count in ${id}`);
    assert.equal(run.closed.app.restoreCollection, 0, `Unexpected collection restoration in ${id}`);
  }
  const readerTrace = run.protocol === 'windows' ? null : readLines(join(directory, 'orca-focus.jsonl'));
  const comparisons = phases.map(phase => {
    const sample = run[phase];
    if (readerTrace) {
      const observed = readerTrace.find(entry => entry.phase === sample.orca?.phase && entry.ms === sample.orca?.ms);
      assert(observed, `Missing Orca sample for ${id}/${phase}`);
      assert.deepEqual(sample.orca, observed, `Orca state differs from the raw sample in ${id}/${phase}`);
      if (observed.scope === 'fixture') {
        assert.equal(observed.frame.pid, run.pid);
        assert.equal(observed.frame.window, run.providerFrame);
      }
    }
    const chromium = browserTarget(expected.get(key(run))[phase]);
    const native = nativeTarget(sample);
    const atWrap = chromium === 'Document boundary' && phase === 'second' && run.key !== 'ArrowDown';
    const wrapTarget = run.key === 'Tab' ? 'Before' : 'After';
    let comparable = chromium === native ? 'matched' : 'different';
    if (atWrap && native === wrapTarget) comparable = 'native window wrap';
    if (chromium === 'Document boundary' && native === 'No focused child') comparable = 'boundary';
    if (candidate && chromium === 'Document boundary' && !atWrap) {
      assert(sample.app.anchor && !sample.app.collection && !sample.app.after && !sample.app.origin,
        `The neutral host anchor was not focused in ${id}/${phase}`);
    }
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
