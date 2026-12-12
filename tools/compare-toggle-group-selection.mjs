// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [browserFile, providerFile, mode = '--candidate'] = process.argv.slice(2);
assert(browserFile && providerFile && ['--candidate', '--baseline', '--toggle-only'].includes(mode),
  'Usage: node tools/compare-toggle-group-selection.mjs BROWSER.json PROVIDER.json [--candidate|--baseline|--toggle-only]');
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const browser = read(browserFile);
const native = read(providerFile);
const cases = read(new URL('toggle-group-selection-cases.json', import.meta.url));
assert.equal(browser.browser, '141.0.7390.37');
assert.match(native.executableSha256, /^[0-9a-f]{64}$/);
assert(['UIA', 'AT-SPI'].includes(native.provider));
assert(native.pid > 0);
if (native.protocol === 'x11') {
  assert.equal(native.x11Window.pid, native.pid);
  assert.equal(native.x11Window.mapState, 'IsViewable');
}
const uia = native.provider === 'UIA';
const baseline = mode === '--baseline';
const segmentMembers = mode === '--candidate' ? ['B'] : [];
const names = ['Switchable toggles', 'Multiple comparison', 'Segment comparison'];
const selected = group => group.children.filter(child => child.selected).map(child => child.name);
const focused = group => group.children.filter(child => child.focused).map(child => child.name);
const multiple = new Set(['multiple', 'multiple-keyboard', 'multiple-outside']);
const explicitFocus = new Map([['keyboard', 'B'], ['pointer', 'A'], ['orientation', 'A'], ['in-group-focus', 'B']]);
const switchedFocus = ['multiple', 'multiple-keyboard', 'single'];
const expectOrderedEvents = {
  keyboard: ['selection:b:true:b', 'activate:b'],
  pointer: ['selection:a:true:a', 'activate:a'],
  provider: ['selection:b:true:b', 'activate:b'],
  'multiple-keyboard': baseline ? [] : ['selection:b:true:b', 'activate:b'],
};
const browserEvents = {keyboard: [['B']], pointer: [['A']], provider: [['B']], 'multiple-keyboard': [['A', 'C', 'B']]};
const ordered = group => group.children.map(child => child.name);
assert.deepEqual(browser.rows.map(row => row.phase), cases.map(([phase]) => phase));
assert.deepEqual(native.rows.map(row => row.phase), cases.map(([phase]) => phase));

function roles(group, browserGroup, radio) {
  assert.deepEqual(ordered(group), ['A', 'B', 'C']);
  assert(group.children.every(child => child.ownParent), group.name + ' contains its own members');
  assert.equal(group.role, uia ? 'ControlType.Group' : 'panel', group.name);
  const browserChild = radio ? 'radio' : 'button';
  const nativeChild = uia
    ? radio ? 'ControlType.RadioButton' : 'ControlType.Button'
    : radio ? 'radio-button' : 'toggle-button';
  assert(browserGroup.children.every(child => child.role === browserChild));
  assert(group.children.every(child => child.role === nativeChild));
  if (uia) {
    assert(group.children.every(child => child.selectionItem === radio && child.toggle === !radio));
    if (radio) assert(group.children.every(child => child.selectionContainer === (group.selection ? group.id : null)));
  }
  assert.deepEqual(group.children.map(child => child.enabled), browserGroup.children.map(child => child.enabled));
  assert.equal(group.enabled, browserGroup.enabled);
}

let parentQueries = 0;
for (const {phase, groups, host, providerAction, afterFocused} of native.rows) {
  const reference = browser.rows.find(row => row.phase === phase);
  assert.deepEqual(groups.map(group => group.name), names);
  assert.deepEqual(reference.groups.map(group => group.name), names);
  const [main, controlMultiple, segment] = groups;
  const [refMain, refMultiple, refSegment] = reference.groups;
  const radio = !multiple.has(phase);
  assert.equal(refMain.role, radio ? 'radiogroup' : 'toolbar');
  assert.equal(refMultiple.role, 'toolbar');
  assert.equal(refSegment.role, 'radiogroup');
  roles(main, refMain, radio);
  roles(controlMultiple, refMultiple, false);
  roles(segment, refSegment, true);

  assert.equal(segment.selection, true);
  assert.deepEqual(selected(segment), ['B']);
  assert.deepEqual(segment.selectedMembers, segmentMembers);
  assert.equal(segment.orientation.toLowerCase(), mode === '--candidate' ? 'horizontal' : 'none');
  if (mode === '--candidate') {
    if (uia) assert.deepEqual(segment.memberIds, segment.children.filter(child => child.selected).map(child => child.id));
    else assert.equal(segment.ownMembers, true);
  }
  assert.equal(controlMultiple.selection, false);
  assert.deepEqual(selected(controlMultiple), ['A', 'C']);

  const expected = baseline && ['multiple-keyboard', 'multiple-outside'].includes(phase) ? ['A', 'C'] : selected(refMain);
  assert.deepEqual(selected(main), expected, phase);
  assert.deepEqual(reference.events, browserEvents[phase] ?? [], phase + ' Chromium selection events');
  assert.deepEqual(host.events, expectOrderedEvents[phase] ?? [], phase + ' host callback order');
  assert.deepEqual(host.multiple.map(key => key.toUpperCase()).sort(),
    ['multiple-keyboard', 'single', 'outside-focus', 'multiple-outside', 'single-outside', 'disabled-group'].includes(phase)
      && !baseline ? ['A', 'B', 'C'] : ['A', 'C']);
  if (radio) assert.equal(host.single.toUpperCase(), expected[0] ?? '');
  else assert.equal(host.single, 'b', phase + ' retains the independent single key');

  const expectedParent = radio && !baseline;
  assert.equal(main.selection, expectedParent, phase + ' parent selection interface');
  assert.equal(controlMultiple.orientation.toLowerCase(), baseline ? 'none' : refMultiple.orientation);
  assert.deepEqual(main.selectedMembers, expectedParent ? expected : [], phase + ' returned members');
  if (expectedParent) {
    parentQueries++;
    if (uia) {
      assert.equal(main.canSelectMultiple, false);
      assert.equal(main.selectionRequired, false);
      assert.deepEqual(main.memberIds, main.children.filter(child => child.selected).map(child => child.id));
    } else assert.equal(main.ownMembers, true);
  }
  assert.equal(main.orientation.toLowerCase(), baseline ? 'none' : refMain.orientation, phase + ' orientation');
  if (explicitFocus.has(phase)) assert.deepEqual(focused(main), [explicitFocus.get(phase)], phase + ' provider focus');
  if (switchedFocus.includes(phase)) {
    assert.deepEqual(focused(refMain), ['B']);
    assert.deepEqual(focused(main), baseline ? [] : ['B'], phase + ' provider focus across mode change');
  }
  if (['outside-focus', 'multiple-outside', 'single-outside'].includes(phase)) {
    assert.deepEqual(focused(main), []);
    assert.equal(reference.afterFocused, true);
    if (!baseline) assert.equal(afterFocused, true);
  }
  if (phase === 'disabled-provider' || phase === 'provider') {
    if (uia) assert.equal(providerAction, phase === 'provider' ? 'returned' : 'ElementNotEnabledException');
    else assert.deepEqual(providerAction, {name: 'click', returned: true});
  }
}
console.log(JSON.stringify({mode, provider: native.provider, protocol: native.protocol ?? 'win32',
  stages: native.rows.length, parentQueries, validMemberQuery: !baseline,
  verifiedModeFocus: !baseline, segmentControlMembers: segmentMembers}, null, 2));
