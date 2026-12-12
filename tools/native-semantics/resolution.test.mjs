// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';

const bundle = process.env.CHROVELLEAF_TEST_EXTENDED_BUNDLE;
const inputs = process.env.CHROVELLEAF_TEST_EXTENDED_INPUTS;
const stage = fileURLToPath(new URL('./stage-external-app.mjs', import.meta.url));
const client = 'independent-overlay-client';

test('the bundle resolves fresh and drifted application locks with Cargo', {
  skip: !bundle || !inputs ? 'Supply a new bundle and its input archives to run the Cargo registry integration' : false,
}, t => {
  const scratch = mkdtempSync(join(tmpdir(), 'extended-resolution-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const release = join(scratch, 'release');
  const prepared = join(scratch, 'prepared Zoë 陈 [sources]');
  const config = join(prepared, 'cargo-overlay.toml');
  const single = join(scratch, 'single Zoë 陈 [consumer]');
  const workspace = join(scratch, 'workspace Zoë 陈 [consumer]');
  const cli = join(release, 'tools/native-semantics/workspace.mjs');
  const options = {encoding: 'utf8', cwd: scratch, maxBuffer: 16 * 1024 * 1024};
  const run = args => JSON.parse(execFileSync(process.execPath, [cli, ...args], options));
  const call = args => spawnSync(process.execPath, [cli, ...args], options);
  const cargo = (cwd, args) => execFileSync('cargo', [...args, '--config', config], {...options, cwd});
  const target = execFileSync('rustc', ['-vV'], options).match(/^host: (.+)$/m)[1].trim();
  const native = target.includes('-windows-') ? 'accesskit_windows' : 'accesskit_atspi_common';
  const feature = target.includes('-windows-') ? 'winit' : 'wayland';
  const flags = ['--target', target, '--no-default-features', '--features', feature];
  const appManifest = join(single, 'Cargo.toml');
  const rootManifest = join(workspace, 'Cargo.toml');
  const memberManifest = join(workspace, 'client/Cargo.toml');
  const supportManifest = join(workspace, 'support/Cargo.toml');
  const graph = result => {
    assert.equal(result.package, client);
    assert.equal(result.target, target);
    for (const name of [native, 'accesskit', 'accesskit_consumer', 'i-slint-backend-winit', 'i-slint-compiler']) {
      assert(result.sources.includes(name), 'Missing ' + name + ' in the reviewed graph');
    }
  };

  mkdirSync(release);
  execFileSync('tar', ['-xf', resolve(bundle)], {...options, cwd: release});
  execFileSync(process.execPath, [cli, 'prepare', prepared, resolve(inputs)], options);
  execFileSync(process.execPath, [stage, 'single', single, prepared], options);
  graph(run(['resolve', prepared, appManifest, ...flags]));
  const singleLock = join(single, 'Cargo.lock');
  const first = readFileSync(singleLock);
  graph(run(['verify', prepared, appManifest, ...flags]));
  cargo(single, ['fetch', '--locked', '--offline', '--target', target]);
  assert.deepEqual(readFileSync(singleLock), first);

  execFileSync(process.execPath, [stage, 'workspace', workspace, prepared], options);
  const unrelated = join(scratch, 'independent-accesskit');
  const unrelatedPath = join(scratch, 'local-accesskit');
  for (const directory of [unrelated, unrelatedPath]) {
    mkdirSync(join(directory, 'src'), {recursive: true});
    writeFileSync(join(directory, 'Cargo.toml'), '[package]\nname = "accesskit_winit"\nversion = "0.34.3"\nedition = "2021"\n');
    writeFileSync(join(directory, 'src/lib.rs'), 'pub const OTHER_SOURCE: bool = true;\n');
  }
  const git = (...args) => execFileSync('git', ['-C', unrelated, ...args], options);
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Independent source');
  const url = pathToFileURL(unrelated).href;
  const localPath = unrelatedPath.replaceAll('\\', '/');
  appendFileSync(supportManifest, '\n[dependencies]\nitoa = "1.0"\naccesskit-other = { package = "accesskit_winit", git = '
    + JSON.stringify(url) + ' }\naccesskit-local = { package = "accesskit_winit", path = ' + JSON.stringify(localPath) + ' }\n');
  const manifests = [rootManifest, memberManifest, supportManifest].map(path => [path, readFileSync(path)]);
  const lockfile = join(workspace, 'Cargo.lock');
  cargo(workspace, ['update', '--workspace']);
  cargo(workspace, ['update', '-p', 'registry+https://github.com/rust-lang/crates.io-index#accesskit_winit',
    '--precise', '0.34.3']);
  cargo(workspace, ['update', '-p', 'itoa', '--precise', '1.0.18']);
  cargo(workspace, ['fetch', '--locked', '--target', target]);
  const drift = readFileSync(lockfile, 'utf8');
  assert.match(drift, /name = "accesskit_winit"\r?\nversion = "0\.34\.3"/);
  const rejected = call(['verify', prepared, memberManifest, ...flags]);
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /Incompatible accesskit_(?:consumer|windows|atspi_common) version/);
  assert.equal(readFileSync(lockfile, 'utf8'), drift, 'Verification must not rewrite a drifted lock');

  graph(run(['resolve', prepared, rootManifest, '--package', client, ...flags]));
  graph(run(['verify', prepared, memberManifest, ...flags]));
  const resolved = readFileSync(lockfile);
  const lockedItoA = /name = "itoa"\r?\nversion = "1\.0\.18"\r?\nsource = "[^"]+"\r?\nchecksum = "[^"]+"/;
  assert.equal(resolved.toString().match(lockedItoA)?.[0], drift.match(lockedItoA)?.[0]);
  assert.match(resolved.toString(), lockedItoA);
  const unrelatedSource = /name = "accesskit_winit"\r?\nversion = "0\.34\.3"\r?\nsource = "git\+[^"]+"/;
  assert.equal(resolved.toString().match(unrelatedSource)?.[0], drift.match(unrelatedSource)?.[0]);
  assert.match(resolved.toString(), unrelatedSource);
  const unrelatedLocal = /name = "accesskit_winit"\r?\nversion = "0\.34\.3"\r?\n\r?\n\[\[package\]\]/;
  assert.match(drift, unrelatedLocal);
  assert.match(resolved.toString(), unrelatedLocal);
  assert.match(resolved.toString(), /name = "accesskit_winit"\r?\nversion = "0\.34\.2"\r?\nsource = "registry\+/);
  cargo(workspace, ['fetch', '--locked', '--offline', '--target', target]);
  assert.deepEqual(readFileSync(lockfile), resolved);
  for (const [path, before] of manifests) assert.deepEqual(readFileSync(path), before);

  // A requirement from another member still applies to the shared lock.
  appendFileSync(supportManifest, 'accesskit_winit = "=0.34.3"\n');
  const conflict = call(['resolve', prepared, rootManifest, '--package', client, ...flags]);
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stderr, /Workspace lock initialization failed|Resolving accesskit_winit to 0\.34\.2 failed/);
  assert.match(conflict.stderr, /failed to select a version for [^.\n]*accesskit_winit/);
  assert.match(readFileSync(supportManifest, 'utf8'), /accesskit_winit = "=0\.34\.3"/);
});
