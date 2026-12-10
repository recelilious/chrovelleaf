import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {capSamples, scales, view} from '../reference/divider-caps.mjs';
import {placementProfiles} from '../reference/divider-placement.mjs';
import {themes} from '../reference/profiles.mjs';

const [browserDirectory, nativeDirectory, output, mode, ...extra] = process.argv.slice(2);
assert(browserDirectory && nativeDirectory && output && (!mode || mode === '--stock') && !extra.length,
  'Usage: node tools/compare-divider-placement.mjs BROWSER_DIRECTORY NATIVE_DIRECTORY REPORT_JSON [--stock]');
const stock = mode === '--stock';
const {PNG} = createRequire(new URL('../reference/package.json', import.meta.url))('pngjs');
const read = (directory, stem) => readFileSync(join(directory, stem));
const manifest = JSON.parse(read(browserDirectory, 'manifest.json'));
const {s2} = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url)));
assert.deepEqual(manifest.upstream, s2);
assert.deepEqual(manifest.geometries, placementProfiles);
assert.deepEqual(manifest.scales, scales);
assert.deepEqual(manifest.view, view);

const delta = (a, b) => Math.max(...a.map((edge, index) => Math.abs(edge - b[index])));
const round = value => Math.floor(value + 0.5);
const rgb = (data, stride, x, y) => [...data.subarray((y * stride + x) * 4, (y * stride + x) * 4 + 3)];
const rgbDelta = (a, b) => delta(a, b);
const stable = value => Number(value.toFixed(4));
const records = [];
const examples = {};
let preservedFrames = 0;
let translationNegatives = 0;

function traceBody(data, stride, horizontal, major, minorStart, minorEnd, background, fullInk, translate = 0) {
  const contrast = fullInk.map((value, channel) => value - background[channel]);
  const square = contrast.reduce((sum, value) => sum + value * value, 0);
  assert(square > 0, 'a straight band needs a solid body reference');
  const coverage = [];
  const colors = [];
  for (let cell = minorStart; cell < minorEnd; cell++) {
    const minor = cell - translate;
    const color = horizontal ? rgb(data, stride, major, minor) : rgb(data, stride, minor, major);
    const projected = color.reduce((sum, value, channel) =>
      sum + (value - background[channel]) * contrast[channel], 0) / square;
    coverage.push(Math.max(0, Math.min(1, projected)));
    colors.push(color);
  }
  const first = coverage.findIndex(value => value > 0.05);
  const last = coverage.findLastIndex(value => value > 0.05);
  assert(first >= 0, 'empty straight body');
  return {edges: [minorStart + first + 1 - coverage[first], minorStart + last + coverage[last]], colors};
}

function majorSupport(data, stride, horizontal, majorEdges, minorEdges, background, foreground) {
  const [start, end] = majorEdges;
  const [low, high] = minorEdges;
  // Exclude the faint antialiasing fringe outside the box.
  const halfInk = rgbDelta(foreground, background) / 2;
  const painted = [];
  for (let major = start - 3; major < end + 3; major++) {
    for (let minor = low; minor < high; minor++) {
      const pixel = horizontal ? rgb(data, stride, major, minor) : rgb(data, stride, minor, major);
      if (rgbDelta(pixel, background) >= halfInk) {
        painted.push(major);
        break;
      }
    }
  }
  assert(painted.length, "no cap footprint found");
  return [painted[0], painted.at(-1) + 1];
}

function assertPlacement(trace, expected, label) {
  assert(delta(trace.edges, expected) < 0.06,
    label + ' straight-body edge placement: ' + trace.edges.map(stable).join('..') + ' vs ' + expected.join('..'));
}

for (const theme of themes) {
  const solidStem = '2-' + theme + '-aligned';
  const solidBrowser = PNG.sync.read(read(browserDirectory, solidStem + '.png')).data;
  const solidNative = read(nativeDirectory, solidStem + '-shipped.rgba');
  const inkSamples = new Map(capSamples(theme, placementProfiles[0]).map(sample => {
    const x = Math.floor(2 * sample.x + sample.width);
    const y = Math.floor(2 * sample.y + sample.height);
    return [sample.id, {
      browser: rgb(solidBrowser, 2 * view.width, x, y),
      native: rgb(solidNative, 2 * view.width, x, y)
    }];
  }));
  for (const scale of scales) {
    const stride = view.width * scale;
    for (const profile of placementProfiles) {
      const stem = [scale, theme, profile.name].join('-');
      const browser = PNG.sync.read(read(browserDirectory, stem + '.png'));
      const cssBounds = JSON.parse(read(browserDirectory, stem + '.json'));
      const old = read(nativeDirectory, stem + '-unsnapped.rgba');
      const shipped = read(nativeDirectory, stem + '-shipped.rgba');
      assert.deepEqual([browser.width, browser.height], [stride, view.height * scale], stem);
      assert.equal(old.length, browser.data.length, stem);
      assert.equal(shipped.length, old.length, stem);
      const preserved = profile.short || (profile.name === 'aligned' && (stock || Number.isInteger(scale)));
      if (stock || preserved) {
        assert(shipped.equals(old), stem + ' preserves the native raster');
      }
      if (preserved) {
        preservedFrames++;
      }
      if (profile.short) continue;
      for (const sample of capSamples(theme, profile)) {
        const label = stem + '/' + sample.id;
        const [x, y, width, height] = cssBounds[sample.id];
        assert.deepEqual([x, y, width, height], [sample.x, sample.y, sample.width, sample.height], label);
        const horizontal = sample.orientation === 'horizontal';
        const layoutMinor = horizontal ? y : x;
        const thickness = horizontal ? height : width;
        const browserEdges = [layoutMinor, layoutMinor + thickness].map(value => round(value) * scale);
        const softwareEdges = browserEdges.map(round);
        const majorOrigin = horizontal ? x : y;
        const length = horizontal ? width : height;
        const major = Math.floor((majorOrigin + length / 2) * scale);
        const start = Math.floor(layoutMinor * scale) - 4;
        const end = Math.ceil((layoutMinor + thickness) * scale) + 4;
        const backdrop = [...Buffer.from(sample.backdrop.slice(1), 'hex')];
        const ink = inkSamples.get(sample.id);
        const trace = (data, foreground, shift = 0) =>
          traceBody(data, stride, horizontal, major, start, end, backdrop, foreground, shift);
        const reference = trace(browser.data, ink.browser);
        const before = trace(old, ink.native);
        const after = trace(shipped, ink.native);
        assertPlacement(reference, browserEdges, label + '/Chromium');
        assertPlacement(before,
          [layoutMinor, layoutMinor + thickness].map(value => round(value * scale)), label + '/unsnapped');
        if (!stock) assertPlacement(after, browserEdges, label + '/Divider');

        // At integer scales both logical cap endpoints land exactly on device edges.
        // The footprint checks their extents independently of coverage inside those caps.
        if (Number.isInteger(scale)) {
          const majorEdges = [majorOrigin, majorOrigin + length].map(value => round(value) * scale);
          assert.deepEqual(majorSupport(browser.data, stride, horizontal, majorEdges, softwareEdges, backdrop, ink.browser),
            majorEdges, label + "/Chromium cap extent");
          if (!stock) {
            assert.deepEqual(majorSupport(shipped, stride, horizontal, majorEdges, softwareEdges, backdrop, ink.native),
              majorEdges, label + "/Divider cap extent");
          }
        }

        const rgbError = actual => Math.max(...actual.colors.map((pixel, i) => rgbDelta(pixel, reference.colors[i])));
        records.push({
          scale, theme, geometry: profile.name, id: sample.id, cssBounds: [x, y, width, height],
          browser: reference.edges.map(stable), before: before.edges.map(stable), after: after.edges.map(stable),
          beforeWrongDeviceEdge: delta(before.edges, softwareEdges) >= 0.06,
          beforeMaxChannelDelta: rgbError(before), afterMaxChannelDelta: rgbError(after)
        });
        if (!stock && theme === 'light' && scale === 2 && sample.size === 'L' && sample.fill === 'regular' &&
            profile.name === (horizontal ? 'shift-y' : 'shift-x')) {
          const translated = trace(shipped, ink.native, 1);
          assert.throws(() => assertPlacement(translated, browserEdges, label),
            /straight-body edge placement/, label + ' must reject an injected one-device-pixel translation');
          translationNegatives++;
          examples[sample.orientation] = {
            physicalLine: major, firstCrossPixel: start,
            browserRed: reference.colors.map(color => color[0]),
            beforeRed: before.colors.map(color => color[0]),
            afterRed: after.colors.map(color => color[0])
          };
        }
      }
    }
  }
}

assert.equal(translationNegatives, stock ? 0 : 2);
const summary = scales.map(scale => {
  const samples = records.filter(record => record.scale === scale);
  return {
    scale, longSamples: samples.length,
    wrongBefore: samples.filter(sample => sample.beforeWrongDeviceEdge).length,
    wrongAfter: stock ? samples.filter(sample => sample.beforeWrongDeviceEdge).length : 0,
    maxBodyChannelBefore: Math.max(...samples.map(sample => sample.beforeMaxChannelDelta)),
    maxBodyChannelAfter: Math.max(...samples.map(sample => sample.afterMaxChannelDelta)),
    maxRemainingEdgeDifference: stable(Math.max(...samples.map(sample => delta(sample.after, sample.browser))))
  };
});
assert(summary.find(row => row.scale === 2).wrongBefore > 0, 'the known scale-2 regression must be measured');
writeFileSync(output, JSON.stringify({manifest, summary, preservedFrames, translationNegatives, examples, records}, null, 2) + '\n');
console.table(summary);
console.log(preservedFrames + ' aligned/short frames preserved and ' + translationNegatives + ' translated negatives rejected');
