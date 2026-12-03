// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {cpSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const [layout, output, prepared, ...extra] = process.argv.slice(2);
assert(['single', 'workspace'].includes(layout) && output && prepared && !extra.length,
  'Usage: node stage-external-app.mjs single|workspace NEW_APPLICATION_DIRECTORY PREPARED_SOURCES');
const source = fileURLToPath(new URL('./external-app', import.meta.url));
const app = layout === 'workspace' ? join(output, 'client') : output;
mkdirSync(output);
if (layout === 'workspace') {
  mkdirSync(app);
  writeFileSync(join(output, 'Cargo.toml'), '[workspace]\nmembers = ["client", "support"]\nresolver = "2"\n');
  const support = join(output, 'support');
  mkdirSync(join(support, 'src'), {recursive: true});
  writeFileSync(join(support, 'Cargo.toml'), '[package]\nname = "independent-overlay-support"\nversion = "0.1.0"\nedition = "2021"\n');
  writeFileSync(join(support, 'src/lib.rs'), 'pub const TITLE: &str = "Existing Slint workspace";\n');
}
for (const path of ['build.rs', 'src', 'ui']) cpSync(join(source, path), join(app, path), {recursive: true});
const dependency = JSON.stringify(resolve(prepared, 'chrovelleaf-0.1.0').replaceAll('\\', '/'));
const manifest = readFileSync(join(source, 'Cargo.toml.in'), 'utf8').replaceAll('CHROVELLEAF_PATH', dependency);
writeFileSync(join(app, 'Cargo.toml'), manifest);
