// SPDX-License-Identifier: Apache-2.0
import {existsSync, realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export function isMain(meta) {
  if (meta.main !== undefined) return meta.main;
  // Early Node 24 releases lack import.meta.main. The loader resolves directory links.
  const entry = process.argv[1];
  return Boolean(entry && existsSync(entry) && realpathSync(entry) === fileURLToPath(meta.url));
}
