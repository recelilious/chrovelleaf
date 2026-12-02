import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [browserDir, nativeDir, platform, output] = process.argv.slice(2);
assert(browserDir && nativeDir && platform && output,
  'Usage: node reference/tables-compare.mjs <browser-dir> <native-dir> <platform> <report.json>');
const readJson = async (dir, file) => JSON.parse(await readFile(join(dir, file)));
const browser = await readJson(browserDir, 'browser.json');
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
const report = {platform, chromium: browser.chromium, profiles, interaction: {
  sorted: await pixelDifference('sort-input', 'sorted'), editing: await pixelDifference('editing', 'editing'),
  browserActions, nativeActions,
}, virtualization: {tableReads: native.large.tableReads, treeReads: native.large.treeReads,
  rows: native.large.capture.rowDelegates, columns: native.large.capture.columnDelegates, tree: native.large.capture.treeDelegates}};
await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log('Matched behavioral events and wrote measured table/tree pixel differences for ' + platform);
