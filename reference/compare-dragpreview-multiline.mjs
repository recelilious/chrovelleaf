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

function inkBands(image, sample, scale, dark) {
  const {front, badge, textLines, lineHeight} = sample;
  const x = badge && sample.direction === 'rtl' ? badge.x + badge.width + 3 : front.x + 8;
  const end = badge && sample.direction === 'ltr' ? badge.x - 3 : front.x + front.width - 8;
  const firstRow = Math.round(front.y * scale);
  // Partition the slot between the reference line centers. The center of
  // the ink mass remains measurable when a glyph has a detached accent.
  return textLines.map(({y, height}) => {
    const start = Math.round((y + (height - lineHeight) / 2) * scale);
    const stop = Math.round((y + (height + lineHeight) / 2) * scale);
    const rows = [];
    for (let row = start; row < stop; row++) {
      let ink = 0;
      for (let column = Math.ceil(x * scale); column < Math.floor(end * scale); column++) {
        const p = (row * image.width + column) * 4;
        const [r, g, b] = image.data.subarray(p, p + 3);
        if (dark ? Math.min(r, g, b) >= 155 : Math.max(r, g, b) <= 140) ink++;
      }
      if (ink) rows.push({row: row - firstRow, ink});
    }
    if (!rows.length) return null;
    let remaining = (rows.reduce((sum, row) => sum + row.ink, 0) + 1) / 2;
    const median = rows.find(row => (remaining -= row.ink) <= 0).row;
    return {top: rows[0].row, bottom: rows.at(-1).row, median};
  });
}
function sameFront(before, after, front, scale) {
  const left = Math.round(front.x * scale);
  const right = Math.round((front.x + front.width) * scale);
  for (let row = Math.round(front.y * scale); row < Math.round((front.y + front.height) * scale); row++) {
    const start = (row * before.width + left) * 4;
    const end = (row * before.width + right) * 4;
    if (!before.data.subarray(start, end).equals(after.data.subarray(start, end))) return false;
  }
  return true;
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
    const browserBands = inkBands(web, sample, dpr, dark);
    const stockBands = inkBands(before, sample, dpr, dark);
    const candidateBands = inkBands(after, sample, dpr, dark);
    const browserSibling = siblingRow(web, sample, dpr);
    const stockSibling = siblingRow(before, sample, dpr);
    const candidateSibling = siblingRow(after, sample, dpr);
    assert.equal(afterHeight, expected, label + ' preferred height');
    const singleLineUnchanged = sample.textLines.length === 1 ? sameFront(before, after, sample.front, dpr) : null;
    if (singleLineUnchanged !== null) assert(singleLineUnchanged, label + ' stock single-line pixels');
    assert(Math.abs(candidateSibling - browserSibling) <= 1, label + ' sibling raster');
    assert(candidateBands.every(Boolean), label + ' painted line missing');
    assert(browserBands.every(Boolean), label + ' browser line missing');
    const lineOffsets = [];
    for (const [line, ink] of candidateBands.entries()) {
      const browserInk = browserBands[line];
      const anchor = ink.median - browserInk.median;
      const advance = (ink.median - candidateBands[0].median) - (browserInk.median - browserBands[0].median);
      assert(Math.abs(anchor) <= 2, label + ' absolute ink row ' + line);
      assert(Math.abs(advance) <= 2, label + ' accumulated advance ' + line);
      lineOffsets.push({anchor, advance});
    }
    results.push({name, dpr, sample, beforeHeight, afterHeight, browserBands, stockBands, candidateBands,
      browserSibling, stockSibling, candidateSibling, lineOffsets, singleLineUnchanged});
  });
}
await writeFile(destination, JSON.stringify({reference: report.s2, chromium: report.chromium,
  font: report.font, results}, null, 2) + '\n');
console.log('Verified ' + results.length + ' multiline geometry and raster cases');
