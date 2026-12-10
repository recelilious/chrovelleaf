// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const [baseline, candidate, comparison, ...extra] = process.argv.slice(2);
assert(baseline && candidate && (!comparison || comparison === '--presentation-change') && !extra.length,
  'Usage: node tools/compare-link-palette.mjs BASELINE_PROFILE CANDIDATE_PROFILE [--presentation-change]');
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

function compareDecoration(before, after, scene) {
  const at = n => Math.round(n * before.scale);
  const rows = new Set();
  let changed = 0;
  for (let p = 0; p < before.width * before.height; p++) {
    const offset = p * 4;
    if (before.pixels.readUInt32LE(offset) === after.pixels.readUInt32LE(offset)) continue;
    const x = p % before.width;
    const y = Math.floor(p / before.width);
    assert(x >= at(232) && x < at(376) && y >= at(86) && y < at(124),
      `${scene}: changed pixel outside the standalone action-only sample at ${x},${y}`);
    const word = before.pixels.subarray(offset, offset + 4);
    const white = word[0] === 255 && word[1] === 255 && word[2] === 255;
    const linkText = word[0] === 24 && word[1] === 175 && word[2] === 220;
    assert(white || linkText, `${scene}: removed pixel was neither ordinary static ink nor LinkText`);
    rows.add(y);
    changed++;
  }
  assert(changed > at(24) && rows.size === at(1), `${scene}: expected one removed logical-pixel underline`);
  return {removedUnderlinePixels: changed, affectedPixelRows: [...rows]};
}

for (const scene of scenes) {
  const [before, after] = await Promise.all([frame(baseline, scene), frame(candidate, scene)]);
  assert.deepEqual([before.width, before.height, before.scale], [after.width, after.height, after.scale], scene);
  assert(linkButton(before).equals(linkButton(after)), `LinkButton changed in ${scene}`);
  if (!comparison && ordinary.includes(scene)) {
    assert(before.pixels.equals(after.pixels), `Ordinary pixels changed in ${scene}`);
  }
  report[scene] = {...(comparison ? compareDecoration(before, after, scene)
    : {ordinaryWholeFrameCompared: ordinary.includes(scene)}),
    linkButtonSha256: createHash('sha256').update(linkButton(after)).digest('hex')};
}
assert.notEqual(report.full.linkButtonSha256, report.ordinary.linkButtonSha256,
  'LinkButton must show its existing Button palette behavior in the forced scene');
console.log(JSON.stringify(report, null, 2));
