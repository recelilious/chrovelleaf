import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { stageFixture } from '../distribution/consumer.mjs';
import { sha256 } from '../distribution/inventory.mjs';

const { values } = parseArgs({options: {
  archive: {type: 'string'}, output: {type: 'string'}, profile: {type: 'string'},
  backend: {type: 'string', default: 'winit'}, dumpbin: {type: 'string'}, release: {type: 'boolean'},
  checkout: {type: 'string'}, cache: {type: 'string'},
}});
const tooling = fileURLToPath(new URL('../../', import.meta.url));
const root = resolve(values.checkout ?? tooling);
const profiles = {
  consumer: {fixture: 'consumer', kind: 'bin', name: 'chrovelleaf-consumer'},
  preferences: {fixture: 'consumer', kind: 'example', name: 'native-preferences', feature: 'native-preferences'},
  overlay: {kind: 'bin', name: 'chrovelleaf-native-semantics'},
  'file-dialog': {fixture: 'transfer', kind: 'bin', name: 'chrovelleaf-transfer', feature: 'chooser'},
  'date-locale': {fixture: 'date-locale-consumer', kind: 'bin', name: 'chrovelleaf-date-locale-consumer'},
  'windows-drag-source': {
    fixture: 'transfer', kind: 'bin', name: 'chrovelleaf-transfer', feature: 'windows-drag-source', windowsOnly: true,
  },
  'wayland-file-drop': {
    fixture: 'transfer', kind: 'bin', name: 'chrovelleaf-transfer', feature: 'wayland-file-drop', linuxBackend: 'wayland',
  },
  'wayland-drag-source': {
    fixture: 'transfer', kind: 'bin', name: 'chrovelleaf-transfer', feature: 'wayland-drag-source', linuxBackend: 'wayland',
  },
  'x11-drag-source': {
    fixture: 'transfer', kind: 'bin', name: 'chrovelleaf-transfer', feature: 'x11-drag-source', linuxBackend: 'x11',
  },
  'menu-default': {fixture: 'menu-model-consumer', kind: 'bin', name: 'chrovelleaf-menu-model-consumer', menu: 'localized'},
  'menu-rust-fallback': {fixture: 'menu-model-consumer', kind: 'bin', name: 'chrovelleaf-menu-model-consumer', menu: 'adapter'},
  'menu-build-only': {fixture: 'menu-model-consumer', kind: 'bin', name: 'chrovelleaf-menu-model-consumer', menu: 'build-only'},
};
const profile = profiles[values.profile];
assert(profile && values.archive && values.output && ['winit', 'wayland', 'x11'].includes(values.backend),
  'Usage: node tools/release-licenses/build.mjs --archive FILE --output NEW_DIRECTORY --profile ' + Object.keys(profiles).join('|') + ' [--backend winit|wayland|x11] [--dumpbin FILE] [--release] [--checkout CANDIDATE_CHECKOUT] [--cache DIRECTORY]');
assert(process.platform === 'win32' || process.platform === 'linux', 'Use the Windows or Fedora build host.');
assert(!profile.windowsOnly || process.platform === 'win32', values.profile + ' requires a Windows build host.');
assert(!profile.linuxBackend || (process.platform === 'linux' && values.backend === profile.linuxBackend),
  `${values.profile} requires a Linux build host and --backend ${profile.linuxBackend}.`);
assert(process.platform !== 'win32' || values.backend === 'winit', 'Select winit on Windows.');
assert(!profile.menu || values.backend === 'winit', 'Menu audit profiles select the offscreen backend.');

function run(file, args, cwd = root, env = process.env) {
  return execFileSync(file, args, {cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit']});
}

function registryPins(lock) {
  return new Set(lock.split(/^\[\[package\]\]\r?$/m).slice(1).filter(block =>
    /^source = /m.test(block)).map(block =>
    block.trim().split(/\r?\n/).filter(line => /^(name|version|source|checksum) = /.test(line)).join('\n')));
}

const out = resolve(values.output);
mkdirSync(out);
const archive = join(out, 'candidate.crate');
copyFileSync(resolve(values.archive), archive);
const auditText = run(process.execPath, ['tools/check-consumer-package.mjs', '--audit', '--archive', archive]);
const audit = JSON.parse(auditText);
const checkoutRevision = run('git', ['rev-parse', 'HEAD']).trim();
assert.equal(audit.sourceRevision, checkoutRevision, 'The archive and fixture checkout revisions differ.');
writeFileSync(join(out, 'source-audit.json'), auditText);
const archiveRoot = audit.archive.replace(/\.crate$/, '');
const stage = join(out, 'sources');
let app;
if (values.profile === 'overlay') {
  run(process.execPath, [join(tooling, 'tools/native-semantics/prepare.mjs'), 'extended', archive, stage, root]);
  app = join(stage, 'consumer');
} else {
  mkdirSync(stage);
  run('tar', ['-xf', archive, '-C', stage]);
  app = stageFixture(root, profile.fixture, stage, archiveRoot).consumer;
}

if (profile.menu) {
  const manifest = join(app, 'Cargo.toml');
  const original = readFileSync(manifest, 'utf8');
  const dependency = /^chrovelleaf = \{ path = "[^"]+" \}\r?$/gm;
  const declarations = [...original.matchAll(dependency)];
  assert.equal(declarations.length, 2, 'Expected a runtime and a build helper in the menu model fixture.');
  const disableDefaults = line => line.trimEnd().replace(/ \}$/, ', default-features = false }');
  const runtime = profile.menu === 'localized' ? declarations[0][0]
    : profile.menu === 'adapter' ? disableDefaults(declarations[0][0]) : '';
  let index = 0;
  const inputs = [runtime, disableDefaults(declarations[1][0])];
  const defaults = profile.menu === 'build-only' ? [] : [profile.menu];
  writeFileSync(manifest, original.replace(dependency, () => inputs[index++]) +
    `\n[features]\ndefault = ${JSON.stringify(defaults)}\nadapter = []\nlocalized = ["adapter"]\n`);
  copyFileSync(join(tooling, 'tools/release-licenses/menu-probe.rs'), join(app, 'src/main.rs'));
}

const cargoVersion = run('cargo', ['--version']).trim();
const compiler = run('rustc', ['-vV']).trim();
const target = compiler.match(/^host: (.+)$/m)?.[1].trim();
assert(target, 'rustc did not report a host triple');
const features = [values.backend === 'winit' ? null : values.backend, profile.feature].filter(Boolean);
const featureArgs = [
  ...(values.backend === 'winit' ? [] : ['--no-default-features']),
  ...(features.length ? ['--features', features.join(',')] : []),
];
const metadataArgs = ['metadata', '--format-version', '1', '--filter-platform', target, ...featureArgs];
const lockPath = join(app, 'Cargo.lock');
const original = readFileSync(lockPath);
const cache = resolve(values.cache ?? out);
if (values.cache) {
  mkdirSync(cache, {recursive: true});
  const guard = join(cache, '.release-licenses-build');
  mkdirSync(guard);
  process.once('exit', () => rmdirSync(guard));
}
const targetDir = join(cache, 'target');
const buildDir = join(cache, 'build');
writeFileSync(join(out, 'cargo-output-roots.json'), JSON.stringify([buildDir, targetDir]) + '\n');
const env = {...process.env, CARGO_BUILD_BUILD_DIR: buildDir};
if (values.profile === 'overlay' || profile.menu) {
  // Resolve the staged dependency changes offline, then check that every registry pin was retained from the original lock.
  run('cargo', [...metadataArgs, '--offline'], app, env);
}
const effective = readFileSync(lockPath);
if (values.profile === 'overlay' || profile.menu) {
  const originalPins = registryPins(original.toString('utf8'));
  for (const pin of registryPins(effective.toString('utf8'))) {
    assert(originalPins.has(pin), 'Preparing the fixture changed a registry source pin.');
  }
} else {
  assert(original.equals(effective), 'The fixture lockfile changed.');
}

const metadataText = run('cargo', [...metadataArgs, '--locked', '--offline'], app, env);
writeFileSync(join(out, 'metadata.json'), metadataText);
const buildArgs = ['build', '--locked', '--offline', '--target', target, '--target-dir', targetDir,
  '--message-format=json-render-diagnostics', ...(values.release ? ['--release'] : []), '--' + profile.kind, profile.name, ...featureArgs];
const build = run('cargo', buildArgs, app, env);
writeFileSync(join(out, 'build.jsonl'), build);
const artifacts = build.split(/\r?\n/).filter(line => line.startsWith('{')).map(line => JSON.parse(line));
const exe = artifacts.find(event => event.reason === 'compiler-artifact' &&
  event.target.name === profile.name && event.target.kind.includes(profile.kind) && event.executable)?.executable;
assert(exe, 'Cargo did not report the selected application artifact');
assert(effective.equals(readFileSync(lockPath)), 'The locked build changed Cargo.lock.');
const binary = basename(exe);
copyFileSync(exe, join(out, binary));

const tool = process.platform === 'win32' ? 'dumpbin' : 'readelf';
const imports = process.platform === 'win32'
  ? run(values.dumpbin ?? tool, ['/DEPENDENTS', exe]) : run(tool, ['-d', exe]);
writeFileSync(join(out, 'imports.txt'), imports);
const systemImports = [...new Set([...imports.matchAll(process.platform === 'win32'
  ? /^\s+([\w.-]+\.dll)\s*$/gmi : /\(NEEDED\)[^\r\n]*\[([^\]]+)\]/g)].map(match => match[1]))].sort();
assert(systemImports.length, 'The binary inspection reported no dynamic import names.');

const evidence = {
  profile: values.profile, backend: profile.menu ? 'offscreen' : values.backend, buildProfile: values.release ? 'release' : 'dev',
  target, cargoVersion, compiler,
  archive: {sourceRevision: audit.sourceRevision, sha256: audit.sha256},
  lock: {original: sha256(original), effective: sha256(effective)},
  application: {binary, sha256: sha256(readFileSync(exe)), targetKind: profile.kind},
  dynamicImports: {tool, names: systemImports},
};
writeFileSync(join(out, 'build-evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
console.log('Recorded locked build and dynamic imports for ' + values.profile + ' on ' + target + ' (' + evidence.backend + ').');
