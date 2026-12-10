// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const {PNG} = createRequire(new URL('../reference/package.json', import.meta.url))('pngjs');
const args = process.argv.slice(2);
const check = args.includes('--check');
const [reference, before, after, output] = args.filter(arg => arg !== '--check');
assert(reference && before && after && output, 'Usage: node tools/compare-popover-shadows.mjs BROWSER BEFORE AFTER REPORT [--check]');
const {cases, viewport} = JSON.parse(readFileSync(join(reference, 'browser.json')));
assert.equal(Object.keys(cases).length, 104);
const csv = (directory, file) => readFileSync(join(directory, file), 'utf8').trim().split(/\r?\n/).slice(1)
  .map(line => line.split(','));
const geometry = directory => new Map([1, 2].flatMap(scale => csv(directory, `shadow-geometry-${scale}.csv`))
  .map(row => [row.slice(0, 5).join('-'), {side: row[5].toLowerCase(), panel: row.slice(6).map(Number)}]));
const originalGeometry = geometry(before);
const currentGeometry = geometry(after);
assert.equal(originalGeometry.size, 104);
assert.deepEqual(currentGeometry, originalGeometry, 'Native geometry changed');

const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const round = value => Number(value.toFixed(4));
const regionMean = (dpr, left, right, top, bottom, fn) => {
  let sum = 0;
  for (let i = left * dpr; i < right * dpr; i++) {
    for (let j = top * dpr; j < bottom * dpr; j++) sum += fn((i + 0.5) / dpr, (j + 0.5) / dpr);
  }
  return sum / ((right - left) * (bottom - top) * dpr ** 2);
};

function raster(data, dpr) {
  const w = viewport.width * dpr;
  const h = viewport.height * dpr;
  assert.equal(data.length, w * h * 4);
  return (x, y) => {
    const px = Math.floor(x * dpr);
    const py = Math.floor(y * dpr);
    assert(px >= 0 && px < w && py >= 0 && py < h, `Out of bounds at (${x}, ${y})`);
    const i = (py * w + px) * 4;
    return (data[i] + data[i + 1] + data[i + 2]) / 3;
  };
}

function anchored(read, [x, y, w, h], side, center) {
  const vertical = side === 'top' || side === 'bottom';
  const reversed = side === 'bottom' || side === 'right';
  const edge = vertical ? y + (reversed ? 0 : h) : x + (reversed ? 0 : w);
  return (u, v) => {
    const depth = edge + (reversed ? -v : v);
    return vertical ? read(center + u, depth) : read(depth, center + u);
  };
}

function describe(browser, native, dpr, bg, paint) {
  const [expected, observed] = [browser, native];
  const compare = (left, right, top, bottom) => round(regionMean(dpr, left, right, top, bottom,
    (x, y) => Math.abs(expected(x, y) - observed(x, y))));
  const result = {
    junctionError: compare(-8, 8, -1, 1),
    distalError: compare(-12, 12, 9, 15),
    adjacentPanelError: compare(16, 23, 2, 15),
    falloff: Object.fromEntries([[9, 12], [12, 15]].map(([start, stop]) => [start + '–' + stop,
      Object.fromEntries([['browser', expected], ['native', observed]].map(([name, pixel]) => {
        const center = regionMean(dpr, -4, 4, start, stop, pixel);
        const left = regionMean(dpr, -14, -13, start, stop, pixel);
        const right = regionMean(dpr, 13, 14, start, stop, pixel);
        const flanks = (left + right) / 2;
        return [name, {center: round(center), left: round(left), right: round(right),
          darkening: round(flanks - center), apparentCenterAlpha: round((bg - center) / bg)}];
      }))]))
  };
  if (paint) {
    result.silhouette = round(regionMean(dpr, -10, 10, 1, 9,
      (x, y) => Number(paint(expected(x, y)) !== paint(observed(x, y)))) * 160);
    result.tip = [expected, observed].map(pixel => {
      let tip = 0;
      regionMean(dpr, -10, 10, 1, 9, (x, y) => {
        if (paint(pixel(x, y))) tip = Math.max(tip, y + 0.5 / dpr);
        return 0;
      });
      return tip;
    });
  }
  return result;
}

const results = {};
let unchangedControls = 0;
for (const [id, state] of Object.entries(cases)) {
  const [theme, scale, backdrop, placement, variant] = id.split('-');
  const dpr = Number(scale);
  const original = readFileSync(join(before, id + '.rgba'));
  const current = readFileSync(join(after, id + '.rgba'));
  if (variant !== 'shown') {
    assert(original.equals(current), `Hidden-arrow or Tooltip control paint changed for ${id}`);
    unchangedControls++;
  }
  if (variant === 'control') continue;
  const {side, panel} = currentGeometry.get(id);
  assert.equal(side, state.placement, id);
  assert(panel.every((value, index) => Math.abs(value - state.surface[index]) < 0.1), `Panel geometry differs for ${id}`);
  const prefix = id.slice(0, id.lastIndexOf('-'));
  const shown = cases[prefix + '-shown'];
  const hidden = cases[prefix + '-hidden'];
  assert.deepEqual(hidden.surface, shown.surface, `Browser pair is unaligned for ${prefix}`);
  assert.deepEqual(currentGeometry.get(prefix + '-hidden'), currentGeometry.get(prefix + '-shown'), `Native pair is unaligned for ${prefix}`);
  assert(shown.arrow && !hidden.arrow);
  const vertical = side === 'top' || side === 'bottom';
  const p = vertical ? 0 : 1;
  const center = shown.arrow.viewport[p] + shown.arrow.viewport[p + 2] / 2;
  const png = PNG.sync.read(readFileSync(join(reference, id + '.png')));
  assert.deepEqual([png.width, png.height], [viewport.width * dpr, viewport.height * dpr]);
  const [web, stock, candidate] = [png.data, original, current].map(data => raster(data, dpr));
  const background = backdrop === 'neutral' ? 128 : theme === 'light' ? 255 : 17;
  for (const pixel of [web, stock, candidate]) assert.equal(pixel(620, 20), background, id);
  const fill = pixel => pixel(panel[0] + panel[2] / 2, panel[1] + panel[3] / 2);
  assert.equal(fill(candidate), fill(stock), `Panel fill changed for ${id}`);
  const paint = backdrop === 'neutral' && variant === 'shown' ? theme === 'light' ? v => v > 192 : v => v < 80 : null;
  const [pinned, previous, next] = [web, stock, candidate].map(pixel => anchored(pixel, panel, side, center));
  const measure = actual => describe(pinned, actual, dpr, background, paint);
  const nearCorner = pixel => regionMean(dpr, 1, 14, 1, 12, (x, y) => Math.abs(web(panel[0] + x, panel[1] + y) - pixel(panel[0] + x, panel[1] + y)));
  results[id] = {side, before: measure(previous), after: measure(next),
    cornerError: {before: round(nearCorner(stock)), after: round(nearCorner(candidate))}};
  if (paint) {
    assert(results[id].after.silhouette <= 2.5, `Arrow silhouette drift for ${id}`);
    assert.equal(results[id].before.tip[1], results[id].after.tip[1], `Arrow reach changed for ${id}`);
    assert(results[id].after.junctionError <= 1, `Arrow junction drift for ${id}`);
  }
}

const summarize = directory => Object.fromEntries([1, 2].map(scale => [scale, Object.fromEntries(['shown', 'hidden'].map(variant => {
  const values = csv(directory, `shadow-cost-${scale}.csv`).filter(row => row[1] === variant)
    .map(row => Number(row[3])).sort((a, b) => a - b);
  assert.equal(values.length, 64);
  return [variant, {n: values.length, p50: values[31], p95: values[Math.ceil(values.length * 0.95) - 1], max: values.at(-1)}];
}))]));
const groups = {};
for (const backdrop of ['neutral', 'application']) {
  for (const theme of ['all', 'light', 'dark']) {
    const rows = Object.entries(results).filter(([id]) => id.includes(`-${backdrop}-`) && id.endsWith('-shown')
      && (theme === 'all' || id.startsWith(theme + '-'))).map(([, row]) => row);
    const column = state => ({
      junctionError: round(mean(rows.map(row => row[state].junctionError))),
      distalError: round(mean(rows.map(row => row[state].distalError))),
      adjacentPanelError: round(mean(rows.map(row => row[state].adjacentPanelError))),
      cornerError: round(mean(rows.map(row => row.cornerError[state]))),
      tipDarkening: Object.fromEntries(['browser', 'native'].map(source => [source,
        round(mean(rows.map(row => row[state].falloff['9–12'][source].darkening)))]))
    });
    groups[`${backdrop}-${theme}`] = {n: rows.length, before: column('before'), after: column('after')};
  }
}
const snapshotMicroseconds = {before: summarize(before), after: summarize(after)};
assert.equal(unchangedControls, 56);
writeFileSync(output, JSON.stringify({unchangedControls, groups, snapshotMicroseconds, results}, null, 2) + '\n');
if (check) {
  const centerError = result => Math.abs(result.tipDarkening.browser - result.tipDarkening.native);
  for (const backdrop of ['neutral', 'application']) {
    const {before, after} = groups[`${backdrop}-all`];
    assert(centerError(after) < 0.5 * centerError(before), `Arrow tip contrast should improve on ${backdrop}`);
    if (backdrop === 'neutral') assert(after.distalError < before.distalError, 'Neutral distal shadow error should improve');
  }
}
console.log(JSON.stringify({unchangedControls, groups, snapshotMicroseconds}, null, 2));
