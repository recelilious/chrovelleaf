import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [referenceDirectory, nativeDirectory] = process.argv.slice(2);
assert(referenceDirectory && nativeDirectory,
  'Usage: node tools/compare-nested-menus.mjs <browser-artifacts> <native-artifacts>');
const read = directory => JSON.parse(readFileSync(join(directory, 'observed.json'), 'utf8'));
const browser = read(referenceDirectory);
const native = read(nativeDirectory);
const pin = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url))).s2;
assert.deepEqual(browser.upstream, pin);
assert.equal(native.backend, 'winit/software');

const keys = new Map([['A', 'branch-1'], ['B', 'branch-2'], ['C', 'branch-3'],
  ['D', 'branch-4'], ['E', 'branch-5'], ['Done', 'deep-leaf']]);
for (const profile of ['ltr-fine', 'ltr-coarse', 'rtl-fine', 'rtl-coarse']) {
  const expected = browser.nested[profile];
  const actual = native.nested[profile];
  const side = profile.startsWith('rtl') ? 'left' : 'right';
  assert.equal(expected.panels.length, 6);
  assert.deepEqual(expected.panels.map(panel => panel.placement), ['bottom', ...Array(5).fill(side)]);
  assert.deepEqual(actual.panels, expected.panels.map(panel =>
    ({bounds: panel.bounds, focus: keys.get(panel.focus)})), `${profile} keyboard panels and focus`);
  assert.deepEqual(actual.outlined, expected.outlined, `${profile} keyboard focus outline`);
  assert.deepEqual(actual.pointer, expected.pointer, `${profile} pointer panels`);
  assert.deepEqual(actual.returned, expected.returned.map(label => keys.get(label)), `${profile} back and Escape`);
  assert.equal(actual.action, expected.action, `${profile} leaf action`);
}
assert.deepEqual(native.mutations, {
  pointerGrew: true, depthNine: true, sibling: true, reorder: true, disable: true, delete: true, reparent: true,
});
assert.deepEqual(native.inPlace, {
  disabledLeaf: true, removedLeaf: true, disable: true, remove: true, removeRoot: true, independent: true,
  standalone: true,
});
assert.deepEqual(native.liveOptions, {
  pickerDisableEnter: true, pickerRemoveEnter: true, pickerDisableTab: true, pickerRemoveTab: true,
  pickerEligibleTab: true, comboDisableEnter: true, comboRemoveEnter: true, comboDisableTab: true, comboRemoveTab: true,
});
console.log(JSON.stringify({platform: native.platform, browser: browser.browser,
  profiles: Object.keys(native.nested), menusPerPath: 6, model: native.mutations, inPlace: native.inPlace,
  liveOptions: native.liveOptions}, null, 2));
