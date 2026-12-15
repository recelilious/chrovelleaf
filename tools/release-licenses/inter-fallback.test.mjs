// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {extractPinnedGzip, fontProbes, scanPayload} from './inter-fallback.mjs';

test('extracts a gzip archive from regular-file stdin and verifies its digest', t => {
  const scratch = mkdtempSync(join(tmpdir(), 'inter-fallback-test-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const archive = join(scratch, 'example.crate');
  const output = join(scratch, 'output');
  writeFileSync(join(scratch, 'asset.txt'), 'known gzip input\n');
  execFileSync('tar', ['-czf', 'example.crate', 'asset.txt'], {cwd: scratch});
  const digest = createHash('sha256').update(readFileSync(archive)).digest('hex');
  extractPinnedGzip(archive, digest, output);
  assert.equal(readFileSync(join(output, 'asset.txt'), 'utf8'), 'known gzip input\n');
  assert.throws(() => extractPinnedGzip(archive, '0'.repeat(64), output), /SHA-256 mismatch/);
});

function exampleFont() {
  const tables = {glyf: 'glyph-data', gvar: 'variation-data', name: 'font-name'};
  const header = Buffer.alloc(12 + 16 * Object.keys(tables).length);
  header.writeUInt32BE(0x00010000);
  header.writeUInt16BE(Object.keys(tables).length, 4);
  let offset = header.length;
  let index = 0;
  for (const [tag, value] of Object.entries(tables)) {
    const entry = 12 + 16 * index++;
    header.write(tag, entry, 4, 'ascii');
    header.writeUInt32BE(offset, entry + 8);
    header.writeUInt32BE(value.length, entry + 12);
    offset += value.length;
  }
  return Buffer.concat([header, ...Object.values(tables).map(value => Buffer.from(value))]);
}

test('matches an entire font and finds its unchanged tables wherever they occur', () => {
  const font = exampleFont();
  const probes = fontProbes(font);
  assert.deepEqual(scanPayload(Buffer.concat([Buffer.from('hdr'), font]), probes),
    {font: 3, glyf: 63, gvar: 73, name: 87});
  assert.deepEqual(scanPayload(Buffer.from('font-name/glyph-data/variation-data'), probes),
    {font: -1, glyf: 10, gvar: 21, name: 0});
  assert.deepEqual(scanPayload(Buffer.from('glyph-dat/variation-dat/font-nam'), probes),
    {font: -1, glyf: -1, gvar: -1, name: -1});
});

test('rejects truncated, duplicate, missing and empty sfnt table entries', () => {
  const font = exampleFont();
  assert.throws(() => fontProbes(font.subarray(0, 58)), /Truncated sfnt directory/);
  assert.throws(() => fontProbes(font.subarray(0, -1)), /Invalid sfnt table range: name/);
  const duplicate = Buffer.from(font);
  duplicate.write('glyf', 28, 4, 'ascii');
  assert.throws(() => fontProbes(duplicate), /Duplicate sfnt table: glyf/);
  const missing = Buffer.from(font);
  missing.write('loca', 28, 4, 'ascii');
  assert.throws(() => fontProbes(missing), /Missing or empty sfnt table: gvar/);
  const empty = Buffer.from(font);
  empty.writeUInt32BE(0, 56);
  assert.throws(() => fontProbes(empty), /Missing or empty sfnt table: name/);
});
