import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {capSamples, geometries, scales, view} from '../reference/divider-caps.mjs';
import {themes} from '../reference/profiles.mjs';

const [browserDirectory, nativeDirectory, output] = process.argv.slice(2);
assert(browserDirectory && nativeDirectory && output,
  'Usage: node tools/compare-divider-caps.mjs BROWSER_DIRECTORY NATIVE_DIRECTORY REPORT_JSON');
const {PNG} = createRequire(new URL('../reference/package.json', import.meta.url))('pngjs');
const read = (directory, file) => readFileSync(join(directory, file));
const source = JSON.parse(read(browserDirectory, 'manifest.json'));
const lock = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url)));
assert.deepEqual(source.upstream, lock.s2);
assert.deepEqual([source.scales, source.view, source.geometries], [scales, view, geometries]);

const modes = ['stock', 'filled-path', 'round-stroke'];
const newMetrics = () => ({pixels: 0, total: 0, max: 0, exact: 0, missed: 0, spill: 0});
const padding = 2;
const results = {};
const crossSections = {};

function addMetrics(key, mode, region, differences, missed, spill) {
  const metrics = (((results[key] ??= {})[mode] ??= {})[region] ??= newMetrics());
  metrics.pixels++;
  metrics.total += differences[0] + differences[1] + differences[2];
  metrics.max = Math.max(metrics.max, ...differences);
  metrics.exact += differences.every(value => value === 0) ? 1 : 0;
  metrics.missed += missed ? 1 : 0;
  metrics.spill += spill ? 1 : 0;
}

for (const scale of scales) {
  const width = view.width * scale;
  const height = view.height * scale;
  for (const theme of themes) {
    for (const geometry of geometries) {
      const stem = [scale, theme, geometry.name].join('-');
      const expected = PNG.sync.read(read(browserDirectory, stem + '.png'));
      assert.deepEqual([expected.width, expected.height], [width, height], stem);
      const candidates = modes.map(mode => {
        const pixels = read(nativeDirectory, stem + '-' + mode + '.rgba');
        assert.equal(pixels.length, expected.data.length, stem + '/' + mode);
        return [mode, pixels];
      });
      for (const sample of capSamples(theme, geometry)) {
        const [left, top, right, bottom] =
          [sample.x, sample.y, sample.x + sample.width, sample.y + sample.height].map(value => value * scale);
        const majorHorizontal = sample.width >= sample.height;
        const [start, end] = majorHorizontal ? [left, right] : [top, bottom];
        const radius = Math.min(right - left, bottom - top) / 2;
        const backdrop = Buffer.from(sample.backdrop.slice(1), 'hex');
        const group = [
          'all', 'scale:' + scale, 'geometry:' + geometry.name, 'theme:' + theme,
          'size:' + sample.size, 'orientation:' + sample.orientation, 'fill:' + sample.fill,
          [scale, geometry.name, theme].join('/'),
          [scale, geometry.name, sample.size, sample.orientation, sample.fill].join('/')
        ];
        let browserDrawn = false;
        const nativeDrawn = new Set();
        for (let y = Math.floor(top) - padding; y < Math.ceil(bottom) + padding; y++) {
          for (let x = Math.floor(left) - padding; x < Math.ceil(right) + padding; x++) {
            const i = (y * width + x) * 4;
            assert.equal(expected.data[i + 3], 255, 'browser fixture backdrop');
            const reference = expected.data.subarray(i, i + 3);
            const visibleInBrowser = !reference.equals(backdrop);
            browserDrawn ||= visibleInBrowser;
            const observed = candidates.map(([mode, pixels]) => {
              assert.equal(pixels[i + 3], 255, 'native fixture backdrop');
              const rgb = pixels.subarray(i, i + 3);
              const visible = !rgb.equals(backdrop);
              if (visible) nativeDrawn.add(mode);
              return {mode, rgb, visible};
            });
            if (!visibleInBrowser && !observed.some(pixel => pixel.visible)) continue;
            const major = majorHorizontal ? x : y;
            const outside = x + 1 <= left || x >= right || y + 1 <= top || y >= bottom;
            const region = outside ? 'outside'
              : major < start + radius || major + 1 > end - radius ? 'cap' : 'straight';
            for (const {mode, rgb, visible} of observed) {
              const errors = [0, 1, 2].map(channel => Math.abs(rgb[channel] - reference[channel]));
              for (const key of group) {
                addMetrics(key, mode, region, errors,
                  visibleInBrowser && !visible, outside && visible && !visibleInBrowser);
              }
            }
          }
        }
        assert(browserDrawn, 'empty browser swatch: ' + stem + '/' + sample.id);
        assert.equal(nativeDrawn.size, modes.length, 'empty native swatch: ' + stem + '/' + sample.id);

        if (theme === 'light' && geometry.name === 'shifted' && sample.id === 'divider-normal-horizontal-L') {
          const x = Math.floor((left + right) / 2);
          const topRow = Math.floor(top) - padding;
          const rows = Math.ceil(bottom) + padding - topRow;
          crossSections[scale] = {x, topRow, red: Object.fromEntries(
            [['chromium', expected.data], ...candidates].map(([mode, pixels]) => [mode,
              Array.from({length: rows}, (_, row) => pixels[((topRow + row) * width + x) * 4])
            ]))};
        }
      }
    }
  }
}

for (const theme of themes) {
  for (const mode of modes) {
    assert(results['2/aligned/' + theme][mode].straight.max <= 1, theme + '/' + mode + ' solid color');
  }
}
for (const variants of Object.values(results)) {
  for (const regions of Object.values(variants)) {
    for (const metrics of Object.values(regions)) {
      metrics.mean = Number((metrics.total / (3 * metrics.pixels)).toFixed(4));
      delete metrics.total;
    }
  }
}
writeFileSync(output, JSON.stringify({source, crossSections, results}, null, 2) + '\n');
console.table(Object.fromEntries(modes.map(mode => [mode, {
  capMax: results.all[mode].cap.max,
  capMean: results.all[mode].cap.mean,
  straightMax: results.all[mode].straight.max,
  straightMean: results.all[mode].straight.mean,
  outsideSpill: results.all[mode].outside?.spill ?? 0
}])));
