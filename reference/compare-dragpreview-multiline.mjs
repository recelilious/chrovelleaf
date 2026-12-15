import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const {PNG} = createRequire(join(resolve(process.env.TRANSFER_REFERENCE_DIR ?? here), 'package.json'))('pngjs');
const [browser, stock, candidate, destination] = process.argv.slice(2);
assert(destination && process.argv.length === 6,
  'Usage: node reference/compare-dragpreview-multiline.mjs browser-dir stock-dir candidate-dir report.json');
const report = JSON.parse(await readFile(join(browser, 'browser.json'), 'utf8'));
assert.equal(report.reports.length, 16);
const results = [];

async function nativeCapture(directory, base, scale) {
  const raw = await readFile(join(directory, base + '.rgba'));
  const first = raw.indexOf(10), second = raw.indexOf(10, first + 1);
  const [width, height, actualScale] = raw.subarray(0, first).toString().split(' ').map(Number);
  assert.equal(actualScale, scale);
  const heights = JSON.parse(raw.subarray(first + 1, second).toString());
  assert.equal(heights.length, 16);
  assert(heights.every(height => height > 0), 'missing native layout measurement');
  const data = raw.subarray(second + 1);
  assert.equal(data.length, width * height * 4);
  await writeFile(join(directory, base + '.png'), PNG.sync.write({width, height, data}));
  return {width, height, heights, data};
}

function inkBands(image, sample, height, scale, dark) {
  const {front, badge} = sample;
  const x = badge && sample.direction === 'rtl' ? badge.x + badge.width + 3 : front.x + 8;
  const end = badge && sample.direction === 'ltr' ? badge.x - 3 : front.x + front.width - 8;
  const firstRow = Math.round(front.y * scale);
  const groups = [];
  for (let y = firstRow + 4; y < Math.floor((front.y + height) * scale) - 4; y++) {
    let ink = 0;
    for (let xPixel = Math.ceil(x * scale); xPixel < Math.floor(end * scale); xPixel++) {
      const p = (y * image.width + xPixel) * 4;
      const [r, g, b] = image.data.subarray(p, p + 3);
      if (dark ? Math.min(r, g, b) >= 155 : Math.max(r, g, b) <= 140) ink++;
    }
    if (ink < 2) continue;
    const row = y - firstRow;
    if (groups.at(-1)?.bottom === row - 1) groups.at(-1).bottom = row;
    else groups.push({top: row, bottom: row});
  }
  // The fixed "ID" label precedes each tested description.
  return sample.description ? groups.slice(1) : groups;
}

function siblingRow(image, sample, scale) {
  const {marker, host} = sample;
  for (let y = Math.round(host.y * scale); y < Math.round((host.y + 180) * scale); y++) {
    for (let x = Math.ceil(marker.x * scale); x < Math.floor((marker.x + marker.width) * scale); x++) {
      const p = (y * image.width + x) * 4;
      const [r, g, b] = image.data.subarray(p, p + 3);
      if (r - g > 30 && r - b > 10) return y;
    }
  }
  assert.fail(sample.name + ' following sibling marker missing');
}

for (const {name, dpr, cases} of report.reports) {
  assert.equal(cases.length, 16);
  const base = dpr + '-' + name;
  const web = PNG.sync.read(await readFile(join(browser, base + '.png')));
  const before = await nativeCapture(stock, base, dpr);
  const after = await nativeCapture(candidate, base, dpr);
  assert.deepEqual([before.width, before.height, after.width, after.height],
    [web.width, web.height, web.width, web.height]);
  cases.forEach((sample, i) => {
    const label = [dpr, name, sample.name].join('/');
    const expected = sample.front.height;
    const dark = name.startsWith('dark');
    const beforeHeight = before.heights[i], afterHeight = after.heights[i];
    const browserBands = inkBands(web, sample, expected, dpr, dark);
    const stockBands = inkBands(before, sample, beforeHeight, dpr, dark);
    const candidateBands = inkBands(after, sample, afterHeight, dpr, dark);
    const browserSibling = siblingRow(web, sample, dpr);
    const stockSibling = siblingRow(before, sample, dpr);
    const candidateSibling = siblingRow(after, sample, dpr);
    assert(Math.abs(afterHeight - expected) <= 1, label + ' preferred height');
    assert(Math.abs(candidateSibling - browserSibling) <= 2, label + ' sibling raster');
    assert.equal(candidateBands.length, sample.textLines.length, label + ' painted line count');
    assert.equal(browserBands.length, candidateBands.length, label + ' comparable browser ink bands');
    const lineOffsets = [];
    for (const [line, ink] of candidateBands.entries()) {
      const browserInk = browserBands[line];
      const anchor = ink.top - browserInk.top;
      const advance = (ink.top - candidateBands[0].top) - (browserInk.top - browserBands[0].top);
      assert(Math.abs(anchor) <= 2, label + ' absolute ink row ' + line);
      assert(Math.abs(advance) <= 2, label + ' accumulated advance ' + line);
      lineOffsets.push({anchor, advance});
    }
    results.push({name, dpr, sample, beforeHeight, afterHeight, browserBands, stockBands, candidateBands,
      browserSibling, stockSibling, candidateSibling, lineOffsets});
  });
}
await writeFile(destination, JSON.stringify({reference: report.s2, chromium: report.chromium,
  font: report.font, results}, null, 2) + '\n');
console.log('Verified ' + results.length + ' multiline geometry and raster cases');
