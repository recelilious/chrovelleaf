import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [referenceDir, nativeDir] = process.argv.slice(2);
assert(referenceDir && nativeDir, 'Usage: node tools/compare-content.mjs <browser-captures> <native-captures>');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const {profiles, upstream} = read(join(referenceDir, 'observed.json'));
assert.deepEqual(upstream, read(new URL('../research/upstreams.json', import.meta.url)).s2);
const names = ['light-fine', 'light-coarse', 'dark-fine', 'dark-coarse'];
const sizes = ['S', 'M', 'L', 'XL'];
const partNames = ['header', 'content', 'footer', 'keyboard'];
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
  assert.deepEqual(native.parts.children, [
    browser.header.text, ...browser.content.children, browser.footer.text, browser.keyboard.text,
  ], name + ' composed child text');
  assert.equal(native.parts.contentSlot, browser.content.slot, name + ' named Content slot');
  assert.equal(native.parts.contentChildOrder, true, name + ' ordered Content children');
  assert.deepEqual(native.parts.hiddenHeights.map(height => height === 0),
    [...browser.hiddenSlots, !browser.hiddenText[2]], name + ' hidden slot or shortcut');
  const parts = {};
  for (const [index, part] of partNames.entries()) {
    const expected = browser[part].rect.height;
    const actual = native.parts.heights[index];
    assert(expected > 0 && actual > 0, name + ' visible ' + part);
    parts[part] = {browserHeight: expected, nativeHeight: actual};
  }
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
    parts,
  };
  // The native renderer can request a larger single-line box for the installed font.
  for (const [i, height] of native.fieldHeights.entries()) {
    assert(height >= browserFieldHeights[i] && height <= browserFieldHeights[i] + 6, name);
  }
}
console.log(JSON.stringify(comparisons, null, 2));
