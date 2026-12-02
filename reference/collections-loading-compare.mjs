import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [browserDir, nativeDir] = process.argv.slice(2);
assert(browserDir && nativeDir, 'Usage: node reference/collections-loading-compare.mjs <browser-dir> <native-dir>');
const browser = JSON.parse(readFileSync(join(browserDir, 'collections-loading-browser.json'), 'utf8'));
const native = new Map();
const prefetch = new Map();
for (const line of readFileSync(join(nativeDir, 'collections-loading-native.tsv'), 'utf8').trim().split(/\r?\n/)) {
  const [stage, ...fields] = line.split('\t');
  const [rows, scroll, realized, requests] = fields.map(Number);
  if (stage.startsWith('prefetch-')) prefetch.set(stage + '/' + rows, scroll);
  else native.set(stage, {rows, scroll, realized, requests});
}

function nativeImage(stage) {
  const data = readFileSync(join(nativeDir, 'light-loading-' + stage + '.rgba'));
  assert.equal(data.length, 420 * 240 * 4);
  return (x, y) => data.subarray(((y + 32) * 420 + x) * 4, ((y + 32) * 420 + x) * 4 + 3);
}

function color([r, g, b]) {
  if (b - r > 35 && b - g > 35) return 'blue';
  if (r === g && g === b && r >= 200 && r <= 245) return 'gray';
  return '';
}

function ring(pixel, [left, top, width, height]) {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  const counts = {blue: 0, gray: 0};
  for (let y = top - 5; y < top + height + 5; y++) {
    for (let x = left - 5; x < left + width + 5; x++) {
      const ink = color(pixel(x, y));
      if (!ink) continue;
      counts[ink]++;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return {bounds: [x0, y0, x1 - x0 + 1, y1 - y0 + 1], ...counts};
}

function countInk(pixel, matches) {
  let count = 0;
  for (let y = 3; y < 157; y++) {
    for (let x = 120; x < 200; x++) {
      if (matches(pixel(x, y))) count++;
    }
  }
  return count;
}

function progressInk(pixel) {
  return countInk(pixel, rgb => color(rgb) === 'blue');
}

function darkInk(pixel) {
  return countInk(pixel, ([r, g, b]) => Math.max(r, g, b) < 120);
}

function pixelsDiffer(a, b) {
  for (let y = 64; y < 96; y++) {
    for (let x = 144; x < 176; x++) {
      if (!a(x, y).equals(b(x, y))) return true;
    }
  }
  return false;
}

const result = {};
const requests = {
  initial: 0, 'initial-error': 0, 'initial-retry': 0, empty: 0, 'default-empty': 0, 'append-empty': 0,
  'append-ready': 1, appending: 1, 'append-error': 1, 'append-retry': 2, 'append-complete': 2
};
for (const [stage, state] of Object.entries(browser.cases)) {
  const observed = native.get(stage);
  assert(observed, stage + ' missing native result');
  assert.equal(observed.rows, Number(state.rows), stage + ' row count');
  assert.equal(observed.scroll || 0, state.scroll, stage + ' scroll offset');
  assert(observed.realized <= 6, stage + ' bounded delegates');
  assert.equal(observed.requests, requests[stage], stage + ' native request count');

  const pixel = nativeImage(stage);
  if (state.progress) {
    const {box, label, value} = state.progress;
    assert.equal(label, stage.startsWith('initial') ? 'Loading…' : 'Loading more…');
    assert.equal(value, null);
    const web = PNG.sync.read(readFileSync(join(browserDir, 'loading-' + stage + '.png')));
    assert.deepEqual([web.width, web.height], [320, 160]);
    const webPixel = (x, y) => web.data.subarray((y * 320 + x) * 4, (y * 320 + x) * 4 + 3);
    for (const [platform, read] of [['native', pixel], ['browser', webPixel]]) {
      const measured = ring(read, box);
      assert.deepEqual(measured.bounds, box, stage + '/' + platform + ' progress bounds');
      assert(measured.blue > 20 && measured.gray > 10, stage + '/' + platform + ' progress fill and track');
    }
  } else {
    assert.equal(progressInk(pixel), 0, stage + ' has no progress');
    if (state.empty || state.retry) assert(darkInk(pixel) > 30, stage + ' host rendering');
    if (stage === 'default-empty') assert.equal(darkInk(pixel), 0, stage + ' empty surface');
  }
  result[stage] = {rows: observed.rows, scroll: observed.scroll, requests: observed.requests,
    progress: state.progress?.box ?? null};
}

for (const stage of ['custom-initial', 'custom-append-empty']) {
  const custom = nativeImage(stage);
  assert.equal(progressInk(custom), 0, stage + ' custom slot replaces progress');
  assert(darkInk(custom) > 30, stage + ' custom slot remains visible');
}
assert(pixelsDiffer(nativeImage('motion-first'), nativeImage('motion-second')), 'normal motion advances the arc');
assert(!pixelsDiffer(nativeImage('initial'), nativeImage('initial-retry')), 'reduced motion keeps the arc stationary');
for (const [width, observations] of Object.entries(browser.prefetch)) {
  for (const remaining of [159, 158]) {
    assert.equal(prefetch.get('prefetch-' + width + '/' + remaining),
      observations.find(point => point.remaining === remaining)?.requested, width + '/' + remaining + ' prefetch');
  }
}
console.log(JSON.stringify({stages: result, prefetchRemaining: 158}, null, 2));
