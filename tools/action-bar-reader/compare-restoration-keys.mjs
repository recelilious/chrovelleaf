// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compareTarget} from './restoration-key-expectations.mjs';

const args = process.argv.slice(2);
const candidate = args[0] === '--candidate';
if (candidate) args.shift();
const manifestPath = args[0] === '--manifest' ? args.splice(0, 2)[1] : null;
const [referencePath, ...sessions] = args;
assert(referencePath && sessions.length, 'Pass the pinned Chromium focus JSON and the native session directories');
assert(!candidate || manifestPath, 'Pass --manifest for the archived candidate executables');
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
const manifest = manifestPath ? read(manifestPath) : null;
if (manifest) {
  assert.match(manifest.archiveRevision, /^[a-f0-9]{40}$/);
  assert.match(manifest.archiveSha256, /^[a-f0-9]{64}$/);
  assert.match(manifest.bundleSha256, /^[a-f0-9]{64}$/);
  for (const platform of platforms) assert.match(manifest.executables[platform], /^[a-f0-9]{64}$/);
}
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

function verifyReader(directory, run) {
  if (run.protocol === 'windows') return;

  const trace = readLines(join(directory, 'orca-focus.jsonl'));
  const connectionTrace = readFileSync(join(directory, 'client.connect'), 'utf8').split(/\r?\n/);
  assert(new RegExp(`^${run.pid}\\s+connect\\(`).test(run.connection) && connectionTrace.includes(run.connection),
    `Missing actual fixture socket connection for ${run.protocol}/${key(run)}`);
  const beforeRemoval = [
    ['before', 'before'], ['firstClip', 'first-clipped'], ['reversal', 'reversed'], ['finalClip', 'last-clipped'],
  ];
  const afterRemoval = [['closed', 'closed'], ['first', 'first-key'], ['second', 'second-key']];
  for (const [sample, marker] of [...beforeRemoval, ...afterRemoval]) {
    const reader = run[sample].orca;
    assert.equal(reader?.phase, marker, `Wrong Orca phase in ${run.protocol}/${key(run)}/${sample}`);
    const observed = trace.find(entry => entry.phase === marker && entry.ms === reader.ms);
    assert.deepEqual(reader, observed, `Missing or different Orca sample for ${run.protocol}/${key(run)}/${sample}`);
    if (observed.scope === 'fixture') {
      assert.equal(observed.frame.pid, run.pid);
      assert.equal(observed.frame.window, run.providerFrame);
    }
  }
  for (const [sample] of beforeRemoval) {
    assert.equal(run[sample].orca.scope, 'fixture');
    assert.equal(run[sample].orca.path, run.before.copy.path, `Orca left Copy before removal in ${run.protocol}/${key(run)}`);
  }
}

function verifyInput(directory, run) {
  const expectedKeys = [run.key, run.key];
  if (run.delivery) {
    if (run.delivery.entryKey) expectedKeys.push(run.delivery.entryKey);
    expectedKeys.push('ArrowDown');
  }
  if (run.protocol === 'windows') {
    const keys = readLines(join(directory, 'input.jsonl'));
    assert.deepEqual(keys.map(input => input.key), expectedKeys);
    for (const [index, input] of keys.entries()) {
      assert.equal(input.pid, run.pid);
      assert.equal(input.hwnd, run.hwnd);
      if (index) assert(keys[index - 1].ms < input.ms, 'Windows key chords did not arrive in order');
    }
    return;
  }

  const expected = expectedKeys.flatMap(input => {
    const key = input === 'ArrowDown' ? 'arrow-down' : 'tab';
    return input === 'Shift+Tab' ? [['shift', true], [key, true], [key, false], ['shift', false]]
      : [[key, true], [key, false]];
  });
  const inputs = readLines(join(directory, 'rail-actions.jsonl'));
  if (run.initialFocusMs !== undefined) {
    assert(run.initialFocusMs >= 1000, 'Initial Copy focus was not observed through the startup interval');
    assert.deepEqual(inputs.shift(), {
      operation: 'focus', request: {hwnd: run.projectedWindow}, reply: String(run.projectedWindow),
    });
  }
  assert.deepEqual(inputs.map(input => [input.operation, input.request.down]), expected);
  for (const input of inputs) {
    assert.equal(input.request.source, run.projectedWindow);
    assert.equal(input.reply, 'ok');
  }
}

const runs = sessions.map(directory => {
  const run = read(join(directory, 'restoration.json'));
  assert(platforms.includes(run.protocol));
  if (manifest) {
    assert.equal(run.executableSha256, manifest.executables[run.protocol],
      `Executable digest differs from the archive manifest for ${run.protocol}/${key(run)}`);
  }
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
  const slowdown = run.slowdown ?? 36;
  assert([5, 36].includes(slowdown), `Unexpected animation multiplier in ${id}`);
  assert(run.reversal.app.presented && run.reversal.app.shown, `The bar did not reopen in ${id}`);
  assert(!run.reversal.app.restoreOrigin && !run.reversal.app.restoreCollection && !run.reversal.app.restoreAnchor,
    `The initial exit restored focus before reversal in ${id}`);
  for (const stage of [run.firstClip, run.finalClip]) {
    assert(stage.app.presented && !stage.app.shown && stage.app.exitMs >= 150 * slowdown,
      `Missing the measured late exit in ${id}`);
    assert(stage.copy.offscreen || !stage.copy.states?.includes('showing') && stage.copy.states?.includes('visible'),
      `Copy was not clipped in ${id}`);
  }
  verifyReader(directory, run);
  if (candidate) {
    const expectedOrigin = run.lifetime === 'live' ? 1 : 0;
    assert.equal(run.closed.app.restoreOrigin, expectedOrigin, `Origin restoration count in ${id}`);
    assert.equal(run.closed.app.restoreAnchor, 1 - expectedOrigin, `Anchor restoration count in ${id}`);
    assert.equal(run.closed.app.restoreCollection, 0, `Unexpected collection restoration in ${id}`);
    if (run.key === 'ArrowDown') assert(run.delivery, `Missing same-window ArrowDown delivery control in ${id}`);
  }
  if (run.delivery) {
    const {entry, after} = run.delivery;
    assert(entry.app.collection && after.app.collection, `Delivery control did not focus Items in ${id}`);
    assert.equal(after.app.focusedRow, entry.app.focusedRow + 1, `ArrowDown did not reach the focused collection in ${id}`);
    assert.equal(nativeTarget(after), `Item ${after.app.focusedRow + 1}`, `The provider did not follow the delivered arrow in ${id}`);
  }
  const comparisons = phases.map(phase => {
    const sample = run[phase];
    const chromium = browserTarget(expected.get(key(run))[phase]);
    const native = nativeTarget(sample);
    const atWrap = chromium === 'Document boundary' && phase === 'second' && run.key !== 'ArrowDown';
    const comparable = compareTarget(phase, run.key, chromium, native);
    if (candidate && chromium === 'Document boundary' && !atWrap) {
      assert(sample.app.anchor && !sample.app.collection && !sample.app.after && !sample.app.origin,
        `The neutral host anchor was not focused in ${id}/${phase}`);
      if (run.protocol === 'windows') {
        assert.equal(sample.focus?.role, 'ControlType.Window', `The fixture window did not have UIA focus in ${id}/${phase}`);
        assert(sample.focus.focused, `The fixture window lost UIA focus in ${id}/${phase}`);
      }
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
