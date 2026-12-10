// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [scaleArg, bufferDir, lineDir, ...extra] = process.argv.slice(2);
const scale = Number(scaleArg);
assert([1.25, 1.5].includes(scale) && bufferDir && lineDir && !extra.length,
  'Usage: node tools/compare-divider-coverage-clips.mjs SCALE REUSED_BUFFER SCANLINES');
const width = 1000 * scale;
const height = 640 * scale;
const windowBackground = [229, 229, 229, 255];
const probes = [
  {name: 'rounded clip with opacity', horizontal: true, clipStart: 984, major: 991, minor: 66,
    backdrop: [24, 40, 56], overlay: 255, opacity: 0.75},
  {name: 'rectangular clip', horizontal: false, clipStart: 86, major: 93, minor: 986,
    backdrop: [200, 184, 168], overlay: 0, opacity: 1},
];

const report = [];
for (const phase of [false, true]) {
  const file = `phase-${phase}.rgba`;
  const rgba = readFileSync(join(bufferDir, file));
  assert.equal(rgba.length, width * height * 4);
  assert(rgba.equals(readFileSync(join(lineDir, file))), file + ' scanline and full-buffer frames differ');
  for (const {name, horizontal, clipStart, major, minor, backdrop, overlay, opacity} of probes) {
    const label = name + '/' + phase;
    const pixel = (a, b) => {
      const [x, y] = horizontal ? [a, b] : [b, a];
      return [...rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
    };
    const origin = Math.round(minor + (phase ? 2.5 : 1.5));
    const low = origin * scale;
    const high = (origin + 2) * scale;
    const center = Math.floor(major * scale);
    const inside = Math.ceil(low);
    const full = pixel(center, inside);
    const nominal = backdrop.map(c => c + 0.14 * opacity * (overlay - c));
    assert(full.slice(0, 3).every((channel, i) => Math.abs(channel - nominal[i]) <= 2),
      label + ' must composite the full-coverage static overlay once');
    assert.deepEqual(pixel(Math.floor(clipStart * scale) - 2, inside), windowBackground,
      label + ' must clip the body before its ancestor');
    const edges = [];
    for (let i = Math.floor(low) - 1; i <= Math.ceil(high); i++) {
      const coverage = Math.max(0, Math.min(high, i + 1) - Math.max(low, i));
      const scaled = backdrop.map((c, j) => Math.round(c + coverage * (full[j] - c)));
      const seen = pixel(center, i);
      assert.equal(seen[3], 255);
      assert(seen.slice(0, 3).every((c, j) => Math.abs(c - scaled[j]) <= 2),
        `${label} row ${i} coverage ${coverage}: ${seen} vs ${scaled}`);
      if (coverage > 0 && coverage < 1) edges.push({i, coverage, actual: seen});
    }
    report.push({name, phase, full, edges});
  }
}
assert(report.some(r => r.name === probes[0].name && r.edges.length));
assert(report.some(r => r.name === probes[1].name && r.edges.length));
console.log(JSON.stringify({scale, report}, null, 2));
