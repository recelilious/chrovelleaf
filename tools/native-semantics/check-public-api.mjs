// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {cargoExecutable, checkPublicPages, selectExecutable, stageFixture} from '../distribution/consumer.mjs';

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
  const library = realpathSync(join(sources, 'chrovelleaf-0.1.0'));
  const path = relative(destination, library);
  assert(!isAbsolute(path), 'Place the output on the same drive as the prepared sources');
  return {destination, sources, archiveRoot: path.split(sep).join('/')};
}

function main([bundle, prepared, output, backend, ...rest]) {
  assert(output && !rest.length, 'Usage: node check-public-api.mjs BUNDLE_DIRECTORY PREPARED_DIRECTORY NEW_OUTPUT [wayland|x11]');
  const flags = publicFeatures(process.platform, backend);
  const kit = realpathSync(bundle);
  const {destination, sources, archiveRoot} = stagePaths(prepared, output);
  mkdirSync(destination);
  const {consumer, pkg} = stageFixture(root, 'consumer', destination, archiveRoot);
  const options = {cwd: consumer, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit']};
  const target = execFileSync('rustc', ['-vV'], options).match(/^host: (.+)$/m)[1].trim();
  const manifest = join(consumer, 'Cargo.toml');
  const config = ['--config', join(sources, 'cargo-overlay.toml')];
  execFileSync('cargo', ['fetch', '--offline', '--target', target, ...config], options);
  const graph = JSON.parse(execFileSync(process.execPath, [join(kit, 'tools/native-semantics/workspace.mjs'),
    'verify', sources, manifest, '--package', pkg.name, '--target', target, ...flags], options));
  verifyPublicGraph(graph, pkg.name, target);
  const selection = selectExecutable(pkg, {kind: 'example', name: 'public-api'});
  const targetDir = join(destination, 'target');
  const build = execFileSync('cargo', ['build', '--locked', '--offline', ...config, ...flags, '--target', target,
    '--example', selection.name, '--target-dir', targetDir, '--message-format=json-render-diagnostics'], options);
  const binary = cargoExecutable(build, pkg, selection, targetDir);
  const log = execFileSync(binary, ['--offscreen'], options);
  writeFileSync(join(destination, 'pages.log'), log);
  const {tasks} = JSON.parse(readFileSync(join(root, 'project/schedule.json'), 'utf8'));
  checkPublicPages(tasks, log);
  const receipt = {mode: 'offscreen', backend: backend ?? 'winit', graph, flags,
    bundleManifestSha256: hash(join(kit, 'bundle.json')), lockSha256: hash(join(consumer, 'Cargo.lock')),
    binarySha256: hash(binary), pagesSha256: hash(join(destination, 'pages.log'))};
  writeFileSync(join(destination, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  process.stdout.write(log);
}

if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2));
}
