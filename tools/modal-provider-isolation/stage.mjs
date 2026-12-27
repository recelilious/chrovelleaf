// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {preparedPackage} from '../distribution/package-identity.mjs';

const [output, prepared, ...extra] = process.argv.slice(2);
assert(output && prepared && !extra.length, 'Usage: node stage.mjs NEW_APP_DIRECTORY PREPARED_SOURCES');
const source = fileURLToPath(new URL('./fixture', import.meta.url));
const lock = fileURLToPath(new URL('../../examples/consumer/Cargo.lock', import.meta.url));
const crate = resolve(prepared, preparedPackage(prepared).directory);
mkdirSync(output);
for (const entry of ['src', 'ui', 'build.rs']) cpSync(join(source, entry), join(output, entry), {recursive: true});
copyFileSync(lock, join(output, 'Cargo.lock'));
const template = readFileSync(join(source, 'Cargo.toml.in'), 'utf8');
writeFileSync(join(output, 'Cargo.toml'), template.replace('CHROVELLEAF_PATH', JSON.stringify(crate.replaceAll('\\', '/'))));
