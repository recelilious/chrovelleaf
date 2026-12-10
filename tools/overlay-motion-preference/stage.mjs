// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, cpSync, mkdirSync} from 'node:fs';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const [archive, directory, ...extra] = process.argv.slice(2);
assert(archive && directory && extra.length === 0 && basename(archive) === 'chrovelleaf-0.1.0.crate',
  'Usage: node stage.mjs AUDITED_CHROVELLEAF_CRATE NEW_DIRECTORY');
const output = resolve(directory);
const app = join(output, 'app');
const source = fileURLToPath(new URL('./fixture', import.meta.url));
mkdirSync(output);
execFileSync('tar', ['-xf', resolve(archive), '-C', output]);
cpSync(source, app, {recursive: true});
copyFileSync(fileURLToPath(new URL('../../examples/consumer/Cargo.lock', import.meta.url)), join(app, 'Cargo.lock'));
