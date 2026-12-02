// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync, appendFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {applyChanges, upstream} from '../native-semantics/patches.mjs';
import {adapters, controls} from './patches.mjs';

const [mode, archive, output, ...extra] = process.argv.slice(2);
assert(['stock', 'extended'].includes(mode) && archive && output && !extra.length,
  'Usage: node tools/table-accessibility/prepare.mjs <stock|extended> <chrovelleaf-0.1.0.crate> <new directory>');

const project = fileURLToPath(new URL('../../', import.meta.url));
const sharedSetup = join(project, 'tools/native-semantics/prepare.mjs');
const destination = resolve(output);
// Reuse the reviewed archive validation, source pins, license and patch notices, and Cargo overrides.
execFileSync(process.execPath, [sharedSetup, mode, archive, destination], {stdio: 'inherit'});

const consumer = join(destination, 'consumer');
const example = join(project, 'examples/tables');
for (const path of ['Cargo.toml', 'Cargo.lock', 'build.rs', 'src/main.rs', 'src/verify.rs',
  'src/accessibility.rs', 'ui/main.slint']) {
  cpSync(join(example, path), join(consumer, path));
}
applyChanges(consumer, [
  ['Cargo.toml', 'chrovelleaf = { path = "../.." }\npng',
    'chrovelleaf = { path = "../chrovelleaf-0.1.0" }\npng'],
  ['Cargo.toml', 'chrovelleaf = { path = "../.." }\nslint-build',
    'chrovelleaf = { path = "../chrovelleaf-0.1.0" }\nslint-build'],
]);

if (mode === 'extended') {
  const overrides = Object.entries(upstream).map(([name, {version}]) =>
    `${name} = { path = "../vendor/${name}-${version}" }`);
  appendFileSync(join(consumer, 'Cargo.toml'), '\n[patch.crates-io]\n' + overrides.join('\n') + '\n');
  for (const [name, changes] of Object.entries(adapters)) {
    const target = join(destination, 'vendor', name + '-' + upstream[name].version);
    applyChanges(target, changes);
    appendFileSync(join(target, 'CHROVELLEAF-PATCH.md'),
      'Table and tree navigation changes (#129): ' + [...new Set(changes.map(([file]) => file))].join(', ') + '\n');
  }
  applyChanges(join(destination, 'chrovelleaf-0.1.0'), controls);
}
console.log('Prepared ' + mode + ' table and tree consumer at ' + consumer);
