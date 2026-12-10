// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [stock, prepared, mode, ...extra] = process.argv.slice(2);
assert(stock && prepared && (!mode || mode === '--same') && !extra.length,
  'Usage: node tools/compare-divider-placement-motion.mjs STOCK_DIRECTORY PREPARED_DIRECTORY [--same]');
const width = 2000;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const row = (bytes, y, left, right) => bytes.subarray((y * width + left) * 4, (y * width + right) * 4);
const region = (bytes, low, high) => Buffer.concat(Array.from({length: high - low},
  (_, index) => row(bytes, low + index, 1970, 2000)));
const phases = [false, true].map(phase => {
  const buffers = [stock, prepared].map(directory => readFileSync(join(directory, `phase-${phase}.rgba`)));
  for (const bytes of buffers) assert.equal(bytes.length, width * 1280 * 4);
  assert.equal(buffers[0].equals(buffers[1]), !phase || mode === '--same', `phase ${phase} full frame`);
  const sentinels = [[50, 72], [80, 111]].map(([low, high]) => {
    const ordinary = region(buffers[0], low, high);
    assert(ordinary.equals(region(buffers[1], low, high)), `phase ${phase} unmarked pixels around row ${low}`);
    return digest(ordinary);
  });
  let leadingRows;
  if (mode !== '--same') {
    leadingRows = phase ? [49, 50] : [48, 48];
    const channel = phase ? 50 : 225;
    for (const [index, leading] of leadingRows.entries()) {
      const pixel = y => [...row(buffers[index], y, 52, 53)];
      assert.deepEqual(pixel(leading - 1), [229, 229, 229, 255]);
      assert.deepEqual(pixel(leading), [channel, channel, channel, 255]);
      assert.deepEqual(pixel(leading + 3), [channel, channel, channel, 255]);
      assert.deepEqual(pixel(leading + 4), [229, 229, 229, 255]);
    }
  }
  return {phase, hashes: buffers.map(digest), sentinels, leadingRows};
});
for (const [i, digest] of phases[0].sentinels.entries()) assert.notEqual(digest, phases[1].sentinels[i]);
console.log(JSON.stringify(phases, null, 2));
