// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {capSamples, scales, view} from '../reference/divider-caps.mjs';
import {placementProfiles} from '../reference/divider-placement.mjs';
import {themes} from '../reference/profiles.mjs';

const [baseline, candidate, output, ...extra] = process.argv.slice(2);
assert(baseline && candidate && output && !extra.length,
  'Usage: node tools/compare-divider-coverage-scope.mjs PR_287_NATIVE CANDIDATE_NATIVE REPORT_JSON');

const reports = [];
for (const scale of scales) {
  const width = view.width * scale;
  const height = view.height * scale;
  let touched = 0, preserved = 0;
  for (const theme of themes) {
    for (const profile of placementProfiles) {
      const stem = [scale, theme, profile.name].join('-');
      const allowed = new Uint8Array(width * height);
      if (!profile.short && !Number.isInteger(scale)) {
        for (const {x, y, width: w, height: h, orientation} of capSamples(theme, profile)) {
          const [left, top, right, bottom] = [x, y, x + w, y + h].map(v => Math.round(v) * scale);
          const horizontal = orientation === 'horizontal';
          const [start, end, low, high] = horizontal ? [left, right, top, bottom] : [top, bottom, left, right];
          const radius = (high - low) / 2;
          for (let minor = Math.floor(low); minor < Math.ceil(high); minor++) {
            const coverage = Math.min(high, minor + 1) - Math.max(low, minor);
            if (!(coverage > 0 && coverage < 1)) continue;
            for (let major = Math.ceil(start + radius); major < Math.floor(end - radius); major++) {
              const [px, py] = horizontal ? [major, minor] : [minor, major];
              assert(px >= 0 && px < width && py >= 0 && py < height);
              allowed[py * width + px] = 1;
            }
          }
        }
      }
      for (const variant of ['unsnapped', 'shipped']) {
        const file = stem + '-' + variant + '.rgba';
        const before = readFileSync(join(baseline, file));
        const after = readFileSync(join(candidate, file));
        assert.equal(before.length, allowed.length * 4, file);
        assert.equal(after.length, before.length, file);
        if (before.equals(after)) {
          preserved++;
          continue;
        }
        assert.equal(variant, 'shipped', file + ' must preserve unmarked content');
        for (let i = 0; i < allowed.length; i++) {
          const offset = 4 * i;
          if (before.readUInt32LE(offset) === after.readUInt32LE(offset)) continue;
          assert(allowed[i], file + ' changed outside a straight partial edge at ' + (i % width) + ',' + Math.floor(i / width));
          touched++;
        }
      }
    }
  }
  assert.equal(touched > 0, !Number.isInteger(scale), 'Expected changes only at fractional scales');
  reports.push({scale, changedPixels: touched, identicalFrames: preserved});
}
console.table(reports);
writeFileSync(output, JSON.stringify(reports, null, 2) + '\n');
