import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { orientations, sizes, swatches, themes } from '../reference/profiles.mjs';

const [reference, native] = process.argv.slice(2);
assert(reference && native, 'Usage: node tools/compare-divider.mjs REFERENCE_ARTIFACTS NATIVE_ARTIFACTS');
const { PNG } = createRequire(new URL('../reference/package.json', import.meta.url))('pngjs');
const { s2 } = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url)));
const { dpr, upstream } = JSON.parse(readFileSync(join(reference, 'manifest.json')));
assert.equal(dpr, 2);
assert.equal(upstream.commit, s2.commit);

const width = 900 * dpr;
const height = 680 * dpr;
const rgba = (data, stride, x, y) => [...data.subarray((y * stride + x) * 4, (y * stride + x) * 4 + 4)];
const delta = (actual, expected) => Math.max(...actual.map((channel, i) => Math.abs(channel - expected[i])));
const position = (row, column) => ({ x: 16 + column * 146, y: 12 + row * 78 });
const hex = color => [...Buffer.from(color, 'hex'), 255];
const over = (backdrop, foreground, alpha) => [
  ...backdrop.slice(0, 3).map(channel => Math.round(channel * (1 - alpha) + foreground * alpha)),
  255,
];

function dividerPixels(data, stride, { x, y, width, height }, orientation) {
  const horizontal = orientation === 'horizontal';
  const length = (horizontal ? width : height) * dpr;
  const thickness = (horizontal ? height : width) * dpr;
  return {
    length,
    thickness,
    pixel: (major, minor) => rgba(data, stride,
      x * dpr + (horizontal ? major : minor), y * dpr + (horizontal ? minor : major)),
  };
}

function verifyShape(shape, backdrop, label) {
  const { length, thickness, pixel } = shape;
  const middle = Math.floor(length / 2);
  const ink = pixel(middle, 0);
  assert.notDeepEqual(ink, backdrop, label);
  for (let major = 0; major < length; major++) {
    assert.deepEqual(pixel(major, -1), backdrop, label);
    assert.deepEqual(pixel(major, thickness), backdrop, label);
  }
  for (let minor = 0; minor < thickness; minor++) {
    assert.deepEqual(pixel(-1, minor), backdrop, label);
    assert.deepEqual(pixel(length, minor), backdrop, label);
    for (let major = thickness / 2; major < length - thickness / 2; major++) {
      assert.deepEqual(pixel(major, minor), ink, label);
    }
  }
  for (const end of [0, length - 1]) {
    for (const side of [0, thickness - 1]) {
      assert.notDeepEqual(pixel(end, side), ink, label + ' rounded corner');
    }
  }
  return ink;
}

function coverage(pixel, ink, background) {
  const contrast = ink.slice(0, 3).map((channel, i) => channel - background[i]);
  return contrast.reduce((sum, channel, i) => sum + (pixel[i] - background[i]) * channel, 0)
    / contrast.reduce((sum, channel) => sum + channel * channel, 0);
}

const report = {};
for (const theme of themes) {
  const browser = PNG.sync.read(readFileSync(join(reference, 'divider-' + theme + '.png')));
  const { samples } = JSON.parse(readFileSync(join(reference, 'divider-' + theme + '.json')));
  const data = readFileSync(join(native, 'divider-' + theme + '.rgba'));
  assert.equal(data.length, width * height * 4);
  const metrics = { samples: 0, corePixels: 0, exactCorePixels: 0, coreMaxChannelDelta: 0,
    capPixels: 0, exactCapPixels: 0, capMaxChannelDelta: 0, capMaxCoverageDelta: 0 };
  const byId = new Map(samples.map(sample => [sample.id, sample]));

  function compare(id, row, column) {
    const sample = byId.get(id);
    assert(sample, 'Missing reference sample ' + id);
    const label = theme + '/' + id;
    const { geometry, orientation, backdropPixelRgba: backdrop, centerPixelRgba: referenceInk,
      size, staticColor } = sample;
    const thickness = { S: 1, M: 2, L: 4 }[size];
    assert.deepEqual([geometry.width, geometry.height],
      orientation === 'horizontal' ? [128, thickness] : [thickness, 64], label);
    const source = dividerPixels(browser.data, browser.width, geometry, orientation);
    const target = dividerPixels(data, width, { ...geometry, ...position(row, column) }, orientation);
    const targetInk = verifyShape(target, backdrop, label);
    const coreDelta = delta(targetInk, referenceInk);
    assert(coreDelta <= (staticColor ? 1 : 0), label + ' center ' + targetInk + ' vs ' + referenceInk);
    metrics.samples++;
    const corePixels = (target.length - target.thickness) * target.thickness;
    metrics.corePixels += corePixels;
    if (coreDelta === 0) metrics.exactCorePixels += corePixels;
    metrics.coreMaxChannelDelta = Math.max(metrics.coreMaxChannelDelta, coreDelta);

    for (let offset = 0; offset < target.thickness / 2; offset++) {
      for (const major of [offset, target.length - 1 - offset]) {
        for (let minor = 0; minor < target.thickness; minor++) {
          const actual = target.pixel(major, minor);
          const expected = source.pixel(major, minor);
          const capDelta = delta(actual, expected);
          const coverageDelta = Math.abs(coverage(actual, targetInk, backdrop)
            - coverage(expected, referenceInk, backdrop));
          metrics.capPixels++;
          if (capDelta === 0) metrics.exactCapPixels++;
          metrics.capMaxChannelDelta = Math.max(metrics.capMaxChannelDelta, capDelta);
          metrics.capMaxCoverageDelta = Math.max(metrics.capMaxCoverageDelta, coverageDelta);
        }
      }
    }
  }

  swatches.forEach(({ name }, row) => {
    orientations.forEach((orientation, orientationIndex) => {
      sizes.forEach((size, sizeIndex) => {
        compare(['divider', name, orientation, size].join('-'), row, orientationIndex * sizes.length + sizeIndex);
      });
    });
  });
  compare('divider-default', 7, 0);
  assert.equal(metrics.samples, byId.size, theme + ' reference coverage');

  function extra(name, row, column, thickness, backdrop, expected, maxDelta = 2) {
    const shape = dividerPixels(data, width, { ...position(row, column), width: 128, height: thickness }, 'horizontal');
    const label = theme + '/' + name;
    const observed = verifyShape(shape, backdrop, label);
    assert(delta(observed, expected) <= maxDelta, label + ' center ' + observed + ' vs ' + expected);
  }

  const autoCases = [
    ['below D50 threshold', '757575', 255],
    ['above D50 threshold', '767676', 0],
    ['saturated red', 'ff0000', 0],
    ['saturated blue', '0000ff', 255],
    ['black surface', '000000', 255],
    ['white surface', 'ffffff', 0],
  ];
  autoCases.forEach(([name, color, foreground], column) => {
    const backdrop = hex(color);
    extra(name, 6, column, 4, backdrop, over(backdrop, foreground, 0.85));
  });

  const page = hex(theme === 'light' ? 'ffffff' : '111111');
  const foreground = theme === 'light' ? 0 : 255;
  const pale = hex('f5dcaa');
  const navy = hex('1e3250');
  extra('default auto backdrop', 7, 1, 2, page, over(page, foreground, 0.14));
  extra('local dark override', 7, 2, 2, page, hex(theme === 'light' ? '323232' : 'e1e1e1'), 0);
  extra('explicit white on pale', 7, 4, 2, pale, over(pale, 255, 0.14));
  extra('explicit black on navy', 7, 5, 2, navy, over(navy, 0, 0.14));

  assert(metrics.capMaxCoverageDelta <= 0.20, theme + ' cap coverage delta ' + metrics.capMaxCoverageDelta);
  report[theme] = { ...metrics, additionalCases: autoCases.length + 4 };
  const png = new PNG({ width, height });
  png.data = data;
  writeFileSync(join(native, 'divider-' + theme + '.png'), PNG.sync.write(png));
}
writeFileSync(join(native, 'comparison.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
