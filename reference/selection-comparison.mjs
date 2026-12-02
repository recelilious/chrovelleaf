import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [reference, native, reportFile] = process.argv.slice(2);
assert(reference && native && reportFile, 'Usage: node reference/selection-comparison.mjs <reference-dir> <native-dir> <report.json>');
const data = JSON.parse(await readFile(join(reference, 'reference.json'), 'utf8'));
const width = 48;
const height = 36;
const regionPadding = 4;
const maxEdgeChannelDelta = 12;
const results = [];

for (const [profile, cases] of Object.entries(data.matrix)) {
  for (const {kind, size, state, mark} of cases) {
    const key = [profile, kind, size, state].join('-');
    const upstream = PNG.sync.read(await readFile(join(reference, 'crops', key + '.png')));
    const local = await readFile(join(native, key + '.rgba'));
    assert.equal(upstream.width, width);
    assert.equal(upstream.height, height);
    assert.equal(local.length, width * height * 4);
    const idle = cases.find(row => row.kind === kind && row.size === size && row.state === 'off');
    const halfWidth = Math.ceil(idle.mark.width / 2) + regionPadding;
    const halfHeight = Math.ceil(idle.mark.height / 2) + regionPadding;
    let difference = 0;
    let pixelCount = 0;
    let mismatched = 0;
    let referenceInk = 0;
    let nativeInk = 0;
    const surface = profile.startsWith('dark') ? 17 : 255;
    for (let y = height / 2 - halfHeight; y < height / 2 + halfHeight; y++) {
      for (let x = width / 2 - halfWidth; x < width / 2 + halfWidth; x++) {
        const offset = (y * width + x) * 4;
        const channels = [0, 1, 2].map(channel => Math.abs(upstream.data[offset + channel] - local[offset + channel]));
        difference += channels[0] + channels[1] + channels[2];
        mismatched += Math.max(...channels) > maxEdgeChannelDelta ? 1 : 0;
        referenceInk += Math.abs(upstream.data[offset] - surface) > maxEdgeChannelDelta ? 1 : 0;
        nativeInk += Math.abs(local[offset] - surface) > maxEdgeChannelDelta ? 1 : 0;
        pixelCount++;
      }
    }
    assert(referenceInk > 0 && nativeInk > 0, key + ' is missing visible indicator pixels');
    results.push({key, mark, pixelCount, mismatched, referenceInk, nativeInk,
      meanAbsoluteChannelError: +(difference / (3 * pixelCount)).toFixed(3)});
  }
}
assert.equal(results.length, 412);
const totals = Object.fromEntries(['checkbox', 'switch', 'radio'].map(kind => {
  const family = results.filter(row => row.key.includes('-' + kind + '-'));
  const max = family.reduce((a, b) => a.meanAbsoluteChannelError >= b.meanAbsoluteChannelError ? a : b);
  return [kind, {
    cases: family.length,
    meanAbsoluteChannelError: +(family.reduce((sum, row) => sum + row.meanAbsoluteChannelError, 0) / family.length).toFixed(3),
    highestError: {key: max.key, meanAbsoluteChannelError: max.meanAbsoluteChannelError}
  }];
}));
await writeFile(reportFile, JSON.stringify({width, height, threshold: maxEdgeChannelDelta, totals, results}, null, 2) + '\n');
console.log(JSON.stringify(totals, null, 2));
