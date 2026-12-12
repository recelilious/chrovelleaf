// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [providerFile, mode = '--candidate'] = process.argv.slice(2);
assert(providerFile && ['--candidate', '--baseline'].includes(mode),
  'Usage: node tools/compare-standalone-segment-selection.mjs PROVIDER.json [--candidate|--baseline]');
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const native = read(providerFile);
const cases = read(new URL('standalone-segment-selection-cases.json', import.meta.url));
assert.equal(native.profile, 'standalone');
assert.match(native.executableSha256, /^[0-9a-f]{64}$/);
assert(native.pid > 0);
const uia = native.provider === 'UIA';
if (!uia) {
  assert.equal(native.provider, 'AT-SPI');
  assert(['wayland', 'x11'].includes(native.protocol));
}
if (native.protocol === 'x11') {
  assert.match(native.x11Window.id, /^0x[0-9a-f]+$/i);
  assert.equal(native.x11Window.pid, native.pid);
  assert.equal(native.x11Window.mapState, 'IsViewable');
}

const baseline = mode === '--baseline';
const expected = {
  initial: ['a', 'A', null],
  'tab-b': ['a', 'A', 'B'],
  commit: ['b', 'B', 'B', 'standalone:b:b'],
  repeat: ['b', 'B', 'B', 'standalone:b:b'],
  pointer: ['a', 'A', 'A', 'standalone:a:a'],
  'host-reject': ['a', 'A', 'B', 'standalone:b:a'],
  'host-disabled-item': ['c', 'C', 'B'],
  'disabled-pointer': ['c', 'C', 'B'],
  'remove-selected': ['c', null, 'B'],
  'restore-selected': ['c', 'C', 'B'],
  'host-clear': ['', null, 'B'],
  'focus-before-provider': ['', null, 'A'],
  'disabled-provider': ['', null, 'A'],
  provider: ['b', 'B', uia ? 'B' : 'A', 'standalone:b:b'],
  replace: ['b', 'B revised', uia ? 'B revised' : 'A'],
  'host-a': ['a', 'A', uia ? 'B revised' : 'A'],
  'host-b': ['b', 'B revised', uia ? 'B revised' : 'A'],
  'outside-focus': ['b', 'B revised', null],
};
const [first] = native.rows;
assert.deepEqual(native.rows.map(row => row.phase), cases.map(([phase]) => phase));
assert.deepEqual(Object.keys(expected), cases.map(([phase]) => phase));
const radioRole = uia ? 'ControlType.RadioButton' : 'radio-button';
const names = ['Switchable toggles', 'Multiple comparison', 'Segment comparison', 'Host segments'];
const selected = group => group.children.filter(child => child.selected).map(child => child.name);
let selectedStages = 0;

for (const [index, {phase, groups, host, providerAction, afterFocused, held}] of native.rows.entries()) {
  const [hostKey, selectedName, focusedName, event] = expected[phase];
  const selection = selectedName ? [selectedName] : [];
  const query = baseline ? [] : selection;
  const [single, multiple, grouped, subject] = groups;
  const bName = index >= cases.findIndex(([phase]) => phase === 'replace') ? 'B revised' : 'B';
  const labels = phase === 'remove-selected' ? ['A', bName] : ['A', bName, 'C'];

  assert.deepEqual(groups.map(group => group.name), names);
  assert.deepEqual(subject.children.map(child => child.name), labels);
  assert(subject.children.every(child => child.ownParent && child.role === radioRole));
  assert.deepEqual(subject.children.filter(child => !child.enabled).map(child => child.name),
    labels.includes('C') ? ['C'] : []);
  assert.equal(subject.role, uia ? 'ControlType.Group' : 'panel');
  assert.equal(subject.selection, true);
  assert.equal(subject.orientation.toLowerCase(), 'horizontal');
  assert.deepEqual(selected(subject), selection, phase + ' checked radios');
  assert.deepEqual(subject.selectedMembers, query, phase + ' parent member query');
  assert.deepEqual(held.members, query, phase + ' retained parent member query');
  if (selectedName) selectedStages++;

  assert.deepEqual(selected(grouped), ['B']);
  assert.deepEqual(grouped.selectedMembers, ['B'], phase + ' independent grouped segment');
  assert.deepEqual(single.selectedMembers, ['A']);
  assert.equal(multiple.selection, false);
  assert.deepEqual(selected(multiple), ['A', 'C']);

  if (uia) {
    assert.equal(subject.selectionRequired, false);
    assert.equal(subject.canSelectMultiple, false);
    assert(subject.children.every(child => child.selectionItem && child.selectionContainer === subject.id));
    assert.deepEqual(subject.memberIds, baseline ? [] : subject.children.filter(child => child.selected).map(child => child.id));
    assert.equal(held.parentId, first.held.parentId);
    assert.equal(held.parentId, subject.id);
    assert.equal(held.b.id, first.held.b.id);
    assert.equal(held.b.id, subject.children.find(child => child.name === bName).id);
    assert.equal(held.b.selectionContainer, subject.id);
  } else {
    assert.equal(subject.ownMembers, true);
    assert.equal(held.matchesFreshParent, true);
    assert.equal(held.b.matchesFresh, true, phase + ' retained B identity');
    assert(subject.children.every(child => child.states.includes('selected') === (!baseline && child.selected)));
  }

  assert.equal(held.b.name, bName);
  assert.equal(uia ? held.b.selected : held.b.states.includes('checked'), selectedName === bName);
  if (phase === 'remove-selected') assert(held.c.unavailable, 'Removed C is unavailable through its retained handle');
  assert.equal(host.single, hostKey, phase + ' host key');
  assert.deepEqual(host.events, event ? [event] : [], phase + ' activation');
  assert.deepEqual(subject.children.filter(child => child.focused).map(child => child.name),
    focusedName ? [focusedName] : [], phase + ' provider focus');
  assert.equal(afterFocused, phase === 'outside-focus');

  const controlAction = phase === 'provider' || phase === 'disabled-provider';
  const expectedAction = uia ? phase === 'provider' ? 'returned' : 'ElementNotEnabledException'
    : {name: 'click', returned: true};
  assert.deepEqual(providerAction, controlAction ? expectedAction : null, phase + ' provider action');
}

console.log(JSON.stringify({mode, provider: native.provider, protocol: native.protocol ?? 'win32',
  stages: cases.length, nonemptyQueries: baseline ? 0 : selectedStages, selectedStages,
  emptySelections: cases.length - selectedStages, retainedParentAndRadioCompared: true,
  groupedPositiveControl: true}, null, 2));
