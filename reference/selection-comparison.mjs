import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [reference, native, reportFile, ...options] = process.argv.slice(2);
assert(reference && native && reportFile, 'Usage: node reference/selection-comparison.mjs <reference-dir> <native-dir> <report.json>');
assert(options.every(option => option === '--self-test'), 'Unknown comparison option');
const data = JSON.parse(await readFile(join(reference, 'reference.json'), 'utf8'));
const baseline = JSON.parse(await readFile(new URL('./selection-pixels.json', import.meta.url), 'utf8'));
const width = 48;
const height = 36;
const regionPadding = 4;
const maxEdgeChannelDelta = 12;
const results = [];
const seen = new Set();
const mutations = new Map([
  ['light-ltr-checkbox-M-mixed', 'light-ltr-checkbox-M-on'],
  ['light-ltr-radio-M-on', 'light-ltr-radio-M-off'],
  ['light-ltr-switch-M-on', 'light-rtl-switch-M-on']
]);
const nativeCrop = key => readFile(join(native, key + '.rgba'));

function score(upstream, local, halfWidth, halfHeight, surface) {
  assert.equal(upstream.width, width);
  assert.equal(upstream.height, height);
  assert.equal(local.length, width * height * 4);
  let difference = 0;
  let pixelCount = 0;
  let mismatched = 0;
  let referenceInk = 0;
  let nativeInk = 0;
  for (let y = height / 2 - halfHeight; y < height / 2 + halfHeight; y++) {
    for (let x = width / 2 - halfWidth; x < width / 2 + halfWidth; x++) {
      const offset = (y * width + x) * 4;
      const channels = [0, 1, 2].map(channel => Math.abs(upstream.data[offset + channel] - local[offset + channel]));
      difference += channels[0] + channels[1] + channels[2];
      mismatched += Math.max(...channels) > maxEdgeChannelDelta ? 1 : 0;
      referenceInk += Math.abs(upstream.data[offset] - surface) > maxEdgeChannelDelta ? 1 : 0;
      nativeInk += Math.abs(local[offset] - surface) > maxEdgeChannelDelta ? 1 : 0;
      pixelCount++;
    }
  }
  return {pixelCount, mismatched, referenceInk, nativeInk,
    meanAbsoluteChannelError: +(difference / (3 * pixelCount)).toFixed(3)};
}

function checkBudget(key, row) {
  const [mean, mismatched] = baseline[key];
  assert(row.referenceInk > 0 && row.nativeInk > 0, key + ' is missing visible indicator pixels');
  assert(row.meanAbsoluteChannelError <= mean + 0.6 && row.mismatched <= mismatched + 12,
    `${key}: visual regression, mean RGB error ${row.meanAbsoluteChannelError} (baseline ${mean}), `
    + `mismatched pixels ${row.mismatched} (baseline ${mismatched})`);
}

for (const [profile, cases] of Object.entries(data.matrix)) {
  const surface = profile.startsWith('dark') ? 17 : 255;
  for (const {kind, size, state, mark} of cases) {
    const key = [profile, kind, size, state].join('-');
    assert(!seen.has(key) && Object.hasOwn(baseline, key), 'Unexpected or duplicate matrix case ' + key);
    seen.add(key);
    const upstream = PNG.sync.read(await readFile(join(reference, 'crops', key + '.png')));
    const idle = cases.find(row => row.kind === kind && row.size === size && row.state === 'off');
    const halfWidth = Math.ceil(idle.mark.width / 2) + regionPadding;
    const halfHeight = Math.ceil(idle.mark.height / 2) + regionPadding;
    const measure = local => score(upstream, local, halfWidth, halfHeight, surface);
    const metrics = measure(await nativeCrop(key));
    checkBudget(key, metrics);
    results.push({key, mark, ...metrics});

    if (options.includes('--self-test') && mutations.has(key)) {
      const substituted = measure(await nativeCrop(mutations.get(key)));
      assert(substituted.nativeInk > 0, 'A substituted crop must still contain a visible mark');
      assert.throws(() => checkBudget(key, substituted), /visual regression/,
        'Unexpectedly accepted the wrong native state for ' + key);
    }
  }
}
assert.equal(seen.size, 412);
assert.equal(seen.size, Object.keys(baseline).length);
if (options.includes('--self-test')) {
  assert([...mutations.keys()].every(key => seen.has(key)));
  console.log('Rejected checked glyph in mixed Checkbox, unchecked Radio and mirrored Switch substitutions.');
}
const totals = Object.fromEntries(['checkbox', 'switch', 'radio'].map(kind => {
  const family = results.filter(row => row.key.includes('-' + kind + '-'));
  const max = family.reduce((a, b) => a.meanAbsoluteChannelError >= b.meanAbsoluteChannelError ? a : b);
  return [kind, {
    cases: family.length,
    meanAbsoluteChannelError: +(family.reduce((sum, row) => sum + row.meanAbsoluteChannelError, 0) / family.length).toFixed(3),
    highestError: {key: max.key, meanAbsoluteChannelError: max.meanAbsoluteChannelError}
  }];
}));
await writeFile(reportFile, JSON.stringify({width, height, threshold: maxEdgeChannelDelta, totals, results}, null, 2) + '\n');
console.log(JSON.stringify(totals, null, 2));
