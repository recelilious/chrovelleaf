// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const [mode, archive, output, ...extra] = process.argv.slice(2);
assert(['stock', 'extended'].includes(mode) && archive && output && !extra.length,
  'Usage: node tools/table-accessibility/prepare.mjs <stock|extended> <chrovelleaf-VERSION.crate> <new directory>');

const prepare = fileURLToPath(new URL('../native-semantics/prepare.mjs', import.meta.url));
execFileSync(process.execPath, [prepare, mode, archive, output, '--tables'], {stdio: 'inherit'});
