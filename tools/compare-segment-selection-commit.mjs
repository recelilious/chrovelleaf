// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [reference, report, mode = '--candidate'] = process.argv.slice(2);
assert(reference && report && ['--baseline', '--candidate'].includes(mode),
  'Usage: node tools/compare-segment-selection-commit.mjs BROWSER_JSON NATIVE_LOG [--baseline|--candidate]');
const baseline = mode === '--baseline';
const {segmentCommits} = JSON.parse(readFileSync(reference, 'utf8'));
assert.equal(segmentCommits.length, 15);
const native = new Map();
for (const line of readFileSync(report, 'utf8').split(/\r?\n/)) {
  if (!line.startsWith('commit/') && !line.startsWith('control/')) continue;
  const [id, focus, events, selected, proposed, ...rest] = line.split('\t');
  assert(proposed !== undefined && rest.length === 0 && !native.has(id), id);
  native.set(id, {focus, events, selected, proposed});
}

let suppressed = 0;
let exposed = 0;
let offers = 0;
function check(id, expected, focus) {
  const actual = native.get(id);
  assert(actual, id);
  assert.deepEqual(actual, {...expected, focus: focus ?? actual.focus}, id);
  native.delete(id);
}

for (const {policy, input, initial, commits, disabledPointer, cancelled, programmatic} of segmentCommits) {
  const prefix = ['commit', policy, input].join('/');
  const stage = (name, sample, proposed = [], focus = undefined) => check(prefix + '/' + name, {
    events: sample.events.join('/'), selected: sample.selected.join(','), proposed: proposed.join('/'),
  }, focus);
  stage('initial', initial, policy === 'implicit' ? ['a:a'] : [], 'before');
  assert.deepEqual(commits.map(({key}) => key), ['a', 'a', 'b', 'b', 'a', 'a'], prefix);
  for (const [index, {key, down, up}] of commits.entries()) {
    assert.deepEqual(down.events, [], prefix + '/down-' + index);
    assert.deepEqual(up.events, policy === 'read-only' ? [] : ['selection:' + key], prefix + '/up-' + index);
    assert.equal(up.focused, key, prefix + '/focus-' + index);
    stage('down-' + index, down, [], key);
    const skip = baseline && down.selected[0] === key;
    if (skip) suppressed++;
    const proposed = skip ? [] : [key + ':' + key];
    const expected = skip ? {...up, events: []} : up;
    exposed += expected.events.length;
    offers += proposed.length;
    stage('up-' + index, expected, proposed, key);
  }
  assert.deepEqual(disabledPointer.events, [], prefix + '/disabled');
  assert.deepEqual(cancelled.events, [], prefix + '/cancelled');
  stage('disabled', disabledPointer);
  stage('cancelled', cancelled);
  if (programmatic) {
    assert.deepEqual(programmatic.events, [], prefix + '/programmatic');
    stage('programmatic', programmatic);
  }
}

// Assert the exact keys, callback ordering and selected state of unrelated groups.
for (const [group, stages] of Object.entries({
  action: [['press:a', ''], ['press:a', ''], ['press:b', ''], ['press:b', '']],
  'toggle-deselect': [['selection:/press:a', ''], ['selection:a/press:a', 'a'],
    ['selection:b/press:b', 'b'], ['selection:/press:b', '']],
  'toggle-keep': [['press:a', 'a'], ['press:a', 'a'], ['selection:b/press:b', 'b'], ['press:b', 'b']],
  'multiple-keep': [['press:a', 'a'], ['press:a', 'a'], ['selection:a,b/press:b', 'a,b'],
    ['selection:a/press:b', 'a']],
})) {
  for (const [index, [events, selected]] of stages.entries()) {
    check(`control/${group}/${index}`, {events, selected, proposed: ''}, index < 2 ? 'a' : 'b');
  }
}
assert.equal(native.size, 0, 'unexpected native report rows');
assert.equal(suppressed, baseline ? 57 : 0);
assert.equal(offers, baseline ? 33 : 90);
assert.equal(exposed, baseline ? 27 : 72);
console.log(JSON.stringify({mode, profiles: segmentCommits.length, offers, exposed, suppressed, otherGroups: 16}, null, 2));
