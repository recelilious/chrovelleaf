// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {archiveIdentity} from './distribution/package-identity.mjs';

const [archive, output, ...extra] = process.argv.slice(2);
assert(archive && output && extra.length === 0,
  'Usage: node tools/stage-indicator-example.mjs CRATE NEW_DIRECTORY');
const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = join(root, 'examples', 'indicators');
const names = execFileSync('tar', ['-tf', resolve(archive)], {encoding: 'utf8'}).trim().split(/\r?\n/);
const {directory: crate} = archiveIdentity(archive);
assert(names.every(name => name.startsWith(`${crate}/`) && !name.split('/').includes('..')));
assert(names.includes(`${crate}/ui/indicators.slint`));
mkdirSync(output);
execFileSync('tar', ['-xf', resolve(archive), '-C', resolve(output)], {stdio: 'inherit'});
const app = join(output, 'consumer');
mkdirSync(app);
for (const member of ['build.rs', 'Cargo.lock', 'src', 'ui']) {
  cpSync(join(fixture, member), join(app, member), {recursive: true});
}
const manifest = readFileSync(join(fixture, 'Cargo.toml'), 'utf8');
const localPath = 'chrovelleaf = { path = "../.." }';
assert(manifest.includes(localPath));
writeFileSync(join(app, 'Cargo.toml'), manifest.replace(localPath, `chrovelleaf = { path = "../${crate}" }`));
console.log(createHash('sha256').update(readFileSync(archive)).digest('hex'), resolve(archive));
