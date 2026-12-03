import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';

const [reference, native, dependencies = 'reference'] = process.argv.slice(2);
assert(reference && native, 'Usage: node tools/compare-text-skeleton-lines.mjs REFERENCE NATIVE [REFERENCE_DEPENDENCIES]');
const require = createRequire(resolve(dependencies, 'package.json'));
const {PNG} = require('pngjs');
const pinned = JSON.parse(readFileSync(join(reference, 'reference.json')));
const actual = JSON.parse(readFileSync(join(native, 'native.json')));
const dpr = pinned.dpr;
const origin = 20 * dpr;

function readPng(dir, name) {
  const png = PNG.sync.read(readFileSync(join(dir, name + '.png')));
  assert.equal(png.width, pinned.viewport.width * dpr);
  assert.equal(png.height, pinned.viewport.height * dpr);
  return png;
}

function foreground(png, x, y) {
  const offset = (y * png.width + x) * 4;
  return Math.abs(png.data[offset] - png.data[0]) >= 6;
}

function rectangles(png) {
  const lines = [];
  let current = null;
  for (let y = 0; y < png.height; y++) {
    let x0 = png.width;
    let x1 = -1;
    for (let x = 0; x < png.width; x++) {
      if (foreground(png, x, y)) {
        x0 = Math.min(x, x0);
        x1 = x;
      }
    }
    if (x0 > x1) {
      current = null;
      continue;
    }
    if (!current) {
      current = {x0, x1, y0: y, y1: y};
      lines.push(current);
    }
    current.x0 = Math.min(current.x0, x0);
    current.x1 = Math.max(current.x1, x1);
    current.y1 = y;
  }
  return lines.map(({x0, x1, y0, y1}) => ({
    x: (x0 - origin) / dpr, y: (y0 - origin) / dpr,
    width: (x1 - x0 + 1) / dpr, height: (y1 - y0 + 1) / dpr,
  }));
}

function delta(name, found, wanted, tolerance) {
  assert.equal(found.length, wanted.length,
    name + ' lines: ' + JSON.stringify(found) + ' vs ' + JSON.stringify(wanted));
  let max = 0;
  for (const [i, line] of found.entries()) {
    for (const field of ['x', 'y', 'width', 'height']) {
      const difference = Math.abs(line[field] - wanted[i][field]);
      max = Math.max(max, difference);
      assert(difference <= tolerance,
        name + ' line ' + (i + 1) + ' ' + field + ': ' + line[field] + ' vs ' + wanted[i][field]);
    }
  }
  return max;
}

for (const [name, sample] of Object.entries(pinned.samples)) {
  const measured = actual[name];
  assert.equal(measured.loading, sample.inert, name);
  assert.equal(measured.reducedMotion, true, name);
  assert.equal(measured.width, sample.width, name);
  assert(Math.abs(measured.height - sample.height) <= 1, name + ' outer height: ' + measured.height);
  const png = readPng(native, name);
  const nativeLines = rectangles(png);
  if (!sample.inert) {
    assert(nativeLines.length > 0, 'Settled text must paint.');
    assert.equal(measured.height, actual.wrap.height, 'Loading must preserve layout height.');
    assert.equal(measured.preferredWidth, actual.wrap.preferredWidth, 'Loading must preserve preferred width.');
    assert(!png.data.equals(readPng(native, 'wrap').data), 'Settled text must restore glyph paint.');
    continue;
  }
  const dom = sample.lines.filter(line => line.width > 0).map(line => ({
    ...line, width: Math.min(line.width, sample.width - line.x),
  }));
  const browserLines = rectangles(readPng(reference, name));
  delta('Chromium ' + name, browserLines, dom, 0.5);
  const error = delta('Native ' + name, nativeLines, browserLines, 1.5);
  console.log(name, JSON.stringify(nativeLines), 'max geometry delta', error);
}

const first = readPng(native, 'motion-first');
const second = readPng(native, 'motion-second');
const staticWrap = readPng(native, 'wrap');
assert(staticWrap.data.equals(readPng(native, 'restored-wrap').data),
  'Reduced-motion paint should stay identical when the same layout returns.');
const wrap = rectangles(staticWrap);
assert.equal(actual['motion-first'].reducedMotion, false);
assert.equal(actual['motion-second'].reducedMotion, false);
delta('Motion first', rectangles(first), wrap, 0.5);
delta('Motion second', rectangles(second), wrap, 0.5);
assert(!first.data.equals(second.data), 'Normal-motion frames should show different shimmer phases.');
console.log('Compared loading geometry, settled sizing and normal/reduced motion.');
