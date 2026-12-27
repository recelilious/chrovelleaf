// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {relocateManifest} from './distribution/manifest.mjs';
import {archiveIdentity} from './distribution/package-identity.mjs';

const [input, output, ...extra] = process.argv.slice(2);
assert(input && output && extra.length === 0, 'Usage: node tools/stage-popover-shadow.mjs AUDITED_CRATE NEW_DIRECTORY');
const archive = resolve(input);
const destination = resolve(output);
const root = fileURLToPath(new URL('../', import.meta.url));
const consumer = join(root, 'examples', 'consumer');
const app = join(destination, 'app');
const {directory: packaged} = archiveIdentity(archive);
mkdirSync(destination);
execFileSync('tar', ['-xf', archive, '-C', destination]);
mkdirSync(app);
for (const file of ['Cargo.toml', 'Cargo.lock', 'build.rs', 'src', 'ui', 'examples']) {
  cpSync(join(consumer, file), join(app, file), {recursive: true});
}
const manifest = join(app, 'Cargo.toml');
writeFileSync(manifest, relocateManifest(readFileSync(manifest, 'utf8'), new Set(['chrovelleaf']),
  path => resolve(consumer, path) === resolve(root), '../' + packaged));
console.log(manifest);
