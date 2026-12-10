// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const [baseline, candidate] = process.argv.slice(2);
assert(baseline && candidate, 'Usage: node tools/compare-link-palette.mjs BASELINE_PROFILE CANDIDATE_PROFILE');
const ordinary = ['ordinary', 'ordinary-hover', 'ordinary-focus'];
const scenes = [...ordinary, 'full', 'full-hover', 'full-focus', 'missing-link', 'missing-highlight',
  'missing-gray', 'no-data', 'restored', 'pressed-no-data', 'pressed-restored'];
const report = {};

async function frame(dir, scene) {
  const raw = await readFile(join(dir, `${scene}.rgba`));
  const header = raw.indexOf(10);
  const [width, height, scale] = raw.toString('ascii', 0, header).split(' ').map(Number);
  const pixels = raw.subarray(header + 1);
  assert.equal(pixels.length, width * height * 4);
  return {width, height, scale, pixels};
}

function linkButton({width, scale, pixels}) {
  const at = n => Math.round(n * scale);
  const left = at(33), right = at(187), top = at(243), bottom = at(306);
  return Buffer.concat(Array.from({length: bottom - top}, (_, index) => {
    const offset = (top + index) * width;
    return pixels.subarray((offset + left) * 4, (offset + right) * 4);
  }));
}

for (const scene of scenes) {
  const [before, after] = await Promise.all([frame(baseline, scene), frame(candidate, scene)]);
  assert.deepEqual([before.width, before.height, before.scale], [after.width, after.height, after.scale], scene);
  assert(linkButton(before).equals(linkButton(after)), `LinkButton changed in ${scene}`);
  if (ordinary.includes(scene)) assert(before.pixels.equals(after.pixels), `Ordinary pixels changed in ${scene}`);
  report[scene] = {ordinaryWholeFrameCompared: ordinary.includes(scene),
    linkButtonSha256: createHash('sha256').update(linkButton(after)).digest('hex')};
}
assert.notEqual(report.full.linkButtonSha256, report.ordinary.linkButtonSha256,
  'LinkButton must show its existing Button palette behavior in the forced scene');
console.log(JSON.stringify(report, null, 2));
