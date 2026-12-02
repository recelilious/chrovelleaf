import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const {PNG} = createRequire(new URL('../reference/package.json', import.meta.url))('pngjs');
const args = process.argv.slice(2);
const [reference, native, report] = args.filter(arg => arg !== '--check');
assert.ok(reference && native, 'Usage: node tools/compare-popover-arrows.mjs <reference-dir> <native-dir> [report.json] [--check]');
const {cases, viewport} = JSON.parse(await readFile(join(reference, 'browser.json'), 'utf8'));
assert.equal(Object.keys(cases).length, 24, 'Expected the two-theme, two-scale --arrows-only matrix');

const panelBounds = new Map();
for (const scale of [1, 2]) {
  const csv = await readFile(join(native, 'geometry-' + scale + '.csv'), 'utf8');
  for (const row of csv.trim().split(/\r?\n/).slice(1)) {
    const [theme, dpr, name, ...values] = row.split(',');
    const id = [theme, dpr, name].join('-');
    assert.ok(!panelBounds.has(id), 'Duplicate native case ' + id);
    panelBounds.set(id, values.map(Number));
  }
}
assert.equal(panelBounds.size, Object.keys(cases).length, 'Expected the same cases in both capture directories');

function sampler(data, width, dpr, [x, y, w, h], side, center) {
  const vertical = side === 'top' || side === 'bottom';
  const reversed = side === 'bottom' || side === 'right';
  const edge = vertical ? y + (reversed ? 0 : h) : x + (reversed ? 0 : w);
  return (u, v) => {
    const depth = edge + (reversed ? -v : v);
    const px = Math.floor((vertical ? center + u : depth) * dpr);
    const py = Math.floor((vertical ? depth : center + u) * dpr);
    assert.ok(px >= 0 && px < width && py >= 0 && py < data.length / (width * 4), 'Sample outside a framebuffer');
    const index = 4 * (width * py + px);
    assert.ok(data[index] === data[index + 1] && data[index] === data[index + 2], 'Expected a neutral sample');
    return data[index];
  };
}

function compareRegion(pinned, actual, dpr, halfWidth, start, stop, paint) {
  let samples = 0;
  let error = 0;
  let different = 0;
  let pinnedTip = 0;
  let actualTip = 0;
  for (let row = start * dpr; row < stop * dpr; row++) {
    const depth = (row + 0.5) / dpr;
    for (let column = -halfWidth * dpr; column < halfWidth * dpr; column++) {
      const cross = (column + 0.5) / dpr;
      const expected = pinned(cross, depth);
      const observed = actual(cross, depth);
      samples++;
      error += Math.abs(expected - observed);
      if (paint) {
        different += Number(paint(expected) !== paint(observed));
        if (paint(expected)) pinnedTip = depth + 0.5 / dpr;
        if (paint(observed)) actualTip = depth + 0.5 / dpr;
      }
    }
  }
  return {
    meanAbsoluteRgb: Number((error / samples).toFixed(2)),
    ...(paint && {silhouetteDifference: different / (dpr * dpr), pinnedTip, actualTip})
  };
}

function tipShadow(sample, dpr) {
  let total = 0;
  for (let row = 9 * dpr; row < 12 * dpr; row++) {
    const depth = (row + 0.5) / dpr;
    const flank = (sample(-13.5, depth) + sample(13.5, depth)) / 2;
    for (let column = -4 * dpr; column < 4 * dpr; column++) {
      total += flank - sample((column + 0.5) / dpr, depth);
    }
  }
  return Number((total / (24 * dpr * dpr)).toFixed(2));
}

const results = {};
for (const [id, state] of Object.entries(cases)) {
  const [theme, scale] = id.split('-');
  const dpr = Number(scale);
  const nativePanel = panelBounds.get(id);
  assert.ok(nativePanel?.length === 4 && nativePanel.every(Number.isFinite), 'Missing panel bounds for ' + id);
  assert.ok(nativePanel.every((value, i) => Math.abs(value - state.surface[i]) < 0.1), 'Geometry drift for ' + id);
  const png = PNG.sync.read(await readFile(join(reference, id + '.png')));
  const rgba = await readFile(join(native, id + '.rgba'));
  assert.deepEqual([png.width, png.height], [viewport.width * dpr, viewport.height * dpr], id);
  assert.equal(rgba.length, png.data.length, id);
  const background = 4 * (png.width * 20 * dpr + 620 * dpr);
  assert.equal(png.data[background], 128, 'Expected the neutral browser fixture background');
  assert.equal(rgba[background], 128, 'Expected the neutral --capture-arrows background');

  const {placement: side, arrow, anchor, surface} = state;
  const vertical = side === 'top' || side === 'bottom';
  const center = arrow
    ? arrow.viewport[vertical ? 0 : 1] + arrow.viewport[vertical ? 2 : 3] / 2
    : Math.round(anchor[0] + anchor[2] / 2);
  assert.equal(Boolean(arrow), state.style.filter !== 'none', id);
  assert.equal(Boolean(arrow), state.style.boxShadow === 'none', id);
  const pinned = sampler(png.data, png.width, dpr, surface, side, center);
  const actual = sampler(rgba, png.width, dpr, nativePanel, side, center);
  const paint = theme === 'light' ? v => v > 192 : v => v < 80;
  results[id] = {
    side,
    visible: Boolean(arrow),
    silhouette: compareRegion(pinned, actual, dpr, 10, 1, arrow ? 9 : 7, arrow && paint),
    junction: compareRegion(pinned, actual, dpr, 8, -1, 1),
    distalShadow: arrow ? compareRegion(pinned, actual, dpr, 12, 9, 15)
      : compareRegion(pinned, actual, dpr, 12, 2, 7),
    ...(arrow && {tipShadow: {pinnedDarkening: tipShadow(pinned, dpr), actualDarkening: tipShadow(actual, dpr)}})
  };
  if (arrow && args.includes('--check')) {
    const {silhouette, junction, distalShadow} = results[id];
    assert.ok(silhouette.silhouetteDifference <= 2.5, 'Arrow silhouette drift for ' + id);
    assert.ok(Math.abs(silhouette.actualTip - silhouette.pinnedTip) <= 0.5, 'Arrow reach drift for ' + id);
    assert.ok(junction.meanAbsoluteRgb <= 1, 'Arrow junction drift for ' + id);
    assert.ok(distalShadow.meanAbsoluteRgb <= 4.5, 'Arrow shadow drift for ' + id);
  }
}

const averages = {};
for (const visible of [true, false]) {
  const entries = Object.values(results).filter(item => item.visible === visible);
  const mean = values => Number((values.reduce((total, value) => total + value) / values.length).toFixed(2));
  averages[visible ? 'withArrow' : 'withoutArrow'] = Object.fromEntries(
    (visible ? ['silhouette', 'junction', 'distalShadow', 'tipShadow'] : ['silhouette', 'junction', 'distalShadow']).map(region => [
      region, Object.fromEntries(Object.keys(entries[0][region]).map(metric => [
        metric, mean(entries.map(item => item[region][metric]))
      ]))
    ])
  );
}
if (report) await writeFile(report, JSON.stringify({averages, results}, null, 2) + '\n');
console.log(JSON.stringify(averages, null, 2));
