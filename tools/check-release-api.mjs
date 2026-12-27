// SPDX-License-Identifier: Apache-2.0
// Compare the names and simple Slint signatures used by the published reference.
// Source review and a downstream build still cover defaults and complex bindings.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {declarations, revision} from '../website/release.mjs';
import {readPublicExports} from './delivery-status.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const candidate = process.argv[2] ? resolve(process.argv[2]) : root;
const previous = mkdtempSync(join(tmpdir(), 'chrovelleaf-previous-'));
try {
  const archive = execFileSync('git', ['archive', revision, 'ui', 'research/coverage.json'],
    {cwd: root, maxBuffer: 32 * 1024 * 1024});
  execFileSync('tar', ['-xf', '-', '-C', previous], {input: archive});
  const names = JSON.parse(readFileSync(join(previous, 'research/coverage.json'))).records.map(row => row.name);
  assert(names.length > 0, 'Empty release scope');
  const before = readPublicExports(previous);
  const after = readPublicExports(candidate);
  for (const name of before.keys()) assert(after.has(name), 'Removed Slint export: ' + name);
  const original = declarations(previous);
  const current = declarations(candidate);
  let count = 0;
  for (const name of names) {
    const oldEntry = before.get(name);
    assert(oldEntry, 'Missing reference entry for ' + name);
    const newEntry = after.get(name);
    const oldType = original(oldEntry.file, oldEntry.sourceName);
    const newType = current(newEntry.file, newEntry.sourceName);
    assert(oldType && newType, 'Unresolved declaration for ' + name);
    assert.equal(newType.kind, oldType.kind, name);
    const members = new Map(newType.members.map(([key, ...signature]) => [key, signature]));
    for (const [key, ...signature] of oldType.members) {
      assert.deepEqual(members.get(key), signature, 'Changed or removed ' + name + '.' + key);
      count++;
    }
  }
  console.log(`Retained ${before.size} Slint exports and ${count} indexed signatures across ${names.length} controls and parts.`);
} finally {
  rmSync(previous, {recursive: true, force: true});
}
