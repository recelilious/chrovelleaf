// SPDX-License-Identifier: Apache-2.0
import {execFileSync} from 'node:child_process';
import {copyFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const [workspace, sources] = process.argv.slice(2);
if (!workspace || !sources || process.argv.length !== 4) {
  throw new Error('Usage: node stage.mjs NEW_WORKSPACE PREPARED_OR_UNPACKED_SOURCES');
}
const fixture = fileURLToPath(new URL('./fixture/', import.meta.url));
const stage = fileURLToPath(new URL('../native-semantics/stage-external-app.mjs', import.meta.url));
execFileSync(process.execPath, [stage, 'workspace', workspace, sources], {stdio: 'inherit'});
const client = join(resolve(workspace), 'client');
copyFileSync(join(fixture, 'main.rs'), join(client, 'src/main.rs'));
copyFileSync(join(fixture, 'main.slint'), join(client, 'ui/main.slint'));
copyFileSync(fileURLToPath(new URL('../../examples/consumer/Cargo.lock', import.meta.url)), join(workspace, 'Cargo.lock'));
