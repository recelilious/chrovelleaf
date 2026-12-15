import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const {PNG} = createRequire(join(resolve(process.env.TRANSFER_REFERENCE_DIR ?? here), 'package.json'))('pngjs');
const [browser, stock, candidate, destination] = process.argv.slice(2);
assert(destination && process.argv.length === 6,
  'Usage: node reference/compare-dragpreview-allocation.mjs browser-dir stock-dir candidate-dir report.json');
const report = JSON.parse(await readFile(join(browser, 'browser.json'), 'utf8'));
assert.equal(report.reports.length, 16);
const results = [];

async function nativeCapture(directory, name, dpr) {
  const base = join(directory, dpr + '-' + name);
  const raw = await readFile(base + '.rgba');
  const header = raw.indexOf(10);
  const allocationEnd = raw.indexOf(10, header + 1);
  const [width, height, scale] = raw.subarray(0, header).toString().split(' ').map(Number);
  const allocation = JSON.parse(raw.subarray(header + 1, allocationEnd).toString());
  const data = raw.subarray(allocationEnd + 1);
  assert.equal(scale, dpr, base);
  assert.equal(allocation.length, 54, base);
  assert.equal(data.length, width * height * 4, base);
  await writeFile(base + '.png', PNG.sync.write({width, height, data}));
  return {width, height, data, allocation};
}

function pixelBounds(image, left, top, right, bottom) {
  let minX = right, minY = bottom, maxX = -1, maxY = -1;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    const i = (y * image.width + x) * 4;
    if (image.data[i] === 37 && image.data[i + 1] === 53 && image.data[i + 2] === 69) continue;
    minX = Math.min(x, minX);
    minY = Math.min(y, minY);
    maxX = Math.max(x, maxX);
    maxY = Math.max(y, maxY);
  }
  assert(maxX >= minX && maxY >= minY, 'missing preview pixels');
  return {left: minX, top: minY, right: maxX + 1, bottom: maxY + 1};
}

function layerGeometry(image, sample, dpr, label) {
  const {x, y} = sample.host;
  const left = Math.round((x - 40) * dpr);
  const right = Math.round((x + 330) * dpr);
  const tile = {left, top: Math.round(y * dpr), right, bottom: Math.round((y + 76) * dpr)};
  const paint = pixelBounds(image, tile.left, tile.top, tile.right, tile.bottom);
  // Only the front can paint in the first rows, and only the rear can
  // paint in the very last rows of a stack. Curves at either end of each
  // row are symmetric, so their midpoint measures absolute placement.
  const band = Math.floor(3 * dpr);
  const center = bounds => (bounds.left + bounds.right) / 2;
  const front = pixelBounds(image, left, paint.top, right, paint.top + band);
  const rear = sample.rear ? pixelBounds(image, left, paint.bottom - band, right, paint.bottom) : null;
  const bottom = (sample.front.y + sample.front.height) * dpr;
  const frontBottomRows = [];
  for (let row = Math.floor(bottom) - 2; row < Math.ceil(bottom) + 1; row++) {
    let blue = 0;
    for (let x = left; x < right; x++) {
      const i = (row * image.width + x) * 4;
      const [r, g, b] = image.data.subarray(i, i + 3);
      if (b - r > 65 && b - g > 45 && r < 170) blue++;
    }
    if (blue >= sample.front.width * dpr * .6) frontBottomRows.push(row);
  }
  assert(frontBottomRows.length, label + ' front bottom border');
  return {tile, paint, frontBand: front, frontBottomRows, rearBand: rear, frontCenter: center(front),
    rearCenter: rear && center(rear)};
}

function sameInterior(before, after, left, top, width, height, dx) {
  for (let y = top; y < top + height; y++) {
    const old = (y * before.width + left) * 4;
    const current = (y * after.width + left + dx) * 4;
    if (!before.data.subarray(old, old + width * 4).equals(after.data.subarray(current, current + width * 4))) {
      return false;
    }
  }
  return true;
}

for (const {name, dpr, cases} of report.reports) {
  assert.equal(cases.length, 18);
  const web = PNG.sync.read(await readFile(join(browser, dpr + '-' + name + '.png')));
  const before = await nativeCapture(stock, name, dpr);
  const after = await nativeCapture(candidate, name, dpr);
  assert.deepEqual([before.width, before.height, after.width, after.height],
    [web.width, web.height, web.width, web.height]);
  for (const [index, sample] of cases.entries()) {
    const label = [name, dpr, sample.name].join('/');
    const {host, wrapper, front, rear} = sample;
    const offset = sample.direction === 'rtl' ? wrapper.width - front.width : 0;
    assert.equal(front.x, wrapper.x + offset, label);
    assert.equal(front.y, wrapper.y, label);
    if (rear) assert.deepEqual(rear, {x: wrapper.x + 4, y: wrapper.y + 4,
      width: front.width + 2, height: front.height + 2}, label);
    const [browserRaster, stockRaster, candidateRaster] = [web, before, after]
      .map(image => layerGeometry(image, sample, dpr, label));
    const near = (actual, expected, what) => assert(Math.abs(actual - expected) <= 2,
      label + ' ' + what + ': ' + actual + ' vs ' + expected);
    near(candidateRaster.frontCenter, (front.x + front.width / 2) * dpr, 'front center');
    if (rear) near(candidateRaster.rearCenter, (rear.x + rear.width / 2) * dpr, 'rear center');
    for (const [side, position] of Object.entries(browserRaster.paint)) {
      near(candidateRaster.paint[side], position, 'paint ' + side);
    }
    const measured = image => image.allocation.slice(index * 3, index * 3 + 3);
    assert.deepEqual(measured(after), [wrapper.x - host.x, wrapper.y - host.y, wrapper.width],
      label + ' native wrapper');
    const movement = candidateRaster.frontCenter - stockRaster.frontCenter;
    near(movement, offset * dpr, 'stock to corrected front movement');
    if (rear) near(candidateRaster.rearCenter, stockRaster.rearCenter, 'stock to corrected rear movement');
    const dx = offset * dpr;
    let interiorPixelEqual = null;
    if (Number.isInteger(dx)) {
      const inset = Math.ceil(8 * dpr);
      interiorPixelEqual = sameInterior(before, after, Math.round(host.x * dpr) + inset,
        Math.round(host.y * dpr) + inset, Math.floor(front.width * dpr) - 2 * inset,
        Math.floor(front.height * dpr) - 2 * inset, dx);
      assert(interiorPixelEqual, label + ' front interior changed');
    }
    results.push({name, dpr, sample, stockWrapper: measured(before), candidateWrapper: measured(after),
      browserRaster, stockRaster, candidateRaster, interiorPixelEqual});
  }
}
await writeFile(destination, JSON.stringify({reference: report.s2, chromium: report.chromium,
  font: report.font, results}, null, 2) + '\n');
console.log('Verified ' + results.length + ' paired absolute preview placements');
