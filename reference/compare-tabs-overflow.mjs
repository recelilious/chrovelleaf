import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const [reference, captures] = process.argv.slice(2);
assert(reference && captures, 'Usage: node reference/compare-tabs-overflow.mjs BROWSER_DIR NATIVE_DIR');
const browser = JSON.parse(await readFile(join(reference, 'trace.json'), 'utf8'));
const lines = async profile => (await readFile(join(captures, profile + '.tsv'), 'utf8')).replace(/\r?\n$/, '').split(/\r?\n/).map(line => line.split('\t'));
const keys = ['regular', 'compact', 'rtl', 'long', 'single'];
const bounds = await lines('boundaries');
assert.deepEqual(Object.keys(browser.boundaries), keys);
assert.deepEqual(bounds.map(([, name]) => name), keys);
const thresholds = {};
for (const row of bounds) {
  assert.equal(row.length, 6);
  const [type, name, below, fits, required, pickerHeight] = row;
  assert.equal(type, 'boundary');
  const s2 = browser.boundaries[name];
  assert.equal(s2.below.mode, 'picker', name);
  assert.equal(s2.fits.mode, 'strip', name);
  assert.equal(s2.below.trigger?.[1], name === 'compact' ? 32 : 48, `${name} S2 picker height`);
  assert.equal(Number(pickerHeight), s2.below.trigger[1], `${name} native picker height`);
  for (const [source, low, high, width] of [
    ['S2', s2.below.width, s2.fits.width, s2.fits.required], ['Slint', Number(below), Number(fits), Number(required)]
  ]) {
    assert.ok(Number.isFinite(width) && low + 1 === high && low < width && width <= high,
      `${source} ${name} switches at its measured width ${width} between ${low} and ${high}`);
  }
  thresholds[name] = {s2: s2.fits.width, native: Number(fits), nativeContentWidth: Number(required)};
}
for (const source of ['s2', 'native']) {
  assert.ok(thresholds.compact[source] < thresholds.regular[source]);
  assert.ok(thresholds.long[source] > thresholds.regular[source]);
  assert.ok(thresholds.single[source] < thresholds.regular[source]);
}
for (const name of keys.filter(name => name !== 'rtl')) {
  assert.ok(Math.abs(thresholds[name].s2 - thresholds[name].native) <= 2, `${name} whole-pixel threshold`);
}
const {before, after} = browser.contentChange;
assert.equal(before.width, 320);
assert.equal(after.width, before.width);
assert.equal(before.mode, 'strip');
assert.equal(after.mode, 'strip');
assert.ok(before.required < before.width && after.required > after.width, 'S2 observes changed contents at the next resize');

const checkpoints = ['wide-arrow', 'narrow-from-strip', 'narrow-tab', 'open', 'skip-disabled', 'disabled-pointer',
  'commit', 'menu-closed', 'host-selection', 'closed-arrow', 'reopen', 'wide-from-open', 'wide-first-tab', 'wide-tab',
  'pointer-commit', 'replace-open', 'reorder-open', 'arrow-after-reorder', 'disable-focused-key',
  'arrow-after-disable', 'disable-focused-row', 'remove-focused-row', 'arrow-after-removal', 'all-disabled', 'control-disabled'];
const names = {Overview: 'a', Details: 'b', History: 'c'};
function compare(row, expected) {
  assert.equal(row.length, 19, `Native state field count for ${row[1]}`);
  const [type, name, mode, width, key, panel, focus, value, disabled, triggerWidth, triggerHeight, menu, commits,
    indicator, expanded, menuCount, nativePanelRole, panelName, nativeStrip] = row;
  assert.equal(type, 'state');
  assert.ok(['true', 'false'].includes(disabled) && ['true', 'false'].includes(expanded));
  assert.match(menuCount, /^\d+$/);
  const options = menu ? menu.split(',').map(row => {
    const [label, ...states] = row.split(':');
    assert.equal(states.length, 3, `${name} option state count`);
    assert.ok(states.every(state => state === 'true' || state === 'false'), `${name} option states`);
    return [label, ...states.map(state => state === 'true')];
  }) : [];
  assert.equal(options.length, Number(menuCount), `${name} scoped option count`);
  const afterRemoval = name === 'remove-focused-row' || name === 'arrow-after-removal';
  assert.equal(options.length, expanded === 'true' ? (afterRemoval ? 2 : 3) : 0,
    `${name} options are only present while open`);
  const normalized = {mode, width: Number(width), key, panel, focus, value, triggerDisabled: disabled === 'true',
    expanded: expanded === 'true', menuCount: Number(menuCount), menu: options,
    commits: commits.split(',').filter(Boolean)};
  const {required, trigger, panelRole, panelTree, strip, ...behavior} = expected;
  assert.equal(panelRole, expected.mode === 'picker' ? 'group' : 'tabpanel', `${name} S2 panel role`);
  assert.equal(nativePanelRole, 'tabpanel', `${name} stock Slint panel keeps its role`);
  assert.ok(panelName, `${name} named active panel`);
  behavior.focus = names[behavior.focus] ?? behavior.focus;
  if (panelTree !== undefined) {
    assert.equal(panelTree.trim(), `- ${panelRole} "${panelName}": ${panel.toUpperCase()}`, `${name} accessible panel name and child`);
    const nativeTabs = nativeStrip ? nativeStrip.split(',').map(tab => {
      const [label, disabled, x, width] = tab.split(':');
      assert.ok(disabled === 'true' || disabled === 'false');
      return [label, disabled === 'true', Number(x), Number(width)];
    }) : [];
    assert.deepEqual(nativeTabs.map(tab => tab.slice(0, 2)), strip.map(tab => tab.slice(0, 2)), `${name} tab scope and disabled state`);
    for (const [index, [label, , x, width]] of nativeTabs.entries()) {
      const [, , browserX, browserWidth] = strip[index];
      assert.ok(Math.abs(x - browserX) <= 2 && Math.abs(width - browserWidth) <= 2, `${name} ${label} geometry`);
      if (name === 'wide-disabled-row' || name === 'label-grows-at-fixed-width') {
        assert.equal(width, Math.ceil(browserWidth), `${name} ${label} rounding`);
        if (index > 0) {
          const [, , previousX, previousWidth] = nativeTabs[index - 1];
          assert.equal(x - previousX - previousWidth, 32, `${name} native gap`);
        }
      }
    }
  }
  assert.deepEqual(normalized, behavior, `${name} state and input`);
  if (expected.mode === 'picker') {
    assert.ok(trigger && Math.abs(Number(triggerWidth) - trigger[0]) <= 2, `${name} picker width`);
    assert.equal(Number(triggerHeight), trigger[1], `${name} picker height`);
    assert.equal(Number(indicator), 2, `${name} picker underline`);
  } else {
    assert.equal(trigger, null, `${name} browser picker is absent`);
    assert.equal(Number(triggerWidth), 0, `${name} native picker is absent`);
  }
}

for (const profile of ['automatic', 'manual']) {
  const rows = await lines(profile);
  const native = rows.filter(([kind]) => kind === 'state');
  const paint = rows.filter(([kind]) => kind === 'paint');
  const {steps: expected, paint: browserPaint} = browser.profiles[profile];
  assert.equal(rows.length, checkpoints.length + 1);
  assert.equal(paint.length, 1);
  assert.equal(paint[0][1], '1', `${profile} native capture scale`);
  assert.deepEqual(browserPaint, [[41, 41, 41], [41, 41, 41], [255, 255, 255], [255, 255, 255]], `${profile} pinned underline`);
  assert.deepEqual(paint[0].slice(2).map(pixel => pixel.split(',').map(Number)), browserPaint, `${profile} picker edge paint`);
  assert.deepEqual(Object.keys(expected), checkpoints);
  assert.deepEqual(native.map(([, name]) => name), checkpoints);
  for (const row of native) compare(row, expected[row[1]]);
}
const vertical = await lines('vertical');
assert.equal(vertical.length, 1);
assert.equal(vertical[0][1], 'vertical');
compare(vertical[0], browser.profiles.vertical);
const parityKeys = ['wide-disabled-row', 'narrow-trigger', 'narrow-panel', 'narrow-after', 'narrow-panel-back',
  'narrow-trigger-back', 'narrow-row-option', 'popup-tab', 'popup-backtab', 'popup-escape', 'key-overrides-row',
  'disabled-key-no-commit', 'narrow-row-commits', 'selected-key-disabled-open', 'all-keys-disabled-open',
  'wide-selected-disabled-row', 'label-grows-at-fixed-width',
  'label-grows-after-resize', 'label-shrinks-at-fixed-width', 'label-shrinks-after-resize'];
const parity = await lines('parity');
assert.deepEqual(Object.keys(browser.profiles.parity), parityKeys);
assert.deepEqual(parity.map(([, name]) => name), parityKeys);
for (const row of parity) compare(row, browser.profiles.parity[row[1]]);
console.log(JSON.stringify({checkpoints: 2 * checkpoints.length + 1 + parityKeys.length, thresholds}, null, 2));
