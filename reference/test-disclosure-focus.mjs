import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cp, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const [browser, off, on] = process.argv.slice(2);
assert.ok(browser && off && on,
  'usage: node reference/test-disclosure-focus.mjs <browser> <policy-off> <policy-on>');
const compare = fileURLToPath(new URL('./compare-disclosure-focus.mjs', import.meta.url));
const run = (root, mode) => spawnSync(process.execPath, [compare, browser, root, mode], {encoding: 'utf8'});

for (const [root, mode] of [[off, 'stock'], [on, 'policy']]) {
  const result = run(root, mode);
  assert.equal(result.status, 0, result.stderr);
}
const temp = await mkdtemp(join(tmpdir(), 'chrovelleaf-disclosure-focus-'));
try {
  for (const [source, mutate, failure] of [
    [off, input => input.replace('accordion\tstock', 'accordion\tpolicy'), /accordion\/padding\/down native focus/],
    [on, input => input.replace(/^neighbor\tafterKey[^\n]*\n/m, ''), /every native sample is required/],
    [on, input => input.replace(/^(outside\tdown\tnone\t)rejected/m, '$1accepted'), /outside\/down native pointer routing/],
  ]) {
    const changed = await mkdtemp(join(temp, 'native-'));
    await cp(source, changed, {recursive: true});
    const trace = join(changed, 'accordion', 'focus.tsv');
    const original = await readFile(trace, 'utf8');
    const update = mutate(original);
    assert.notEqual(update, original, 'negative case must change the captured data');
    await writeFile(trace, update);
    const result = run(changed, 'policy');
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, failure);
  }
  console.log('Rejected disabled policy, missing neighbor evidence, and altered pointer routing.');
} finally {
  await rm(temp, {recursive: true, force: true});
}
