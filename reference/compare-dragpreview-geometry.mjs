import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const deps = resolve(process.env.TRANSFER_REFERENCE_DIR ?? here);
const {PNG} = createRequire(join(deps, 'package.json'))('pngjs');
const [browser, stock, candidate, destination] = process.argv.slice(2);
assert(destination && process.argv.length === 6,
  'Usage: node reference/compare-dragpreview-geometry.mjs browser-dir stock-dir candidate-dir report.json');
const report = JSON.parse(await readFile(join(browser, 'browser.json'), 'utf8'));
assert.equal(report.reports.length, 16, 'incomplete browser matrix');
const results = [];

async function capture(directory, name, dpr) {
  const basename = dpr + '-' + name;
  const raw = await readFile(join(directory, basename + '.rgba'));
  const endHeader = raw.indexOf(10);
  const endAllocation = raw.indexOf(10, endHeader + 1);
  const [width, height, scale] = raw.subarray(0, endHeader).toString().split(' ').map(Number);
  const allocation = JSON.parse(raw.subarray(endHeader + 1, endAllocation).toString());
  assert.equal(scale, dpr, basename);
  assert.equal(allocation.length, 12);
  const data = raw.subarray(endAllocation + 1);
  assert.equal(data.length, width * height * 4, basename);
  await writeFile(join(directory, basename + '.png'), PNG.sync.write({width, height, data}));
  return {width, height, data, allocation};
}

function crop(image, x, y, scale, frontWidth) {
  const left = Math.round(x * scale), top = Math.round(y * scale);
  const width = Math.round((frontWidth + 16) * scale), height = Math.round(172 * scale);
  assert(left + width <= image.width && top + height <= image.height);
  const data = Buffer.alloc(width * height * 4);
  for (let row = 0; row < height; row++) {
    const start = ((top + row) * image.width + left) * 4;
    image.data.copy(data, row * width * 4, start, start + width * 4);
  }
  return {data, width, height};
}

function geometry(image, scale, frontWidth) {
  const {width, height, data} = image;
  const blue = (r, g, b) => b - r > 65 && b - g > 45 && r < 170;
  const pink = (r, g, b) => r > 175 && g < 140 && b > 105 && r - g > 65;
  const bounds = (predicate, region) => {
    let minX = width, maxX = -1, minY = height, maxY = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (region(x, y) && predicate(data[i], data[i + 1], data[i + 2])) {
        minX = Math.min(x, minX); minY = Math.min(y, minY);
        maxX = Math.max(x, maxX); maxY = Math.max(y, maxY);
      }
    }
    return maxX < 0 ? null : {x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1};
  };
  const wideRows = [];
  for (let y = 0; y < height; y++) {
    let count = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (blue(data[i], data[i + 1], data[i + 2])) count++;
    }
    if (count >= frontWidth * scale * .62) wideRows.push(y);
  }
  const runs = [];
  for (const y of wideRows) {
    if (!runs.length || runs.at(-1).at(-1) + 1 !== y) runs.push([]);
    runs.at(-1).push(y);
  }
  assert(runs.length >= 2, 'front card border runs missing');
  const top = runs[0][0], bottom = runs[1].at(-1);
  const paint = bounds((r, g, b) => r !== 37 || g !== 53 || b !== 69, () => true);
  const badge = bounds(blue, (x, y) => x >= 4 * scale && x < (frontWidth - 4) * scale
    && y >= top + 4 * scale && y <= bottom - 4 * scale);
  const graphic = bounds(pink, () => true);
  return {frontRows: bottom - top + 1, borderRuns: runs,
    paint, badge, graphic};
}

function difference(left, right) {
  assert.equal(left.data.length, right.data.length);
  let changed = 0, sum = 0;
  for (let i = 0; i < left.data.length; i += 4) {
    let drift = 0;
    for (let c = 0; c < 3; c++) drift += Math.abs(left.data[i + c] - right.data[i + c]);
    changed += Number(drift > 0);
    sum += drift;
  }
  const pixels = left.width * left.height;
  return {changedPercent: changed * 100 / pixels, meanRgbError: sum / (pixels * 3)};
}

for (const {name, dpr, cases, coarse} of report.reports) {
  const web = PNG.sync.read(await readFile(join(browser, dpr + '-' + name + '.png')));
  const before = await capture(stock, name, dpr);
  const after = await capture(candidate, name, dpr);
  assert.equal(before.width, after.width);
  assert.equal(before.height, after.height);
  for (const [index, sample] of cases.entries()) {
    const {x, y, width, height} = sample.front;
    const origin = sample.host;
    assert.equal(y, origin.y, sample.name);
    const images = [crop(web, x, y, dpr, width), crop(before, origin.x, origin.y, dpr, width),
      crop(after, origin.x, origin.y, dpr, width)];
    const [browserRaster, stockRaster, candidateRaster] = images.map(image => geometry(image, dpr, width));
    const nativeChange = difference(images[1], images[2]);
    const label = [name, dpr, sample.name].join('/');
    const estimated = height * dpr;
    if (!coarse) assert.equal(nativeChange.changedPercent, 0, label + ' fine changed');
    if (sample.name === 'wrap') {
      assert(candidateRaster.frontRows > sample.minHeight * dpr + 10 * dpr, label + ' wrapped front stayed at its minimum');
    }
    if (coarse && height === 62.5) {
      assert(Math.abs(candidateRaster.frontRows - estimated) <= 1.5,
        label + ' candidate front rows ' + candidateRaster.frontRows);
      assert(stockRaster.frontRows < candidateRaster.frontRows, label + ' stock mismatch not reproduced');
    }
    for (const part of ['graphic', 'badge']) {
      if (!sample[part]) continue;
      const actual = candidateRaster[part];
      const rect = sample[part];
      assert(actual, label + ' ' + part + ' paint missing');
      for (const [key, expected] of Object.entries({x: rect.x - x, y: rect.y - y,
        width: rect.width, height: rect.height})) {
        assert(Math.abs(actual[key] - expected * dpr) <= 2,
          label + ' ' + part + ' ' + key + ': ' + actual[key]);
      }
    }
    if (sample.rear) {
      assert(Math.abs(candidateRaster.paint.height - candidateRaster.frontRows - 6 * dpr) <= 2,
        label + ' rear-card bottom overhang');
    }
    // The forced RTL wrapper aligns the web front to its right while the rear
    // stays at the physical left. Compare the intrinsic card and rear widths.
    const stackWidth = sample.rear ? 4 + sample.rear.width : width;
    assert(Math.abs(candidateRaster.paint.width - stackWidth * dpr) <= 2,
      label + ' front or stack width ' + candidateRaster.paint.width);
    const stockAllocation = before.allocation.slice(index * 2, index * 2 + 2);
    const candidateAllocation = after.allocation.slice(index * 2, index * 2 + 2);
    if (sample.name === 'allocated-stack') assert.deepEqual(candidateAllocation, [288, 144]);
    results.push({name, dpr, sample, stockAllocation, candidateAllocation,
      browserRaster, stockRaster, candidateRaster, stockPixels: difference(images[0], images[1]),
      candidatePixels: difference(images[0], images[2]), nativeChange});
  }
}
await writeFile(destination, JSON.stringify({reference: report.s2, chromium: report.chromium,
  font: report.font, results}, null, 2) + '\n');
console.log('Verified ' + results.length + ' paired preview cases');
