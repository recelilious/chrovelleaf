// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFileSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';

// The standalone and combined preparers use the same reviewed diff in different Cargo layouts.
export function applyPointerGate(destination, directories) {
  const file = new URL('./slint-1.19.1.patch', import.meta.url);
  const files = new Map();
  const patch = readFileSync(file, 'utf8').replaceAll('\r\n', '\n').split('\n').map(line => {
    if (!/^(diff --git |--- a\/|\+\+\+ b\/)/.test(line)) return line;
    return line.replace(/([ab])\/([^/ ]+)\/([^ ]+)/g, (_, side, component, path) => {
      assert(Object.hasOwn(directories, component), 'Unknown pointer patch component: ' + component);
      if (line.startsWith('+++ ')) {
        if (!files.has(component)) files.set(component, []);
        files.get(component).push(path);
      }
      return side + '/' + directories[component] + '/' + path;
    });
  }).join('\n');
  const options = {cwd: destination, input: patch, stdio: ['pipe', 'inherit', 'inherit'],
    env: {...process.env, GIT_CEILING_DIRECTORIES: dirname(destination)}};
  const apply = ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'apply'];
  execFileSync('git', [...apply, '--check', '-'], options);
  execFileSync('git', [...apply, '-'], options);
  for (const [component, paths] of files) {
    const notice = join(destination, directories[component], 'CHROVELLEAF-PATCH.md');
    appendFileSync(notice, '\nChrovelleaf modified the following sources for pointer routing during Popover exit on 2026-12-03.\n'
      + paths.map(path => '- ' + path).join('\n') + '\n');
  }
}
