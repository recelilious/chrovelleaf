import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [browserDir, nativeDir] = process.argv.slice(2);
assert(browserDir && nativeDir, 'Usage: node reference/collections-compare.mjs <browser-dir> <native-dir>');
const browser = JSON.parse(readFileSync(join(browserDir, 'collections-browser.json'), 'utf8'));
const parseKeys = keys => keys ? keys.split(',') : [];
const native = new Map();
const metrics = [];
const selectAllReads = [];
for (const line of readFileSync(join(nativeDir, 'collections-native.tsv'), 'utf8').trim().split(/\r?\n/)) {
  const [theme, group, step, focus, selected, actions, scroll, realized, ordered] = line.split('\t');
  if (theme === 'metric') {
    metrics.push({theme: group, rows: +step, modelReads: +focus, snapshotMicroseconds: +selected});
  } else if (theme === 'select-all') {
    const first = Number(focus);
    const repeat = Number(selected);
    const realized = Number(actions);
    assert(realized > 0 && realized <= 6 && first >= 0 && first <= 4 * realized && repeat === 0, line);
    selectAllReads.push({theme: group, rows: +step, first, repeat, realized});
  } else {
    native.set([theme, group, step].join('-'), {
      focus, selected: parseKeys(selected), actions: parseKeys(actions), scrollTop: +scroll, realized: +realized,
      orderedKeys: parseKeys(ordered)
    });
  }
}

function comparePixels(name, samples, nativeName = name) {
  const browserImage = PNG.sync.read(readFileSync(join(browserDir, name + '.png')));
  const nativeImage = readFileSync(join(nativeDir, nativeName + '.rgba'));
  assert.equal(browserImage.width, 320);
  assert.equal(browserImage.height, 160);
  assert.equal(nativeImage.length, 420 * 240 * 4);
  const offset = (x, y) => ((y + 32) * 420 + x) * 4;
  for (const [sample, expected] of Object.entries(samples)) {
    const i = offset(...browser.samples[sample]);
    assert.equal('#' + nativeImage.subarray(i, i + 3).toString('hex'), expected, name + ' ' + sample);
  }
  let different = 0;
  for (let y = 0; y < browserImage.height; y++) {
    for (let x = 0; x < browserImage.width; x++) {
      const i = (y * browserImage.width + x) * 4;
      const j = offset(x, y);
      if (browserImage.data[i] !== nativeImage[j] || browserImage.data[i + 1] !== nativeImage[j + 1]
          || browserImage.data[i + 2] !== nativeImage[j + 2]) different++;
    }
  }
  return {state: name, differingPixels: different, pixelCount: browserImage.width * browserImage.height};
}

let behavior = 0;
let samples = 0;
const pixels = [];
const scrollDifferences = [];
const collection = {};
const modelOrder = {
  before: ['a', 'b', 'c', 'd', 'e', 'f'],
  reordered: ['c', 'a', 'b', 'd', 'e', 'f'],
  removed: ['a', 'b', 'd', 'e', 'f'],
};
for (const [theme, groups] of Object.entries(browser.themes)) {
  for (const [group, states] of Object.entries(groups)) {
    for (const [step, expected] of Object.entries(states)) {
      const name = [theme, group, step].join('-');
      if (group === 'empty' || group === 'loading') {
        pixels.push(comparePixels(name, expected.pixels, theme + '-' + group));
        samples += Object.keys(expected.pixels).length;
        continue;
      }
      const actual = native.get(name);
      assert(actual, 'Missing native state ' + name);
      for (const field of ['focus', 'selected', 'actions']) {
        assert.deepEqual(actual[field], expected[field], name + ' ' + field);
      }
      if (group === 'mutations') {
        assert.deepEqual(actual.orderedKeys, modelOrder[step], name + ' model order');
        const visible = new Map(expected.visibleKeys);
        assert.equal(visible.size, actual.orderedKeys.length, name + ' realized model size');
        for (const [index, key] of visible) {
          assert.equal(key, actual.orderedKeys[index - 1], name + ' key at logical row ' + index);
        }
        collection[name] = {orderedKeys: actual.orderedKeys, browserVisibleKeys: expected.visibleKeys,
          focus: actual.focus, selected: actual.selected};
      }
      behavior++;
      assert(actual.realized <= 6, name + ' created too many rows');
      if (expected.scrollTop !== actual.scrollTop) {
        assert(actual.scrollTop > 0 && expected.scrollTop > 0, name + ' scroll direction');
        scrollDifferences.push({state: name, browser: expected.scrollTop, native: actual.scrollTop});
      }
      if (expected.pixels) {
        pixels.push(comparePixels(name, expected.pixels));
        samples += Object.keys(expected.pixels).length;
      }
    }
  }
}
assert.equal(metrics.length, 4);
assert.equal(selectAllReads.length, 4);
assert.equal(Object.keys(collection).length, 6);
console.log(JSON.stringify({behavior, samples, scrollDifferences, pixels, metrics, selectAllReads, collection}, null, 2));
