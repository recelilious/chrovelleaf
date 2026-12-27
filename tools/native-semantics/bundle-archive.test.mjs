// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {bundleGuide} from './bundle-guide.mjs';

test('the extracted README points to the documentation used to assemble the bundle', () => {
  const revision = 'a'.repeat(40);
  const url = 'https://github.com/recelilious/chrovelleaf/blob/' + revision + '/docs/';
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const read = path => readFileSync(join(root, path), 'utf8');
  const result = bundleGuide(revision, '0.1.0-beta.2', read);
  assert.match(result, /<extended>\/chrovelleaf-0\.1\.0-beta\.2/);
  assert.match(result, /chrovelleaf-extended-0\.1\.0-beta\.2-v1\.tar\.gz/);
  assert.doesNotMatch(result, /CHROVELLEAF_VERSION/);
  for (const path of ['native-semantics.md#windows-event-scheduling',
    'numbers-verification.md#stepper-to-editor-transfer-and-disable', 'action-bar-offscreen.md',
    'divider.md#straight-body-placement', 'distribution.md#cargo-source-package']) {
    assert(result.includes('](' + url + path + ')'), path);
  }
  for (const repo of ['react-spectrum', 'spectrum-design-data', 'spectrum-css-workflow-icons']) {
    assert(result.includes('](https://github.com/adobe/' + repo + ')'), repo);
  }
  assert(result.includes('](https://doc.rust-lang.org/cargo/commands/cargo-tree.html#package-selection)'));
  assert.doesNotMatch(result, /\]\((?!https?:\/\/|#)/);
});

test('a missing destination or heading stops assembly and local fragments stay local', () => {
  const render = link => bundleGuide('b'.repeat(40), '0.1.0-beta.2', file => {
    if (file === 'docs/extended-workspace.md') return '# Setup\n[Read](' + link + ')';
    if (file === 'docs/host.md') return '## Host settings';
    throw Error('Missing guide file: ' + file);
  });
  assert.equal(render('#setup'), '# Setup\n[Read](#setup)');
  assert.throws(() => render('missing.md'), /Missing guide file/);
  assert.throws(() => render('host.md#stale'), /Missing guide heading/);
  assert.throws(() => render('#typo'), /Missing guide heading/);
  assert.throws(() => render('../private.md'), /Unsupported guide link/);
});

test('the release envelope has portable file metadata and preserves exact member bytes', t => {
  const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-ustar-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const manifest = fileURLToPath(new URL('./bundle-archive/Cargo.toml', import.meta.url));
  const cargoArgs = ['run', '--locked', '--manifest-path', manifest, '--target-dir', join(scratch, 'target'), '--'];
  const files = {'README.md': Buffer.from('example\r\n'), 'nested/sample.bin': Buffer.from([0, 255, 1])};
  const names = Object.keys(files);
  const archives = [];
  for (const [index, order] of [names, [...names].reverse()].entries()) {
    const root = join(scratch, 'input-' + index);
    mkdirSync(join(root, 'nested'), {recursive: true});
    for (const name of order) {
      const file = join(root, name);
      writeFileSync(file, files[name]);
      chmodSync(file, index ? 0o755 : 0o644);
      utimesSync(file, 1000 + index, 2000 + index);
    }
    const output = join(scratch, index + '.tar.gz');
    const args = [...cargoArgs, root, output, ...order];
    execFileSync('cargo', args, {stdio: 'pipe'});
    const bytes = readFileSync(output);
    archives.push(bytes);
    assert.deepEqual(bytes.subarray(0, 10), Buffer.from([31, 139, 8, 0, 0, 0, 0, 0, 2, 255]));
    assert.notEqual(spawnSync('cargo', args).status, 0);
    assert.deepEqual(readFileSync(output), bytes);
  }
  assert.deepEqual(...archives);
  const tar = gunzipSync(archives[0]);
  let at = 0;
  for (const name of names) {
    const header = tar.subarray(at, at + 512);
    const string = (start, length) => header.toString('ascii', start, start + length).replace(/\0.*$/, '').trim();
    assert.equal(string(0, 100), name);
    assert.equal(parseInt(string(100, 8), 8), 0o644);
    for (const [offset, length] of [[108, 8], [116, 8], [136, 12]]) assert.equal(parseInt(string(offset, length), 8), 0);
    assert.equal(string(156, 1), '0');
    assert.equal(string(257, 6), 'ustar');
    assert.equal(string(265, 32), '');
    assert.equal(string(297, 32), '');
    const size = parseInt(string(124, 12), 8);
    assert.equal(size, files[name].length);
    at += 512;
    assert.deepEqual(tar.subarray(at, at + size), files[name]);
    at += Math.ceil(size / 512) * 512;
  }
  assert(tar.length >= at + 1024 && tar.subarray(at).every(byte => byte === 0));
});
