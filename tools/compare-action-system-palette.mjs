// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const [baseline, candidate, ...extra] = process.argv.slice(2);
assert(baseline && candidate && !extra.length,
  'Usage: node tools/compare-action-system-palette.mjs BASELINE_PROFILE CANDIDATE_PROFILE');

async function frame(dir, scene) {
  const raw = await readFile(join(dir, `${scene}.rgba`));
  const header = raw.indexOf(10);
  const metrics = raw.toString('ascii', 0, header).split(' ').map(Number);
  const [width, height] = metrics;
  const pixels = raw.subarray(header + 1);
  assert.equal(pixels.length, width * height * 4);
  return {metrics, pixels};
}

function region({metrics: [width, , scale], pixels}, x, y, w, h) {
  const at = n => Math.round(n * scale);
  return Buffer.concat(Array.from({length: at(y + h) - at(y)}, (_, row) => {
    const start = (row + at(y)) * width;
    return pixels.subarray((start + at(x)) * 4, (start + at(x + w)) * 4);
  }));
}

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const report = {};
for (const scene of ['ordinary', 'forced', 'empty', 'restored']) {
  const [before, after] = await Promise.all([frame(baseline, scene), frame(candidate, scene)]);
  assert.deepEqual(before.metrics, after.metrics, scene);
  const links = {};
  for (const [control, y, height] of [['Link', 16, 58], ['LinkButton', 80, 66]]) {
    const bytes = region(after, 545, y, 165, height);
    assert(bytes.equals(region(before, 545, y, 165, height)), `${control} changed in ${scene}`);
    links[control] = hash(bytes);
  }
  if (scene === 'ordinary' || scene === 'empty') {
    assert(before.pixels.equals(after.pixels), `${scene} pixels changed`);
  } else {
    assert(!before.pixels.equals(after.pixels), `${scene} did not paint the action family differently`);
  }
  report[scene] = {metrics: after.metrics, before: hash(before.pixels), after: hash(after.pixels), links};
}
for (const control of Object.keys(report.ordinary.links)) {
  assert.notEqual(report.ordinary.links[control], report.forced.links[control], `${control} did not exercise palette paint`);
}
console.log(JSON.stringify(report, null, 2));
