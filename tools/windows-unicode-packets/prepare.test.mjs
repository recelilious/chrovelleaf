// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {windowsPacketWinit as pin} from '../native-semantics/sources.mjs';

const prepare = fileURLToPath(new URL('./prepare.mjs', import.meta.url));
const lock = fileURLToPath(new URL('../../examples/consumer/Cargo.lock', import.meta.url));
const args = destination => [prepare, lock, destination];

function verify(destination, stdout) {
  const result = JSON.parse(stdout);
  const source = join(destination, pin.stem);
  assert.equal(result.source, source);
  assert.equal(result.archiveSha256, pin.sha256);
  assert.match(readFileSync(join(source, 'src/platform_impl/windows/keyboard.rs'), 'utf8'), /fn join_unicode_packet/);
  assert.match(readFileSync(join(source, 'CHROVELLEAF-PATCH.md'), 'utf8'), new RegExp(pin.commit));
  return readFileSync(join(source, 'src/platform_impl/windows/keyboard.rs'));
}

test('standalone preparation leaves failure, retry and existing output recoverable', t => {
  const root = mkdtempSync(join(tmpdir(), 'winit-packets-recovery-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const destination = join(root, 'prepared');
  const tarOnly = join(root, 'tar-only');
  mkdirSync(tarOnly);
  const windows = process.platform === 'win32';
  for (const command of windows ? ['tar'] : ['tar', 'gzip']) {
    const source = execFileSync(windows ? 'where.exe' : 'which', [command], {encoding: 'utf8'}).trim().split(/\r?\n/)[0];
    copyFileSync(source, join(tarOnly, windows ? `${command}.exe` : command));
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== 'path'));
  const failure = spawnSync(process.execPath, args(destination), {env: {...env, PATH: tarOnly}, encoding: 'utf8'});
  assert.equal(failure.status, 1, failure.stderr);
  assert.match(failure.stderr, /spawnSync git ENOENT/);
  assert(!existsSync(destination));
  assert.deepEqual(readdirSync(root), ['tar-only']);

  const retry = spawnSync(process.execPath, args(destination), {encoding: 'utf8'});
  assert.equal(retry.status, 0, retry.stderr);
  const original = verify(destination, retry.stdout);
  const existing = spawnSync(process.execPath, args(destination), {encoding: 'utf8'});
  assert.equal(existing.status, 1);
  assert.match(existing.stderr, /new destination/);
  assert.deepEqual(verify(destination, retry.stdout), original);

  const empty = join(root, 'existing-empty');
  mkdirSync(empty);
  assert.equal(spawnSync(process.execPath, args(empty), {encoding: 'utf8'}).status, 1);
  assert.deepEqual(readdirSync(empty), []);
});

test('concurrent standalone preparations leave one complete winner', async t => {
  const root = mkdtempSync(join(tmpdir(), 'winit-packets-publish-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const destination = join(root, 'prepared');
  function run() {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, args(destination));
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
      child.on('error', reject);
      child.on('close', status => resolve({status, stdout, stderr}));
    });
  }
  const results = await Promise.all([run(), run()]);
  assert.deepEqual(results.map(result => result.status).sort(), [0, 1], JSON.stringify(results));
  verify(destination, results.find(result => result.status === 0).stdout);
  assert.deepEqual(readdirSync(root), ['prepared']);
});
