// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {appendFileSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const bundle = process.env.CHROVELLEAF_TEST_EXTENDED_BUNDLE;
const inputs = process.env.CHROVELLEAF_TEST_EXTENDED_INPUTS;
const stage = fileURLToPath(new URL('./stage-external-app.mjs', import.meta.url));
const seed = fileURLToPath(new URL('../../examples/consumer/Cargo.lock', import.meta.url));
const cratesIo = 'registry+https://github.com/rust-lang/crates.io-index';
const targets = ['aarch64-apple-darwin', 'x86_64-apple-darwin'];
const reviewedEdges = [
  ['i-slint-backend-winit', 'accesskit_winit', '0.34.2', cratesIo],
  ['accesskit_winit', 'accesskit_macos', '0.27.2', cratesIo],
  ['accesskit_macos', 'accesskit_consumer', '0.39.2', 'prepared'],
  ['accesskit_macos', 'accesskit', '0.25.2', 'prepared'],
  ['accesskit_consumer', 'accesskit', '0.25.2', 'prepared'],
].map(([from, to, version, source]) => ({from, to, version, source}));

test('the extracted kit verifies both Apple desktop graphs and rejects a local macOS adapter', {
  skip: !bundle || !inputs ? 'Supply a retained bundle and fetched overlay archives' : false,
}, t => {
  const scratch = mkdtempSync(join(tmpdir(), 'extended-apple-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const kit = join(scratch, 'unpacked kit');
  const prepared = join(scratch, 'prepared sources');
  mkdirSync(kit);
  execFileSync('tar', ['-xzf', '-'], {cwd: kit, input: readFileSync(bundle)});
  const cli = join(kit, 'tools', 'native-semantics', 'workspace.mjs');
  const options = {encoding: 'utf8', cwd: scratch, maxBuffer: 16 * 1024 * 1024,
    env: {...process.env, CARGO_NET_OFFLINE: 'true'}};
  const kitCommand = (...args) => execFileSync(process.execPath, [cli, ...args], options);
  const fails = (args, expected) => {
    const result = spawnSync(process.execPath, [cli, ...args], options);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, expected);
  };
  kitCommand('prepare', prepared, resolve(inputs));
  const config = join(prepared, 'cargo-overlay.toml');
  const replacement = join(scratch, 'unreviewed-adapter');
  let copyAdapter = true;
  for (const target of targets) {
    const app = join(scratch, target);
    const root = join(app, 'Cargo.toml');
    const member = join(app, 'client', 'Cargo.toml');
    execFileSync(process.execPath, [stage, 'workspace', app, prepared], options);
    copyFileSync(seed, join(app, 'Cargo.lock'));
    const selected = ['--package', 'independent-overlay-client', '--target', target];
    const resolved = JSON.parse(kitCommand('resolve', prepared, root, '--offline', ...selected));
    const verified = JSON.parse(kitCommand('verify', prepared, member, '--target', target));
    assert.deepEqual(verified, resolved);
    assert.deepEqual(verified.accessKitEdges, reviewedEdges);
    assert(verified.sources.includes('i-slint-compiler'));
    assert(!verified.sources.includes('accesskit_macos'));
    assert(verified.edges.some(edge => edge.dependency === 'slint-build' && edge.kind === 'build'));

    const cargo = (...args) => execFileSync('cargo', [...args, '--offline', '--config', config], {...options, cwd: app});
    const adapter = () => JSON.parse(cargo('metadata', '--locked', '--format-version', '1', '--filter-platform', target))
      .packages.find(pkg => pkg.name === 'accesskit_macos' && pkg.version === '0.27.2');
    const registry = adapter();
    assert.equal(registry.source, cratesIo);
    if (copyAdapter) {
      cpSync(dirname(registry.manifest_path), replacement, {recursive: true});
      copyAdapter = false;
    }
    appendFileSync(root, '\n[patch.crates-io]\naccesskit_macos = { path = "../unreviewed-adapter" }\n');
    cargo('update', '--workspace');
    assert.equal(adapter().source, null, 'Cargo actually selected the replacement source');
    fails(['verify', prepared, root, ...selected],
      /Expected crates\.io accesskit_macos@0\.27\.2 on the selected runtime path for package independent-overlay-client/);
    fails(['verify', prepared, member, '--target', 'aarch64-apple-ios'], /Apple desktop Rust target/);
  }
});
