// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync,
  symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {bundleFiles, digest, verifyBundleIdentity} from './workspace.mjs';
import {archiveIdentity, readPackageIdentity} from '../distribution/package-identity.mjs';
import {verifyPreparedAccessKitNotices, windowsPacketWinitLicenseSha256} from './sources.mjs';

const bundle = process.env.CHROVELLEAF_TEST_EXTENDED_BUNDLE;
const inputs = process.env.CHROVELLEAF_TEST_EXTENDED_INPUTS;
const stage = fileURLToPath(new URL('./stage-external-app.mjs', import.meta.url));

test('the base kit loads its preparation modules outside the checkout', async t => {
  const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-kit-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const {version} = readPackageIdentity(fileURLToPath(new URL('../../', import.meta.url)));
  const scripts = bundleFiles(version, false).filter(file => file.startsWith('tools/'));
  for (const file of scripts) {
    cpSync(new URL('../../' + file, import.meta.url), join(scratch, file));
  }
  const base = join(scratch, 'tools', 'native-semantics');
  const sources = await import(pathToFileURL(join(base, 'sources.mjs')));
  assert.equal(typeof sources.prepareSources, 'function');
  const workspace = await import(pathToFileURL(join(base, 'workspace.mjs')));
  assert.equal(typeof workspace.verifyBundleIdentity, 'function');
  // The JS loader is imported for every profile. Its Rust source is opened
  // lazily when a host explicitly opts into fast rendering.
  assert.ok(statSync(join(base, 'fast-bindings.rs')).isFile());
});

test('the extended manifest rejects an audit from another crate version or digest', () => {
  const version = '0.1.0';
  const archive = 'chrovelleaf-0.1.0.crate';
  const audit = {archive, sourceRevision: 'a'.repeat(40), sha256: 'b'.repeat(64)};
  const manifest = {crateVersion: version, sourceRevision: audit.sourceRevision, files: {[archive]: audit.sha256}};
  const identity = verifyBundleIdentity(manifest, audit);
  assert.equal(identity.bundle, 'chrovelleaf-extended-0.1.0-v1.tar.gz');
  assert.equal(identity.directory, 'chrovelleaf-0.1.0');
  assert.deepEqual(identity, archiveIdentity(archive));
  assert(bundleFiles(version).includes(archive));
  assert(!bundleFiles(version).includes('chrovelleaf-0.1.0-rc.2.crate'));
  assert.throws(() => verifyBundleIdentity(manifest, {...audit, archive: 'chrovelleaf-0.1.0-rc.2.crate'}), /archive names differ/);
  assert.throws(() => verifyBundleIdentity(manifest, {...audit, sha256: 'c'.repeat(64)}), /archive digests differ/);
});

test('assembly rejects a stale output filename before inspecting the candidate', () => {
  const cli = fileURLToPath(new URL('./bundle.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli, 'chrovelleaf-0.1.0.crate',
    'chrovelleaf-extended-0.1.0-rc.2-v1.tar.gz'], {encoding: 'utf8'});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /extended bundle filename must use the Cargo archive version/);
});

test('the retained bundle inventory matches its release generation', {
  skip: !bundle ? 'Supply the retained release bundle' : false,
}, () => {
  const options = {input: readFileSync(bundle), encoding: 'utf8'};
  const read = path => JSON.parse(execFileSync('tar', ['-xOf', '-', path], options));
  const listing = execFileSync('tar', ['-tzf', '-'], options).trim().split(/\r?\n/);
  const audit = read('bundle.json');
  const {version} = archiveIdentity(read('source-audit.json').archive);
  const legacy = audit.crateVersion === undefined || /^0\.1\.0-(?:preview|beta)\.\d+$/.test(version);
  const files = bundleFiles(version, audit.windowsUnicodePackets)
    .filter(file => audit.crateVersion || file !== 'tools/distribution/package-identity.mjs')
    .filter(file => !legacy || file !== 'tools/native-semantics/text-replacement-patches.mjs');
  assert.deepEqual(listing.sort(), [...files, 'bundle.json'].sort());
});

test('the shipped bundle prepares and verifies independently owned Cargo workspaces', {
  skip: !bundle || !inputs ? 'Supply the retained release bundle and fetched overlay archives' : false,
}, t => {
  const scratch = mkdtempSync(join(tmpdir(), 'extended-external-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const options = {cwd: scratch, encoding: 'utf8'};
  const release = join(scratch, '发布 bundle');
  const prepared = join(scratch, 'préparé 构建');
  mkdirSync(release);
  const archive = readFileSync(bundle);
  execFileSync('tar', ['-xzf', '-'], {...options, cwd: release, input: archive});
  const audit = JSON.parse(readFileSync(join(release, 'bundle.json'), 'utf8'));
  const sourceAudit = JSON.parse(readFileSync(join(release, 'source-audit.json'), 'utf8'));
  const identity = archiveIdentity(sourceAudit.archive);
  const linkedRelease = join(scratch, 'linked release');
  symlinkSync(release, linkedRelease, 'junction');
  const cli = join(linkedRelease, 'tools', 'native-semantics', 'workspace.mjs');
  const config = join(prepared, 'cargo-overlay.toml');
  const run = args => execFileSync(process.execPath, [cli, ...args], options);
  function fail(args, message) {
    const result = spawnSync(process.execPath, [cli, ...args], options);
    assert.notEqual(result.status, 0, 'The changed preparation input was accepted');
    assert.match(result.stderr, message);
  }

  fail(['prepare'], /Usage: node workspace\.mjs/);
  run(['prepare', prepared, resolve(inputs)]);
  const manifests = new Map();
  for (const layout of ['single', 'workspace']) {
    const directory = join(scratch, `${layout} app`);
    execFileSync(process.execPath, [stage, layout, directory, prepared], options);
    // Exercise the reviewed dependency versions even if the local Cargo index
    // also contains newer compatible releases than the bundle's patches.
    cpSync(new URL('../../examples/consumer/Cargo.lock', import.meta.url), join(directory, 'Cargo.lock'));
    if (layout === 'workspace') writeFileSync(join(directory, 'support/src/main.rs'), 'fn main() {}\n');
    const entries = layout === 'single' ? ['Cargo.toml'] : ['Cargo.toml', 'client/Cargo.toml', 'support/Cargo.toml'];
    for (const file of entries) manifests.set(join(directory, file), readFileSync(join(directory, file)));
  }

  assert.match(readFileSync(join(prepared, identity.directory, 'ui/controls/action-bar.slint'), 'utf8'),
    /keep-clipped-accessibility: root\.retain-clipped-actions;/);
  assert.match(readFileSync(join(prepared, 'vendor/i-slint-backend-winit-1.19.1/accesskit.rs'), 'utf8'),
    /if item\.retain_accessibility_when_clipped\(\)[\s\S]*?node\.set_offscreen\(\);/);
  const notices = verifyPreparedAccessKitNotices(prepared);
  assert.deepEqual(notices.map(pkg => pkg.name),
    ['accesskit', 'accesskit_consumer', 'accesskit_atspi_common', 'accesskit_unix', 'accesskit_windows']);
  for (const pkg of notices) {
    assert.deepEqual(pkg.files.map(file => file.path), ['LICENSE-APACHE', 'LICENSE-MIT', 'LICENSE.chromium']);
  }
  if (audit.windowsUnicodePackets) {
    const source = join(prepared, 'vendor/winit-0.30.13');
    assert.match(readFileSync(join(source, 'src/platform_impl/windows/keyboard.rs'), 'utf8'), /fn join_unicode_packet/);
    const license = readFileSync(join(source, 'LICENSE'));
    assert.equal(digest(license), windowsPacketWinitLicenseSha256);
    assert.deepEqual(readFileSync(join(release, 'licenses/winit/LICENSE')), license);
    assert.match(readFileSync(config, 'utf8'), /^winit = \{ path = .*\/vendor\/winit-0\.30\.13" \}$/m);
  }
  const metadata = statSync(config);
  run(['prepare', prepared, resolve(inputs)]);
  assert.equal(statSync(config).mtimeMs, metadata.mtimeMs, 'Retry should reuse the prepared tree');

  const upstreamNotice = join(prepared, 'vendor', 'accesskit-0.25.2', 'LICENSE.chromium');
  const originalUpstreamNotice = readFileSync(upstreamNotice);
  appendFileSync(upstreamNotice, 'changed AccessKit notice');
  assert.throws(() => verifyPreparedAccessKitNotices(prepared), /accesskit\/LICENSE.chromium/);
  writeFileSync(upstreamNotice, originalUpstreamNotice);
  const modified = join(scratch, 'modified-archives');
  cpSync(resolve(inputs), modified, {recursive: true});
  const changedInput = audit.windowsUnicodePackets ? audit.sources.find(source => source.name === 'winit') : audit.sources[0];
  appendFileSync(join(modified, changedInput.file), 'changed input');
  const rejected = join(scratch, 'rejected');
  fail(['prepare', rejected, modified], /Archive checksum mismatch/);
  assert(!existsSync(rejected), 'Preparation left a destination after rejection');
  fail(['prepare', prepared, modified], /Archive checksum mismatch/);

  const readme = join(release, 'README.md');
  const originalReadme = readFileSync(readme);
  appendFileSync(readme, 'changed distributable');
  fail(['prepare', prepared, resolve(inputs)], /Changed extended bundle files/);
  writeFileSync(readme, originalReadme);

  const actionBarModule = join(release, 'tools', 'native-semantics', 'action-bar-patches.mjs');
  const displacedModule = join(scratch, 'action-bar-patches.mjs');
  renameSync(actionBarModule, displacedModule);
  try {
    fail(['prepare', prepared, resolve(inputs)], /Changed extended bundle files/);
  } finally {
    renameSync(displacedModule, actionBarModule);
  }

  const originalConfig = readFileSync(config);
  appendFileSync(config, '# changed link configuration\n');
  fail(['prepare', prepared, resolve(inputs)], /Changed Cargo overlay link paths/);
  writeFileSync(config, originalConfig);

  const notice = join(prepared, identity.directory, 'CHROVELLEAF-PATCH.md');
  const originalNotice = readFileSync(notice);
  appendFileSync(notice, 'changed prepared source');
  fail(['prepare', prepared, resolve(inputs)], /Prepared extended sources differ/);
  writeFileSync(notice, originalNotice);

  const target = execFileSync('rustc', ['-vV'], options).match(/^host: (.+)$/m)[1].trim();
  const fetch = cwd => execFileSync('cargo', ['fetch', '--offline', '--target', target, '--config', config], {...options, cwd});
  for (const layout of ['single', 'workspace']) {
    const directory = join(scratch, `${layout} app`);
    fetch(directory);
    assert(existsSync(join(directory, 'Cargo.lock')));
    assert(!existsSync(join(directory, 'client', 'Cargo.lock')));
    const manifest = join(directory, layout === 'single' ? 'Cargo.toml' : 'client/Cargo.toml');
    const verified = JSON.parse(run(['verify', prepared, manifest]));
    assert.equal(verified.package, 'independent-overlay-client');
    assert.equal(verified.sources.includes('winit'), Boolean(audit.windowsUnicodePackets));
    assert.deepEqual(verified.edges.filter(edge => edge.dependency === 'chrovelleaf').map(edge => edge.kind).sort(),
      ['build', 'runtime']);
    if (layout === 'workspace') {
      const root = join(directory, 'Cargo.toml');
      const sibling = join(directory, 'support/Cargo.toml');
      assert.deepEqual(JSON.parse(run(['verify', prepared, root, '--package', verified.package])), verified);
      fail(['verify', prepared, root], /virtual workspace manifest requires --package/);
      fail(['verify', prepared, root, '--package', 'absent'], /Unknown workspace package absent/);
      fail(['verify', prepared, sibling, '--package', verified.package], /member manifest does not belong to/);
      // The client has all required edges and shares the lock with this application.
      const missing = /Missing build edge to chrovelleaf for package independent-overlay-support/;
      fail(['verify', prepared, sibling], missing);
      fail(['verify', prepared, root, '--package', 'independent-overlay-support'], missing);
    }
  }
  const single = join(scratch, 'single app', 'Cargo.toml');
  writeFileSync(single, manifests.get(single).toString().replace('slint-build = "=1.19.1"', 'slint-build = "=999.0.0"'));
  fail(['verify', prepared, single], /slint-build.*999\.0\.0/);
  writeFileSync(single, manifests.get(single));
  for (const [file, original] of manifests) assert.deepEqual(readFileSync(file), original);

  const directory = join(scratch, 'workspace app');
  const incomplete = join(directory, 'support/Cargo.toml');
  const client = readFileSync(join(directory, 'client/Cargo.toml'), 'utf8');
  const buildDependencies = client.slice(client.indexOf('[build-dependencies]'));
  const minimalSlint = 'slint = { version = "=1.19.1", default-features = false, features = ["compat-1-2", "std"] }';
  writeFileSync(incomplete, manifests.get(incomplete).toString() + '\n[dependencies]\n' + minimalSlint + '\n\n' + buildDependencies);
  fetch(directory);
  fail(['verify', prepared, incomplete], /Missing i-slint-backend-winit in the runtime graph for package independent-overlay-support/);

  const standalone = manifests.get(single).toString();
  const runtimeDeclaration = /slint = \{[\s\S]*?\]\s*\}/;
  const hostSlint = standalone.match(runtimeDeclaration)[0].replace('"accessibility"', '"accessibility", "backend-winit"');
  const splitRoles = standalone.replace('default = ["winit"]', 'default = []')
    .replace(runtimeDeclaration, minimalSlint) + '\n' + hostSlint + '\n';
  writeFileSync(single, splitRoles);
  const singleDirectory = join(scratch, 'single app');
  fetch(singleDirectory);
  const tree = edges => execFileSync('cargo', ['tree', '--offline', '--locked', '--config', config,
    '--target', target, '--edges', edges, '--prefix', 'none'], {...options, cwd: singleDirectory});
  assert.match(tree('normal,build'), /i-slint-backend-winit/);
  assert.doesNotMatch(tree('normal'), /i-slint-backend-winit/);
  fail(['verify', prepared, single], /Missing i-slint-backend-winit in the runtime graph for package independent-overlay-client/);

  const compilerless = join(scratch, 'compilerless-slint-build');
  mkdirSync(join(compilerless, 'src'), {recursive: true});
  writeFileSync(join(compilerless, 'Cargo.toml'), '[package]\nname = "slint-build"\nversion = "1.19.1"\nedition = "2021"\n');
  writeFileSync(join(compilerless, 'src/lib.rs'), '');
  writeFileSync(single, standalone.replace('slint-build = "=1.19.1"', 'slint-build = { path = "../compilerless-slint-build" }'));
  fetch(singleDirectory);
  assert.match(tree('normal,build'), /i-slint-compiler/);
  fail(['verify', prepared, single], /Missing the prepared i-slint-compiler on the slint-build dependency path/);
});
