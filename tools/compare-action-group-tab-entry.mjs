// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [browserPath, nativePath, mode = '--candidate'] = process.argv.slice(2);
assert(browserPath && nativePath && ['--baseline', '--candidate'].includes(mode),
  'Usage: node tools/compare-action-group-tab-entry.mjs BROWSER_JSON NATIVE_LOG [--baseline|--candidate]');
const browser = JSON.parse(readFileSync(browserPath, 'utf8'));
const baseline = mode === '--baseline';
const native = new Map();
for (const line of readFileSync(nativePath, 'utf8').split(/\r?\n/)) {
  const [id, focused, events, selected, ...rest] = line.split('\t');
  if (focused === undefined) continue;
  assert(selected !== undefined && rest.length === 0 && !native.has(id), id);
  native.set(id, {focused, events: events ? events.split('/') : [], selected: selected ? selected.split(',') : []});
}

const seen = new Set();
function check(id, snapshot) {
  assert(!seen.has(id), id);
  seen.add(id);
  assert.deepEqual(native.get(id), snapshot, id);
}
function exists(id) {
  assert(!seen.has(id), id);
  seen.add(id);
  assert(native.has(id), id);
}
assert.equal(browser.cases.length, 168);
assert.equal(browser.mutations.length, 32);
assert.equal(browser.pointer.length, 8);
let reverseDifferences = 0;
let repeatSelectionDifferences = 0;
for (const {kind, rtl, vertical, profile, reverse, stages} of browser.cases) {
  const prefix = [kind, rtl, vertical, profile, reverse].join('/');
  const skipsGroup = ['disabled', 'empty'].includes(profile);
  const wrongEndpoint = baseline && reverse && !skipsGroup && profile !== 'one';
  if (wrongEndpoint) reverseDifferences++;
  for (const [stage, snapshot] of Object.entries(stages)) {
    const id = prefix + '/' + stage;
    if (stage === 'initial') {
      check(id, {...snapshot, focused: reverse ? 'after' : 'before'});
    } else if (stage === 'entry' && wrongEndpoint) {
      check(id, {...snapshot, focused: 'a'});
    } else if (skipsGroup && stage !== 'entry') {
      // After crossing an outer sentinel, browser chrome and a native focus loop differ.
      const focused = native.get(id)?.focused;
      assert(['before', 'after', ''].includes(focused), id);
      check(id, {...snapshot, focused});
    } else if (wrongEndpoint && stage !== 'entry') {
      // The baseline starts on the wrong child, which changes subsequent steps.
      exists(id);
    } else if (baseline && kind === 'segment' && !reverse && profile === 'standard' && stage === 'activate') {
      assert.deepEqual(snapshot.events, ['selection:a'], id);
      check(id, {...snapshot, events: []});
      repeatSelectionDifferences++;
    } else {
      check(id, snapshot);
    }
  }
}

for (const {kind, rtl, change, outside, focused, beforeMutation, afterMutation, entry, arrow} of browser.mutations) {
  const prefix = ['mutation', kind, rtl, change, outside].join('/');
  check(prefix + '/focused', focused);
  check(prefix + '/beforeMutation', beforeMutation);
  if (!outside) {
    // Keep the established native fallback when the model changes under active focus.
    assert.equal(afterMutation.focused, '', prefix);
    check(prefix + '/afterMutation', {...afterMutation, focused: 'a'});
    check(prefix + '/entry', {...entry, focused: 'a'});
    check(prefix + '/arrow', {...arrow, focused: 'c'});
  } else {
    check(prefix + '/afterMutation', afterMutation);
    check(prefix + '/entry', baseline ? {...entry, focused: 'a'} : entry);
    check(prefix + '/arrow', arrow);
  }
}

for (const {kind, rtl, programmatic, clicked, exit, entry} of browser.pointer) {
  const prefix = ['other', kind, rtl].join('/');
  // The native application focuses the group itself. The browser fixture can focus a DOM child directly.
  check(prefix + '/programmatic', {...programmatic, focused: ''});
  check(prefix + '/pointer', clicked);
  check(prefix + '/exit', exit);
  check(prefix + '/return', entry);
}
assert.equal(seen.size, 1368);
assert.equal(native.size, seen.size);
assert.equal(reverseDifferences, baseline ? 42 : 0);
assert.equal(repeatSelectionDifferences, baseline ? 2 : 0);
console.log(JSON.stringify({mode, stages: seen.size, tabCases: browser.cases.length,
  mutations: browser.mutations.length, pointerCases: browser.pointer.length,
  reverseDifferences, repeatSelectionDifferences}, null, 2));
