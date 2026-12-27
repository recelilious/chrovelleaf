// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {relocateManifest} from '../distribution/manifest.mjs';
import {archiveIdentity, preparedPackage} from '../distribution/package-identity.mjs';

const [archive, directory, ...extra] = process.argv.slice(2);
assert(archive && directory && extra.length === 0,
  'Usage: node stage.mjs AUDITED_CHROVELLEAF_CRATE NEW_DIRECTORY');
const identity = archiveIdentity(archive);
const output = resolve(directory);
const app = join(output, 'app');
const source = fileURLToPath(new URL('./fixture', import.meta.url));
mkdirSync(output);
execFileSync('tar', ['-xf', resolve(archive), '-C', output]);
assert.deepEqual(preparedPackage(output), identity, 'The archive filename and Cargo version differ');
cpSync(source, app, {recursive: true});
const manifest = join(app, 'Cargo.toml');
writeFileSync(manifest, relocateManifest(readFileSync(manifest, 'utf8'), new Set(['chrovelleaf']),
  () => true, '../' + identity.directory));
copyFileSync(fileURLToPath(new URL('../../examples/consumer/Cargo.lock', import.meta.url)), join(app, 'Cargo.lock'));
