// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [baselineDir, browserDir, ...nativeDirs] = process.argv.slice(2);
if (!baselineDir || !browserDir || !nativeDirs.length) {
  throw new Error('Usage: node tools/compare-menu-virtual-rows.mjs BASELINE BROWSER NATIVE [NATIVE...]');
}
const load = directory => JSON.parse(readFileSync(join(directory, 'observed.json'), 'utf8'));
const baseline = load(baselineDir);
const browser = load(browserDir).virtualRows;
const commonSizes = [512, 2048];
const sizes = [...commonSizes, 16384];
assert.deepEqual(browser.map(test => test.options), [2048, 16384]);
for (const directory of nativeDirs) {
  const native = load(directory);
  const summaries = {};
  for (const control of ['combo', 'autocomplete']) {
    const before = baseline.controls[control];
    const after = native.controls[control];
    assert.deepEqual(before.map(test => test.options), commonSizes);
    assert.deepEqual(after.map(test => test.options), sizes);
    for (const test of before) {
      assert.equal(test.open.realized, test.logicalRows);
      assert.ok(test.open.realized >= 64, 'the archived full repeater fails the viewport bound');
    }
    for (const test of after) {
      const expectedKey = `row-${test.options - 1}`;
      assert.equal(test.logicalRows, test.options + test.options / 64);
      for (const phase of [test.open, test.scroll, test.distant]) {
        assert.ok(phase.visible > 0 && phase.realized >= phase.visible && phase.realized < 64);
        assert.ok(phase.realized - phase.visible <= 4, 'only nearby or retained rows may be mounted');
      }
      assert.ok(test.scroll.firstOption > test.open.firstOption);
      assert.equal(test.scroll.sourceReads, 0);
      assert.equal(test.distant.special.index, test.logicalRows - 1);
      assert.equal(test.distant.special.fullyVisible, true);
      assert.equal(test.selectedKey, expectedKey);
      assert.equal(test.filter.realized, 2);
      const reference = browser.find(item => item.options === test.options);
      if (reference) {
        assert.equal(reference.selectedKey, expectedKey);
        for (const phase of [reference.open, reference.scroll, reference.distant]) {
          assert.ok(phase.realizedOptions > 0 && phase.realizedOptions < 64);
        }
      }
    }
    summaries[control] = after.map(({options, open, scroll, distant}) =>
      ({options, open: open.realized, scroll: scroll.realized, distant: distant.realized}));
  }
  console.log(JSON.stringify({directory, platform: native.platform, controls: summaries}));
}
