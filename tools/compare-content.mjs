import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [referenceDir, nativeDir] = process.argv.slice(2);
assert(referenceDir && nativeDir, 'Usage: node tools/compare-content.mjs <browser-captures> <native-captures>');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const {profiles} = read(join(referenceDir, 'observed.json'));
const names = ['light-fine', 'light-coarse', 'dark-fine', 'dark-coarse'];
const sizes = ['S', 'M', 'L', 'XL'];
const comparisons = {};

for (const name of names) {
  const browser = profiles[name];
  const native = read(join(nativeDir, name + '.json'));
  assert.deepEqual(native.surfacePixels, ['outer', 'nested', 'sibling', 'rtl'].map(id => browser.surfacePixels[id]), name);
  assert.deepEqual(native.graphicPixels, browser.graphicPixels, name);
  assert.deepEqual(native.graphicOffsets, browser.baselines.map(({row, icon}) => icon.y - row.y), name);
  assert.deepEqual(native.baselineHeights, browser.baselines.map(({row}) => row.height), name);
  assert.deepEqual(native.baselineOffsets, browser.baselines.map(({row, marker}) => marker.y - row.y), name);
  assert.equal(native.localeValue, browser.values['nested-value'].value, name);
  assert(native.wrapHeight > native.elideHeight && browser.wrap.rect.height > browser.elide.rect.height, name);
  const browserFieldHeights = sizes.map(size => {
    const {labelRect, valueRect} = browser.values['value-' + size];
    return valueRect.y + valueRect.height - labelRect.y;
  });
  comparisons[name] = {
    fonts: [native.font, native.displayFont],
    wrapHeight: {browser: browser.wrap.rect.height, native: native.wrapHeight},
    elideHeight: {browser: browser.elide.rect.height, native: native.elideHeight},
    fieldHeights: {browser: browserFieldHeights, native: native.fieldHeights},
    noLabelHeight: {browser: browser.values['empty-label'].valueRect.height, native: native.bareValueHeight},
  };
  // The native renderer can request a larger single-line box for the installed font.
  for (const [i, height] of native.fieldHeights.entries()) {
    assert(height >= browserFieldHeights[i] && height <= browserFieldHeights[i] + 6, name);
  }
}
console.log(JSON.stringify(comparisons, null, 2));
