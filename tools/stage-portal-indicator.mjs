// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {stageFixture} from './distribution/consumer.mjs';
import {inspectArchive} from './distribution/inventory.mjs';
import {archiveIdentity} from './distribution/package-identity.mjs';

const [archive, output, ...extra] = process.argv.slice(2);
assert(archive && output && extra.length === 0,
  'Usage: node tools/stage-portal-indicator.mjs CRATE NEW_DIRECTORY');
const {directory: archiveRoot} = archiveIdentity(archive);
const root = fileURLToPath(new URL('..', import.meta.url));
const destination = resolve(output);
mkdirSync(destination);
const report = inspectArchive(resolve(archive), archiveRoot, root, destination,
  (program, args, cwd) => execFileSync(program, args, {cwd, encoding: 'utf8'}));
const {consumer} = stageFixture(root, 'consumer', destination, archiveRoot);
writeFileSync(join(destination, 'archive.json'), JSON.stringify(report, null, 2) + '\n');
console.log(report.sha256, report.sourceRevision, consumer);
