import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [browserDir, nativeDir, platform, output] = process.argv.slice(2);
assert(browserDir && nativeDir && platform && output,
  'Usage: node reference/tables-compare.mjs <browser-dir> <native-dir> <platform> <report.json>');
const readJson = async (dir, file) => JSON.parse(await readFile(join(dir, file)));
const browser = await readJson(browserDir, 'browser.json');
const {s2} = JSON.parse(await readFile(new URL('../research/upstreams.json', import.meta.url)));
assert.deepEqual(browser.upstream, s2);
const native = await readJson(nativeDir, 'native.json');
const regions = {table: [20, 20, 440, 260], tree: [480, 20, 240, 260]};

async function pixelDifference(reference, candidate) {
  const [left, right] = await Promise.all([
    readFile(join(browserDir, reference + '.png')), readFile(join(nativeDir, candidate + '.png')),
  ]).then(files => files.map(file => PNG.sync.read(file)));
  assert.deepEqual([left.width, left.height], [right.width, right.height]);
  return Object.fromEntries(Object.entries(regions).map(([control, [x0, y0, width, height]]) => {
    let equal = 0;
    let distance = 0;
    for (let y = y0; y < y0 + height; y++) {
      for (let x = x0; x < x0 + width; x++) {
        const index = (y * left.width + x) * 4;
        let difference = 0;
        for (let channel = 0; channel < 3; channel++) {
          difference += Math.abs(left.data[index + channel] - right.data[index + channel]);
        }
        distance += difference;
        if (difference === 0) equal++;
      }
    }
    return [control, {exactPercent: +(100 * equal / (width * height)).toFixed(2),
      meanChannelError: +(distance / (3 * width * height)).toFixed(3)}];
  }));
}

async function footerTextPixels(directory, [x, y, width, height]) {
  const [labelled, empty] = await Promise.all(['table-footer-part', 'table-footer-empty'].map(async name =>
    PNG.sync.read(await readFile(join(directory, name + '.png')))));
  for (const image of [labelled, empty]) assert.deepEqual([image.width, image.height], [740, 470]);
  assert(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= labelled.width && y + height <= labelled.height,
    'Footer cell must lie inside the captured viewport');
  let pixels = 0;
  for (let row = Math.ceil(y); row < Math.floor(y + height); row++) {
    for (let column = Math.ceil(x); column < Math.floor(x + width); column++) {
      const offset = (row * labelled.width + column) * 4;
      if ([0, 1, 2].some(channel => Math.abs(labelled.data[offset + channel] - empty.data[offset + channel]) >= 32)) {
        pixels++;
      }
    }
  }
  assert(pixels >= 8, `${directory}: the rendered footer label must alter at least 8 cell pixels`);
  return pixels;
}

const profiles = {};
for (const [profile, reference] of Object.entries(browser.profiles)) {
  profiles[profile] = {};
  for (const state of ['idle', 'hovered', 'pressed', 'selected', 'expanded']) {
    const name = profile + '-' + state;
    const actual = native[profile][state];
    const expected = reference[state];
    assert.deepEqual([actual.geometry.headerHeight, actual.geometry.rowHeight, actual.geometry.treeRowHeight],
      [expected.geometry.header.height, expected.geometry.row.height, expected.geometry.treeRow.height], name);
    const sampled = Object.entries(expected.samples).map(([key, color]) => [key,
      {browser: color, native: actual.samples[key], exact: color === actual.samples[key]}]);
    profiles[profile][state] = {geometry: expected.geometry, samples: Object.fromEntries(sampled),
      pixels: await pixelDifference(name, name)};
  }
}

const browserActions = browser.interaction.events.filter(event => ['sort', 'edit-cancel', 'edit-submit'].includes(event[0]));
const nativeActions = native.interaction.events.filter(event => ['sort', 'edit-cancel', 'edit-submit'].includes(event[0]));
for (const action of browserActions) {
  const normalized = action[0] === 'sort' ? [action[0], action[1], action[2].toLowerCase()] : action;
  assert(nativeActions.some(candidate => JSON.stringify(candidate.map((value, index) =>
    action[0] === 'sort' && index === 2 ? value.toLowerCase() : value)) === JSON.stringify(normalized)),
  'Missing equivalent native action ' + JSON.stringify(action));
}
const browserParts = browser.parts;
const nativeParts = native.interaction.parts;
assert.equal(browserParts.footer.text, 'Summary');
assert.equal(nativeParts.footer.text, browserParts.footer.text);
const footerHeights = [browserParts.footer.bounds[3], nativeParts.footer.bounds[3]];
assert.deepEqual(footerHeights, [40, 40]);
const [browserTextPixels, nativeTextPixels] = await Promise.all([
  footerTextPixels(browserDir, browserParts.footer.bounds), footerTextPixels(nativeDir, nativeParts.footer.bounds),
]);
assert.deepEqual(browserParts.treeLoader, {pendingRequests: 0, requests: 1, loaded: 'Loaded item'});
assert.deepEqual(nativeParts.treeLoader, browserParts.treeLoader);
assert.equal(browserParts.pendingSentinelObserved, true);
const report = {platform, chromium: browser.chromium, profiles,
  parts: {footer: {text: nativeParts.footer.text, heights: footerHeights, browserTextPixels, nativeTextPixels},
    treeLoader: nativeParts.treeLoader,
    browserPendingSentinelObserved: browserParts.pendingSentinelObserved}, interaction: {
  sorted: await pixelDifference('sort-input', 'sorted'), editing: await pixelDifference('editing', 'editing'),
  browserActions, nativeActions,
}, virtualization: {tableReads: native.large.tableReads, treeReads: native.large.treeReads,
  rows: native.large.capture.rowDelegates, columns: native.large.capture.columnDelegates, tree: native.large.capture.treeDelegates}};
await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log('Matched behavioral events and wrote measured table/tree pixel differences for ' + platform);
