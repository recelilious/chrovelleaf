import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('the Windows drag source audit rejects a non-Windows build host', () => {
  const buildScript = fileURLToPath(new URL('build.mjs', import.meta.url));
  const linuxPlatform = 'data:text/javascript,' + encodeURIComponent("Object.defineProperty(process, 'platform', {value: 'linux'});");
  const result = spawnSync(process.execPath, ['--import', linuxPlatform, buildScript,
    '--profile', 'windows-drag-source', '--archive', 'unused.crate', '--output', '.'], {encoding: 'utf8'});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /windows-drag-source requires a Windows build host/);
});
