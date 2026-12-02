import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const require = createRequire(new URL('../reference/package.json', import.meta.url));
const {PNG} = require('pngjs');
const [reference, native, report] = process.argv.slice(2);
assert.ok(reference && native, 'Usage: node tools/compare-overlays.mjs <reference-dir> <native-dir> [report.json]');
const browser = JSON.parse(await readFile(join(reference, 'browser.json'), 'utf8'));
const results = {};

function sample(image, width, height, dpr, x, y) {
  const channels = [[], [], []];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const px = Math.max(0, Math.min(width - 1, Math.floor(x * dpr) + dx));
      const py = Math.max(0, Math.min(height - 1, Math.floor(y * dpr) + dy));
      for (let index = 0; index < channels.length; index++) {
        channels[index].push(image[4 * (width * py + px) + index]);
      }
    }
  }
  return channels.map(values => values.sort((a, b) => a - b)[4]);
}

function panelLocation(bounds) {
  const [x, y, width, height] = bounds;
  return [x + width - Math.min(5, width / 4), y + height / 2];
}

const matrices = (await readdir(native)).filter(name => /^geometry-\d+\.csv$/.test(name));
assert.ok(matrices.length, 'No native geometry matrices in ' + native);
for (const file of matrices) {
  const text = await readFile(join(native, file), 'utf8');
  for (const row of text.trim().split(/\r?\n/).slice(1)) {
    const [theme, scale, scenario, ...parts] = row.split(',');
    const dpr = Number(scale);
    const id = [theme, scale, scenario].join('-');
    assert.ok(browser.cases[id]?.surface, 'Missing browser state ' + id);
    const browserBounds = browser.cases[id].surface;
    const nativeBounds = parts.map(Number);
    assert.ok(nativeBounds.every(Number.isFinite) && Math.min(...nativeBounds.slice(2)) > 0, id);
    const png = PNG.sync.read(await readFile(join(reference, id + '.png')));
    const rgba = await readFile(join(native, id + '.rgba'));
    assert.equal(rgba.length, png.width * png.height * 4, 'Native image size ' + id);
    const browserPixel = sample(png.data, png.width, png.height, dpr, ...panelLocation(browserBounds));
    const nativePixel = sample(rgba, png.width, png.height, dpr, ...panelLocation(nativeBounds));
    assert.deepEqual(nativePixel, browserPixel, 'Interior surface color ' + id);
    const record = {
      browserBounds, nativeBounds,
      geometryDelta: nativeBounds.map((value, index) => Number((value - browserBounds[index]).toFixed(2))),
      interiorRgb: nativePixel
    };
    if (['dialog', 'alert', 'custom', 'container', 'fullscreen'].includes(scenario)) {
      const browserBackdrop = sample(png.data, png.width, png.height, dpr, 3, 3);
      const nativeBackdrop = sample(rgba, png.width, png.height, dpr, 3, 3);
      assert.ok(nativeBackdrop.every((value, index) => Math.abs(value - browserBackdrop[index]) <= 1),
        'Backdrop color ' + id);
      record.backdropRgb = {browser: browserBackdrop, native: nativeBackdrop};
    }
    results[id] = record;
  }
}

if (report) await writeFile(report, JSON.stringify({browser: browser.browser, cases: results}, null, 2) + '\n');
const cases = Object.entries(results);
for (const [id, {geometryDelta, interiorRgb}] of cases) {
  if (id.startsWith('light-')) console.log(id, 'geometry delta', geometryDelta, 'surface RGB', interiorRgb);
}
console.log(cases.length + ' state/scale comparisons passed for panel fills and sampled modal backdrops');
