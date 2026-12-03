import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const [referenceDir, nativeDir] = process.argv.slice(2);
assert.ok(referenceDir && nativeDir, 'supply the browser and native evidence roots');
const compare = fileURLToPath(new URL('./compare-disclosure-interruption.mjs', import.meta.url));
const path = ['accordion', 'coarse'];
const scratch = await mkdtemp(join(tmpdir(), 'chrovelleaf-interruption-'));
const reference = join(scratch, 'browser', ...path);
const native = join(scratch, 'native', ...path);
const run = (...args) => spawnSync(process.execPath, [compare, ...args], {encoding: 'utf8'});
const rewrite = async (file, transform) => writeFile(file, transform(await readFile(file, 'utf8')));
const json = (file, mutate) => rewrite(file, content => {
  const data = JSON.parse(content);
  mutate(data);
  return JSON.stringify(data);
});
const alterNativeRow = async (file, key, mutate) => rewrite(file, text => text.trimEnd().split(/\r?\n/).flatMap(line => {
  const fields = line.split('\t');
  if (fields[0] !== key) return [line];
  return mutate(fields) ? [fields.join('\t')] : [];
}).join('\n') + '\n');

try {
  const full = run(referenceDir, nativeDir);
  assert.equal(full.status, 0, full.stderr);
  assert.equal(JSON.parse(full.stdout).length, 8);
  await mkdir(reference, {recursive: true});
  await cp(join(referenceDir, ...path), reference, {recursive: true});
  const nativeTrace = join(native, 'trace.tsv');
  const browserTrace = join(reference, 'trace.json');
  const mutations = [
    ['required native checkpoints', () => alterNativeRow(nativeTrace, 'closing-tab', () => false)],
    ['required browser checkpoints', () => json(browserTrace, data => delete data.reversing)],
    ['native panel bounds', () => alterNativeRow(nativeTrace, 'exposed-pointer', row => { row[10] = ''; return true; })],
    ['completed activations', () => alterNativeRow(nativeTrace, 'exposed-pointer', row => { row[5] = '0'; return true; })],
    ['browser focus', () => json(browserTrace, data => { data['closing-focused'].active = 'after'; })],
    ['reference pointer modality', () => json(join(reference, 'profile.json'), data => { data.pointerEvents[0].trusted = false; })],
    ['missing geometry', () => cp(join(native, 'closed.png'), join(native, 'exposed-pointer.png'))],
    ['ENOENT.+reversing[.]png', () => rm(join(native, 'reversing.png'))]
  ];
  for (const [message, mutate] of mutations) {
    await cp(join(nativeDir, ...path), native, {recursive: true});
    await cp(join(referenceDir, ...path), reference, {recursive: true});
    await mutate();
    const result = run(join(scratch, 'browser'), join(scratch, 'native'), ...path);
    assert.equal(result.status, 1, 'expected the comparison to reject ' + message);
    assert.match(result.stderr, new RegExp(message));
  }
  await cp(join(nativeDir, ...path), native, {recursive: true});
  const partial = run(join(scratch, 'browser'), join(scratch, 'native'));
  assert.equal(partial.status, 1, 'partial matrix must be rejected');
  assert.match(partial.stderr, /ENOENT.+dark-rtl/);
  console.log('8 corrupted runs and a missing profile matrix were rejected.');
} finally {
  await rm(scratch, {recursive: true, force: true});
}
