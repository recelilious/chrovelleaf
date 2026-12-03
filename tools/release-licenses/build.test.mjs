import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

function runBuildAs(platform, args) {
  const buildScript = fileURLToPath(new URL('build.mjs', import.meta.url));
  const preload = `Object.defineProperty(process, 'platform', {value: ${JSON.stringify(platform)}});`;
  return spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(preload),
    buildScript, '--archive', 'unused.crate', '--output', '.', ...args], {encoding: 'utf8'});
}

test('the Windows drag source audit rejects a non-Windows build host', () => {
  const result = runBuildAs('linux', ['--profile', 'windows-drag-source']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /windows-drag-source requires a Windows build host/);
});

for (const profile of ['wayland-file-drop', 'wayland-drag-source']) {
  test(`the ${profile} audit requires Linux and an explicit Wayland backend`, () => {
    for (const [platform, backend] of [['win32', 'wayland'], ['linux', 'x11']]) {
      const result = runBuildAs(platform, ['--profile', profile, '--backend', backend]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, new RegExp(profile + ' requires a Linux build host and --backend wayland'));
    }
  });
}

test('the X11 drag audit requires Linux and an explicit X11 backend', () => {
  for (const [platform, backend] of [['win32', 'x11'], ['linux', 'wayland']]) {
    const result = runBuildAs(platform, ['--profile', 'x11-drag-source', '--backend', backend]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /x11-drag-source requires a Linux build host and --backend x11/);
  }
});

test('the menu audit profiles use the offscreen fixture', () => {
  for (const profile of ['menu-default', 'menu-rust-fallback', 'menu-build-only']) {
    const result = runBuildAs('linux', ['--profile', profile, '--backend', 'wayland']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Menu audit profiles select the offscreen backend/);
  }
});
