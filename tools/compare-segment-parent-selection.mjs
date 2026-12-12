// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [browserFile, providerFile, mode = '--candidate'] = process.argv.slice(2);
assert(browserFile && providerFile && ['--candidate', '--baseline'].includes(mode),
  'Usage: node tools/compare-segment-parent-selection.mjs BROWSER.json PROVIDER.json [--candidate|--baseline]');
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const browser = read(browserFile);
const native = read(providerFile);
const cases = read(new URL('segment-parent-selection-cases.json', import.meta.url));
assert.equal(browser.browser, '141.0.7390.37');
assert.equal(browser.profile, 'segment');
assert.equal(native.profile, 'segment');
assert.match(native.executableSha256, /^[0-9a-f]{64}$/);
assert(['UIA', 'AT-SPI'].includes(native.provider));
if (native.provider === 'AT-SPI') assert(['wayland', 'x11'].includes(native.protocol));
assert(native.pid > 0);
if (native.protocol === 'x11') {
  assert.equal(native.x11Window.pid, native.pid);
  assert.equal(native.x11Window.mapState, 'IsViewable');
}

const uia = native.provider === 'UIA';
const baseline = mode === '--baseline';
const names = ['Switchable toggles', 'Multiple comparison', 'Segment comparison'];
const selected = group => group.children.filter(child => child.selected).map(child => child.name);
const focused = group => group.children.filter(child => child.focused).map(child => child.name);
const radioRole = uia ? 'ControlType.RadioButton' : 'radio-button';
const events = {commit: 'B', repeat: 'B', pointer: 'A', provider: 'B'};
const focus = {arrow: 'B', commit: 'B', repeat: 'B', pointer: 'A',
  'in-group-focus': 'B revised', rtl: 'B revised', 'rtl-arrow': 'A'};
assert.deepEqual(native.rows.map(row => row.phase), cases.map(([phase]) => phase));
assert.deepEqual(browser.rows.map(row => row.phase), cases.map(([phase]) => phase));

const referenceId = browser.rows[0].groups[2].children.find(child => child.name === 'B').id;
assert(Number.isInteger(referenceId) && referenceId > 0, 'The Chromium radio has a backend DOM identity');
const initial = native.rows[0];
let nonempty = 0;
let empty = 0;
for (const [{phase, groups, host, providerAction, afterFocused, held}, reference] of
  native.rows.map((row, i) => [row, browser.rows[i]])) {
  assert.deepEqual(groups.map(group => group.name), names);
  assert.deepEqual(reference.groups.map(group => group.name), names);
  const [toggle, multiple, segment] = groups;
  const ref = reference.groups[2];
  assert.equal(ref.role, 'radiogroup');
  assert.equal(ref.orientation, 'horizontal');
  assert.equal(segment.role, uia ? 'ControlType.Group' : 'panel');
  assert.equal(segment.selection, true);
  assert.equal(segment.enabled, ref.enabled);
  assert.deepEqual(segment.children.map(child => child.name), ref.children.map(child => child.name));
  assert(segment.children.every(child => child.ownParent && child.role === radioRole));
  assert.deepEqual(segment.children.map(child => child.enabled), ref.children.map(child => child.enabled));
  const expected = selected(ref);
  assert.deepEqual(selected(segment), expected, phase + ' checked radios');
  const queried = baseline ? [] : expected;
  assert.deepEqual(segment.selectedMembers, queried, phase + ' parent member query');
  assert.deepEqual(held.members, queried, phase + ' held parent member query');
  assert.equal(segment.orientation.toLowerCase(), baseline ? 'none' : 'horizontal');
  if (expected.length) nonempty++;
  else empty++;

  assert.equal(toggle.selection, true);
  assert.equal(toggle.orientation.toLowerCase(), 'horizontal');
  assert.deepEqual(toggle.selectedMembers, ['A']);
  assert.deepEqual(selected(toggle), ['A']);
  assert.equal(multiple.selection, false);
  assert.deepEqual(selected(multiple), ['A', 'C']);
  if (uia) {
    assert.equal(segment.selectionRequired, false);
    assert(segment.children.every(child => child.selectionItem && child.selectionContainer === segment.id));
    assert.deepEqual(segment.memberIds,
      baseline ? [] : segment.children.filter(child => child.selected).map(child => child.id));
    assert.equal(held.parentId, initial.held.parentId);
    assert.equal(held.parentId, segment.id);
    assert.equal(held.b.id, initial.held.b.id);
    assert.equal(held.b.selectionContainer, segment.id);
  } else {
    assert.equal(segment.ownMembers, true);
    assert.equal(held.matchesFreshParent, true);
    assert.equal(held.b.matchesFresh, true, phase + ' held radio identity');
    assert(segment.children.every(child => child.states.includes('selected') === (!baseline && child.selected)));
  }

  const matchingB = ref.children.find(child => child.name === 'B' || child.name === 'B revised');
  assert.equal(matchingB.id, referenceId, phase + ' reference radio identity');
  assert.equal(held.b.name, matchingB.name);
  assert.equal(uia ? held.b.selected : held.b.states.includes('checked'), expected.includes(matchingB.name));
  if (phase === 'host-disabled-item') {
    assert.equal(held.c.name, 'C');
    assert.equal(uia ? held.c.selected : held.c.states.includes('checked'), true);
  }
  if (phase === 'remove-selected') {
    assert.equal(host.single, 'c', 'The host key survives removal');
    assert(!segment.children.some(child => child.name === 'C'));
    assert(held.c.unavailable, 'The removed radio is unavailable through its held handle');
  } else {
    assert.equal(host.single, expected[0]?.[0].toLowerCase() ?? '');
  }
  const commit = events[phase];
  assert.deepEqual(reference.events, commit ? [[commit]] : [], phase + ' browser commits');
  assert.deepEqual(host.events, commit ? [`segment:${commit.toLowerCase()}:${commit.toLowerCase()}`] : [],
    phase + ' native commits');
  if (focus[phase]) {
    assert.deepEqual(focused(ref), [focus[phase]]);
    assert.deepEqual(focused(segment), [focus[phase]], phase + ' real focus');
  }
  if (phase === 'outside-focus') {
    assert.equal(reference.afterFocused, true);
    assert.equal(afterFocused, true);
  }
  if (phase === 'disabled-provider' || phase === 'provider') {
    if (uia) assert.equal(providerAction, phase === 'provider' ? 'returned' : 'ElementNotEnabledException');
    else assert.deepEqual(providerAction, {name: 'click', returned: true});
    assert.deepEqual(focused(segment), [uia && phase === 'provider' ? 'B' : 'A'], phase + ' provider focus');
  }
}
console.log(JSON.stringify({mode, provider: native.provider, protocol: native.protocol ?? 'win32',
  stages: cases.length, nonemptyQueries: baseline ? 0 : nonempty, expectedNonempty: nonempty, emptySelections: empty,
  checkedAndHeldMembersCompared: true, togglePositiveControl: true}, null, 2));
