// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {realpathSync} from 'node:fs';
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isMain} from '../tools/is-main.mjs';

const site = fileURLToPath(new URL('.', import.meta.url));
const project = resolve(site, '..');

export function previewDirectory(path) {
  const privateRoot = realpathSync(join(project, '.project-local'));
  const requested = resolve(project, path);
  const output = join(realpathSync(dirname(requested)), basename(requested));
  const inside = relative(privateRoot, output);
  assert(inside && !isAbsolute(inside) && inside !== '..' && !inside.startsWith('..' + sep),
    'Preview output must be a new directory under .project-local');
  return output;
}

if (isMain(import.meta)) {
  assert(process.argv.length === 3, 'Usage: node website/preview.mjs .project-local/NEW_DIRECTORY');
  execFileSync(process.execPath, ['build.mjs', '--preview', previewDirectory(process.argv[2])], {cwd: site, stdio: 'inherit'});
}
