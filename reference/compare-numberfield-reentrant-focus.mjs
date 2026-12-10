import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [, , browserPath, nativePath, ...extra] = process.argv;
assert(browserPath && nativePath && !extra.length,
  'Usage: node reference/compare-numberfield-reentrant-focus.mjs <browser JSON> <native TSV>');

const browser = JSON.parse(readFileSync(browserPath, 'utf8'));
const native = readFileSync(nativePath, 'utf8').trimEnd().split(/\r?\n/).map(line => line.split('\t'));
const {s2} = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url), 'utf8'));
assert.deepEqual(browser.reference, {version: s2.version, commit: s2.commit, chromium: '141.0.7390.37'});

const themes = {
  light: {outline: [75, 117, 255], strong: [19, 19, 19], neutral: [218, 218, 218]},
  dark: {outline: [64, 105, 253], strong: [242, 242, 242], neutral: [57, 57, 57]}
};
const phases = ['retained', 'afterSibling', 'disabled', 'enabled'];
let row = 0;
for (const [theme, colors] of Object.entries(themes)) {
  assert.deepEqual(Object.keys(browser[theme]), ['redirect', 'clear']);
  for (const action of ['redirect', 'clear']) {
    const entry = browser[theme][action];
    const returning = action === 'redirect';
    assert.deepEqual(entry.events, [
      {target: 'sibling', trusted: true, activeIsTarget: true},
      {target: 'sibling-callback', activeIsTarget: true},
      ...(returning ? [{target: 'editor', trusted: true, activeIsTarget: true}] : [])
    ], `${theme}/${action} document capture order`);
    for (const phase of phases) {
      const label = `${theme}/${action}/${phase}`;
      const active = returning && phase === 'afterSibling' ? 'editor' : 'body';
      const painted = phase === 'retained' || active === 'editor';
      const border = painted ? colors.strong : colors.neutral;
      const sample = entry[phase];
      assert.equal(sample.active, active, label);
      assert.deepEqual(sample.outline, painted ? [`rgb(${colors.outline.join(', ')})`, '2px', '2px'] : null, label);
      assert.equal(sample.pixels.length, 6, label);
      const outlineColumns = sample.pixels.flatMap((pixel, col) => pixel.join() === colors.outline.join() ? [col] : []);
      assert.deepEqual(outlineColumns, painted ? [1, 2] : [], label);
      assert.deepEqual(sample.pixels[5], border, label);
      assert.deepEqual(native[row++], [theme, action, phase, active, painted ? '2' : '0', border.join()], label);
    }
  }
}
assert.equal(native.length, row, 'Unexpected native capture rows');
console.log(`Compared ${row} NumberField reentrant outside-focus frames`);
