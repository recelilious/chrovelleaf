import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {capSamples, scales, view} from '../reference/divider-caps.mjs';
import {placementProfiles} from '../reference/divider-placement.mjs';
import {themes} from '../reference/profiles.mjs';

const [browser, native, output, mode, ...extra] = process.argv.slice(2);
assert(browser && native && output && (!mode || mode === '--baseline') && !extra.length,
  'Usage: node tools/compare-divider-coverage.mjs BROWSER NATIVE REPORT_JSON [--baseline]');
const {PNG} = createRequire(new URL('../reference/package.json', import.meta.url))('pngjs');
const read = (dir, file) => readFileSync(join(dir, file));
const manifest = JSON.parse(read(browser, 'manifest.json'));
const {s2} = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url)));
assert.deepEqual(manifest, {upstream: s2, chromium: '141.0.7390.37', scales, view, geometries: placementProfiles});

function pixel(data, stride, x, y) {
  const offset = (y * stride + x) * 4;
  assert.equal(data[offset + 3], 255, 'Expected a composited opaque swatch');
  return data.subarray(offset, offset + 3);
}

const records = [];
for (const theme of themes) {
  // The aligned 2x center supplies an independent solid reference for each overlay.
  const solid = PNG.sync.read(read(browser, '2-' + theme + '-aligned.png'));
  assert.deepEqual([solid.width, solid.height], [view.width * 2, view.height * 2]);
  const inks = new Map(capSamples(theme, placementProfiles[0]).map(s => [
    s.id, pixel(solid.data, solid.width, Math.floor(2 * s.x + s.width), Math.floor(2 * s.y + s.height))
  ]));
  for (const scale of scales) {
    for (const profile of placementProfiles.filter(p => !p.short)) {
      const stem = [scale, theme, profile.name].join('-');
      const reference = PNG.sync.read(read(browser, stem + '.png'));
      const bounds = JSON.parse(read(browser, stem + '.json'));
      const actual = read(native, stem + '-shipped.rgba');
      const stride = view.width * scale;
      assert.deepEqual([reference.width, reference.height], [stride, view.height * scale], stem);
      assert.equal(actual.length, reference.data.length, stem);
      for (const sample of capSamples(theme, profile)) {
        const {id, x, y, width, height, orientation} = sample;
        assert.deepEqual(bounds[id], [x, y, width, height], stem + '/' + id);
        const [left, top, right, bottom] = [x, y, x + width, y + height].map(v => Math.round(v) * scale);
        const horizontal = orientation === 'horizontal';
        const [start, end, low, high] = horizontal ? [left, right, top, bottom] : [top, bottom, left, right];
        // Exclude both caps and one guard pixel. Include a clear row on either side of the body.
        const inset = (high - low) / 2 + 1;
        const backdrop = Buffer.from(sample.backdrop.slice(1), 'hex');
        const ink = inks.get(id);
        let pixels = 0, partial = 0, maxModelError = 0, maxNativeError = 0, failures = 0, worst;
        for (let minor = Math.floor(low) - 1; minor <= Math.ceil(high); minor++) {
          const fraction = Math.max(0, Math.min(high, minor + 1) - Math.max(low, minor));
          const model = Array.from(ink, (v, i) => Math.round(backdrop[i] + fraction * (v - backdrop[i])));
          for (let major = Math.ceil(start + inset); major < Math.floor(end - inset); major++) {
            const [px, py] = horizontal ? [major, minor] : [minor, major];
            const expected = pixel(reference.data, stride, px, py);
            const seen = pixel(actual, stride, px, py);
            pixels++;
            const edge = fraction > 0 && fraction < 1;
            if (edge) partial++;
            let error = 0;
            for (let c = 0; c < 3; c++) {
              maxModelError = Math.max(maxModelError, Math.abs(model[c] - expected[c]));
              error = Math.max(error, Math.abs(seen[c] - expected[c]));
            }
            if (error > 2) failures++;
            if (mode === '--baseline' && (error > 2) !== edge) {
              assert.fail(stem + '/' + id + ' expected only partial pixels to fail at ' + px + ',' + py);
            }
            if (error > maxNativeError) {
              maxNativeError = error;
              worst = {px, py, fraction, expected: [...expected], seen: [...seen]};
            }
          }
        }
        assert(pixels > 0);
        records.push({theme, scale, geometry: profile.name, id, pixels, partial, maxModelError, maxNativeError, failures, worst});
      }
    }
  }
}

const summary = scales.map(scale => {
  const group = records.filter(r => r.scale === scale);
  assert.equal(group.length, 288);
  const sum = key => group.reduce((total, row) => total + row[key], 0);
  const peak = key => Math.max(...group.map(r => r[key]));
  return {scale, pixels: sum('pixels'), partial: sum('partial'), maxModelError: peak('maxModelError'),
    maxNativeError: peak('maxNativeError'), failures: sum('failures')};
});
console.table(summary);
writeFileSync(output, JSON.stringify({manifest, mode: mode ?? 'verify', summary, records}, null, 2) + '\n');
for (const row of summary) {
  assert(row.maxModelError <= 2, 'Coverage model differs from Chromium at ' + row.scale);
  if (!Number.isInteger(row.scale)) assert(row.partial > 0, 'Missing partial samples at ' + row.scale);
  if (mode === '--baseline') {
    assert.equal(row.failures, row.partial, 'Unexpected baseline at ' + row.scale);
  } else {
    assert.equal(row.failures, 0, 'Divider pixels outside the Chromium tolerance at ' + row.scale);
  }
}
