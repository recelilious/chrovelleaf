// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {cargoExecutable, checkPublicPages, selectExecutable, stageFixture, unpackConsumerArchive} from '../distribution/consumer.mjs';
import {preparedPackage, readPackageIdentity} from '../distribution/package-identity.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');

export function publicFeatures(platform, backend) {
  assert(platform === 'win32' || platform === 'linux', 'Use a Windows or Linux build host');
  const features = ['public-api', 'native-preferences'];
  if (platform === 'win32') {
    assert(!backend, 'The Windows application uses its default winit backend');
    return ['--features', features.join(',')];
  }
  assert(['wayland', 'x11'].includes(backend), 'Select wayland or x11 on Linux');
  return ['--no-default-features', '--features', [...features, backend].join(',')];
}

export function verifyPublicGraph(graph, name, target) {
  assert.equal(graph.package, name);
  assert.equal(graph.target, target);
  for (const kind of ['build', 'runtime']) {
    assert(graph.edges.some(edge => edge.package === name && edge.dependency === 'chrovelleaf' && edge.kind === kind),
      'Missing the Chrovelleaf ' + kind + ' dependency');
  }
}

export function stagePaths(prepared, output) {
  // The overlay verifies the exact paths written during preparation. Resolve
  // directory links separately for the staged Cargo manifest and artifacts.
  const sources = resolve(prepared);
  const destination = join(realpathSync(dirname(resolve(output))), basename(resolve(output)));
  const library = realpathSync(join(sources, preparedPackage(sources).directory));
  const path = relative(destination, library);
  assert(!isAbsolute(path), 'Place the output on the same drive as the prepared sources');
  return {destination, sources, archiveRoot: path.split(sep).join('/')};
}

const registry = 'registry+https://github.com/rust-lang/crates.io-index';
const slintPackages = ['slint', 'slint-build', 'i-slint-core', 'i-slint-compiler', 'i-slint-backend-winit'];

export function stockGraph(metadata, pkg, manifest, target) {
  assert.equal(metadata.resolve.root, pkg.id, 'Expected the staged consumer as the Cargo root');
  function unique(name) {
    const matches = metadata.packages.filter(p => p.name === name);
    assert.equal(matches.length, 1, 'Expected exactly one ' + name);
    return matches[0];
  }
  const library = unique('chrovelleaf');
  assert.equal(library.source, null);
  assert.equal(realpathSync(library.manifest_path), realpathSync(manifest), 'Wrong Chrovelleaf source');
  for (const dep of metadata.packages) {
    if (dep.id !== pkg.id && dep !== library) assert.equal(dep.source, registry, 'Expected registry source for ' + dep.name);
  }
  const required = [library.id];
  for (const name of slintPackages) {
    const dep = unique(name);
    assert.equal(dep.version, '1.19.1', 'Unexpected version of ' + name);
    required.push(dep.id);
  }
  const consumer = metadata.resolve.nodes.find(n => n.id === pkg.id);
  const edges = consumer.deps.filter(d => d.pkg === library.id).flatMap(d => d.dep_kinds
    .filter(k => k.kind === null || k.kind === 'build')
    .map(k => ({package: pkg.name, dependency: library.name, kind: k.kind ?? 'runtime'})));
  const graph = {package: pkg.name, target, edges, required};
  verifyPublicGraph(graph, pkg.name, target);
  return graph;
}

export function checkStockArtifacts(build, required) {
  const artifacts = new Set();
  for (const line of build.split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    const message = JSON.parse(line);
    if (message.reason === 'compiler-artifact') artifacts.add(message.package_id);
  }
  for (const id of required) assert(artifacts.has(id), 'Missing compiled package ' + id);
}

function stockPaths(archive, output) {
  const expected = readPackageIdentity(root).archive;
  assert.equal(basename(archive), expected, 'The stock archive filename and checkout version differ');
  const destination = join(realpathSync(dirname(resolve(output))), basename(resolve(output)));
  mkdirSync(destination);
  // Audit and extract a single private copy, even when the supplied file is replaced.
  const copy = join(destination, 'source.crate');
  copyFileSync(archive, copy);
  const {report, archiveRoot} = unpackConsumerArchive(root, copy, destination);
  assert.match(report.sourceRevision ?? '', /^[0-9a-f]{40}$/, 'Expected a recorded Git revision in the source archive');
  const vcs = JSON.parse(readFileSync(join(destination, archiveRoot, '.cargo_vcs_info.json'), 'utf8'));
  assert(!vcs.git.dirty, 'Expected an archive from a clean revision');
  assert.equal(report.sha256, hash(archive), 'Archive changed during extraction');
  writeFileSync(join(destination, 'source-audit.json'), JSON.stringify(report, null, 2) + '\n');
  return {destination, archiveRoot, report};
}

function main([bundle, prepared, output, backend, ...rest]) {
  assert(output && !rest.length, 'Usage: node check-public-api.mjs (BUNDLE_DIRECTORY PREPARED_DIRECTORY | --stock ARCHIVE) NEW_OUTPUT [wayland|x11]');
  const flags = publicFeatures(process.platform, backend);
  const stock = bundle === '--stock';
  const kit = stock ? null : realpathSync(bundle);
  const {destination, sources, archiveRoot, report} = stock ? stockPaths(prepared, output) : stagePaths(prepared, output);
  if (!stock) mkdirSync(destination);
  const {consumer, pkg} = stageFixture(root, 'consumer', destination, archiveRoot);
  const options = {cwd: consumer, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit']};
  const target = execFileSync('rustc', ['-vV'], options).match(/^host: (.+)$/m)[1].trim();
  const manifest = join(consumer, 'Cargo.toml');
  const config = stock ? [] : ['--config', join(sources, 'cargo-overlay.toml')];
  let graph, source;
  if (stock) {
    const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--offline', '--format-version', '1',
      '--filter-platform', target, ...flags], options));
    graph = stockGraph(metadata, pkg, join(destination, archiveRoot, 'Cargo.toml'), target);
    source = {archiveSha256: report.sha256, auditSha256: hash(join(destination, 'source-audit.json'))};
  } else {
    execFileSync('cargo', ['fetch', '--offline', '--target', target, ...config], options);
    graph = JSON.parse(execFileSync(process.execPath, [join(kit, 'tools/native-semantics/workspace.mjs'),
      'verify', sources, manifest, '--package', pkg.name, '--target', target, ...flags], options));
    verifyPublicGraph(graph, pkg.name, target);
    source = {bundleManifestSha256: hash(join(kit, 'bundle.json'))};
  }
  const selection = selectExecutable(pkg, {kind: 'example', name: 'public-api'});
  const targetDir = join(destination, 'target');
  const build = execFileSync('cargo', ['build', '--locked', '--offline', ...config, ...flags, '--target', target,
    '--example', selection.name, '--target-dir', targetDir, '--message-format=json-render-diagnostics'], options);
  const binary = cargoExecutable(build, pkg, selection, targetDir);
  if (stock) checkStockArtifacts(build, graph.required);
  const log = execFileSync(binary, ['--offscreen'], options);
  writeFileSync(join(destination, 'pages.log'), log);
  const {tasks} = JSON.parse(readFileSync(join(root, 'project/schedule.json'), 'utf8'));
  checkPublicPages(tasks, log);
  const receipt = {mode: 'offscreen', backend: backend ?? 'winit', graph, flags, ...source,
    lockSha256: hash(join(consumer, 'Cargo.lock')),
    binarySha256: hash(binary), pagesSha256: hash(join(destination, 'pages.log'))};
  writeFileSync(join(destination, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  process.stdout.write(log);
}

if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2));
}
