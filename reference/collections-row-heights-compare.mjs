import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [browserDir, nativeDir] = process.argv.slice(2);
assert(browserDir && nativeDir,
  'Usage: node reference/collections-row-heights-compare.mjs <browser-directory> <native-directory>');
const reference = JSON.parse(readFileSync(join(browserDir, 'collections-row-heights-browser.json'), 'utf8'));
const nativeCases = new Map();
for (const line of readFileSync(join(nativeDir, 'collections-row-heights-native.tsv'), 'utf8').trim().split(/\r?\n/)) {
  const [name, step, focus, offset, extent, description, first, realized] = line.split('\t');
  nativeCases.set(name + '/' + step, {focus, offset: +offset, extent: +extent, description: +description,
    first: +first, realized: +realized});
}

function linesInEcho(pixel, width, rowHeight) {
  const bands = [];
  // At End, the 40px Foxtrot row occupies the last 40px of the 158px viewport.
  const bottom = 119;
  const top = bottom - rowHeight;
  for (let y = top + 5; y < bottom - 4; y++) {
    let ink = 0;
    for (let x = 36; x < width - 18; x++) {
      const [r, g, b, a] = pixel(x, y);
      if (a === 255 && Math.max(r, g, b) < 190 && Math.max(r, g, b) - Math.min(r, g, b) <= 6) ink++;
    }
    if (ink >= 2) {
      const last = bands.at(-1);
      const glyphGap = y < top + 28 ? 5 : 4;
      if (last && y - last[1] <= glyphGap) last[1] = y;
      else bands.push([y, y]);
    }
  }
  return bands;
}

assert.equal(nativeCases.get('fixed/end').offset, 82);
for (const test of reference.cases) {
  const {width, wrap} = test;
  const name = width + (wrap ? '-wrap' : '-truncate');
  for (const step of ['first', 'end', 'pageUp', 'reordered', 'filtered', 'replaced']) {
    const entry = nativeCases.get(name + '/' + (step === 'pageUp' ? 'page-up' : step));
    const browser = test[step];
    assert.equal(browser.viewport, 158);
    assert.equal(entry.focus, browser.focus, name + '/' + step + ' focus');
    assert.equal(entry.extent, browser.extent, name + '/' + step + ' extent');
    assert(entry.realized <= 6, name + '/' + step + ' realization');
    const maxOffset = browser.extent - browser.viewport;
    assert(browser.offset >= 0 && browser.offset <= maxOffset, name + '/' + step + ' browser bounds');
    if (step === 'pageUp') {
      assert.equal(entry.offset, width === 220 ? 120 : 80, name + ' fully revealed page target');
    } else if (['reordered', 'filtered', 'replaced'].includes(step)) {
      assert.equal(entry.offset, maxOffset, name + '/' + step + ' native focus reveal');
    } else {
      assert.equal(entry.offset, browser.offset, name + '/' + step + ' offset');
    }
  }

  const row = test.end.rows.e;
  assert.equal(nativeCases.get(name + '/end').description, row.height);
  const browserImage = PNG.sync.read(readFileSync(join(browserDir, name + '-end.png')));
  assert.equal(browserImage.width, width);
  assert.equal(browserImage.height, 160);
  const native = readFileSync(join(nativeDir, 'light-' + name + '-end.rgba'));
  assert.equal(native.length, 420 * 240 * 4);
  const browserPixel = (x, y) => browserImage.data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4);
  const nativePixel = (x, y) => native.subarray(((y + 32) * 420 + x) * 4, ((y + 32) * 420 + x) * 4 + 4);
  const expectedLines = 1 + row.slots.description.height / parseFloat(row.slots.description.lineHeight);
  const browserInk = linesInEcho(browserPixel, width, row.height);
  const nativeInk = linesInEcho(nativePixel, width, row.height);
  assert.equal(browserInk.length, expectedLines, name + ' browser text bands ' + JSON.stringify(browserInk));
  assert.equal(nativeInk.length, expectedLines, name + ' native text bands ' + JSON.stringify(nativeInk));
  const offsets = Object.fromEntries(['pageUp', 'reordered', 'filtered', 'replaced'].map(step => [
    step, {browser: test[step].offset, native: nativeCases.get(name + '/' + (step === 'pageUp' ? 'page-up' : step)).offset}
  ]));
  console.log(JSON.stringify({name, echoHeight: row.height, end: test.end.offset, offsets, browserInk, nativeInk}));
}
