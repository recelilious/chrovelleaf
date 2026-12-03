import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const [nativeDirectory, browserDirectory] = process.argv.slice(2);
assert(nativeDirectory && browserDirectory,
  'Usage: node reference/compare-numberfield-focus.mjs <native output> <browser output>');
const browser = JSON.parse(await readFile(join(browserDirectory, 'browser-focus.json'), 'utf8'));
const outlineDifferences = new Map([
  ['disabled', [0, 2]],
  ['reenabled', [0, 2]],
  ['script-after-host-key', [0, 2]],
  ['script-after-host-pointer-move', [2, 0]]
]);
const draftDifferences = new Map([
  ['keyboard-stepper-cancel', ['13', '15']],
  ['held-after-stepper-blur', ['11', '15']],
  ['release-after-stepper-blur', ['11', '15']]
]);

let compared = 0;
let differencesSeen = 0;
for (const [theme, color] of [['light', 'rgb(75, 117, 255)'], ['dark', 'rgb(64, 105, 253)']]) {
  const text = await readFile(join(nativeDirectory, `native-focus-${theme}.tsv`), 'utf8');
  const native = new Map(text.replace(/\r?\n$/, '').split(/\r?\n/).map(line => {
    const [state, active, width, offset, draft] = line.split('\t');
    return [state, {active, width: Number(width), offset: Number(offset), draft}];
  }));
  const expected = {...browser[theme], ...browser.lifecycle[theme]};
  const settled = expected['disabled-settled'];
  assert.deepEqual(settled, expected.disabled, `${theme}: disabled browser outline after 180 ms`);
  assert.deepEqual([...native.keys()].sort(), Object.keys(expected).filter(key => key !== 'disabled-settled').sort());

  for (const [name, actual] of native) {
    const {active, draft, outlines} = expected[name];
    const [groupOutline, ...childOutlines] = outlines;
    const state = `${theme} ${name}`;
    assert.deepEqual(childOutlines, [null, null, null], `${state}: separate editor and stepper outlines`);
    if (groupOutline) assert.deepEqual(groupOutline, [color, '2px', '2px'], `${state}: upstream geometry and color`);
    assert.equal(actual.active, active, `${state}: focus owner`);
    const draftDifference = draftDifferences.get(name);
    if (draftDifference) {
      assert.deepEqual([actual.draft, draft], draftDifference, `${state}: repeat after scripted blur`);
    } else {
      assert.equal(actual.draft, draft, `${state}: draft`);
    }
    const browserWidth = groupOutline ? 2 : 0;
    const difference = outlineDifferences.get(name);
    const width = difference ? difference[0] : browserWidth;
    assert.deepEqual([actual.width, actual.offset], [width, width], `${state}: native outline geometry`);
    if (difference) {
      assert.equal(browserWidth, difference[1], `${state}: documented browser outline`);
      differencesSeen++;
    } else if (draftDifference) {
      differencesSeen++;
    } else {
      compared++;
    }
  }
}
console.log(`NumberField focus: ${compared} matching states and ${differencesSeen} documented differences across light and dark (Chromium ${browser.reference.chromium}).`);
