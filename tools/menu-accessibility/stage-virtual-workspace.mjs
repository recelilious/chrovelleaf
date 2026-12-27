// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {relocateManifest} from '../distribution/manifest.mjs';
import {preparedPackage} from '../distribution/package-identity.mjs';
import {cachedRegistryArchives} from '../native-semantics/sources.mjs';

const [bundle, destination, ...extra] = process.argv.slice(2);
assert(bundle && destination && !extra.length,
  'Usage: node tools/menu-accessibility/stage-virtual-workspace.mjs <extracted bundle> <fresh directory>');
const root = fileURLToPath(new URL('../../', import.meta.url));
const source = join(root, 'examples', 'menus-consumer');
const stage = resolve(destination);
const inputs = join(stage, 'inputs');
const prepared = join(stage, 'prepared');
const workspace = join(stage, 'workspace');
const member = join(workspace, 'menu-app');
mkdirSync(stage);
mkdirSync(inputs);
for (const input of cachedRegistryArchives(join(root, 'examples', 'consumer', 'Cargo.lock'))) {
  copyFileSync(input.archive, join(inputs, input.file));
}
execFileSync(process.execPath, [resolve(bundle, 'tools/native-semantics/workspace.mjs'), 'prepare', prepared, inputs],
  {stdio: 'inherit'});
mkdirSync(workspace);
mkdirSync(member);
for (const entry of ['build.rs', 'src', 'ui', 'examples']) {
  cpSync(join(source, entry), join(member, entry), {recursive: true});
}
const manifest = readFileSync(join(source, 'Cargo.toml'), 'utf8');
const relocated = relocateManifest(manifest, new Set(['chrovelleaf']),
  path => resolve(source, path) === resolve(root), '../../prepared/' + preparedPackage(prepared).directory);
assert.notEqual(relocated, manifest, 'Expected the fixture to import Chrovelleaf from the checkout');
writeFileSync(join(member, 'Cargo.toml'), relocated);
writeFileSync(join(workspace, 'Cargo.toml'), '[workspace]\nresolver = "2"\nmembers = ["menu-app"]\n');
copyFileSync(join(source, 'Cargo.lock'), join(workspace, 'Cargo.lock'));
