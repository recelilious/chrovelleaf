// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

assert.equal(process.argv.length, 5,
  'Usage: node prepare.mjs <Slint crate cache> <chrovelleaf-0.1.0.crate> <new output directory>');
const [cache, chrovelleaf, output] = process.argv.slice(2).map(path => resolve(path));
const slintVersion = '1.19.1';
const slintRevision = '5d235f5fbf237c74d18c1c6af4dd1821fe46acd0';
const locked = {
  core: '8764dedbc051cd5813c320dfe91e0c5be99169f171e1385c6fc183ae7e1b90ba',
  compiler: '1667da24d1930e9f28e41a987e74611c6c923598d7c67a338ed585ad8b43a900'
};

function unpack(archive, name, destination) {
  execFileSync('tar', ['-xf', archive, '-C', output], {stdio: 'inherit'});
  renameSync(join(output, name), join(output, destination));
}

mkdirSync(output);
for (const [crate, checksum] of Object.entries(locked)) {
  const name = `i-slint-${crate}-${slintVersion}`;
  const archive = join(cache, `${name}.crate`);
  assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'), checksum, name);
  unpack(archive, name, crate);
  const vcs = JSON.parse(readFileSync(join(output, crate, '.cargo_vcs_info.json'), 'utf8'));
  assert.equal(vcs.git.sha1, slintRevision, name);
}
unpack(chrovelleaf, 'chrovelleaf-0.1.0', 'chrovelleaf');
const patch = fileURLToPath(new URL('./slint-1.19.1.patch', import.meta.url));
// The output can be nested in an ignored directory of a different repository.
const patchOptions = {cwd: output, stdio: 'inherit', env: {
  ...process.env, GIT_CEILING_DIRECTORIES: dirname(output)
}};
execFileSync('git', ['apply', '--check', patch], patchOptions);
execFileSync('git', ['apply', patch], patchOptions);

const config = join(output, 'popover-pointer-gate.toml');
const path = name => JSON.stringify(join(output, name).replaceAll('\\', '/'));
writeFileSync(config, `[patch.crates-io]
i-slint-core = { path = ${path('core')} }
i-slint-compiler = { path = ${path('compiler')} }
chrovelleaf = { path = ${path('chrovelleaf')} }
`);
console.log(config);
