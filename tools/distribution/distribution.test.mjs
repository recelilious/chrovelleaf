import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { cargoExecutable, parseConsumerOptions, selectExecutable } from './consumer.mjs';
import { checkMembers } from './inventory.mjs';
import { relocateManifest } from './manifest.mjs';

test('existing switches still select the same fixture, launch mode and arguments', () => {
  assert.equal(parseConsumerOptions([]).fixture, 'consumer');
  assert.equal(parseConsumerOptions(['--artwork', '--run']).launch, true);
  const preferences = parseConsumerOptions(['--preferences']);
  assert.equal(preferences.fixture, 'consumer');
  assert.deepEqual(preferences.target, {kind: 'example', name: 'native-preferences'});
  assert.equal(preferences.features, 'native-preferences');
  assert.deepEqual(preferences.fixtureArgs, ['--smoke']);
  assert.equal(preferences.launch, true);
  assert.throws(() => parseConsumerOptions(['--preferences', '--run']), /Select one verification mode/);
  assert.equal(parseConsumerOptions(['--artwork', '--wslg'], 'linux').fixture, 'artwork');
  for (const mode of ['--button', '--button-trace', '--button-matrix']) {
    const options = parseConsumerOptions([mode]);
    assert.equal(options.launch, true);
    assert.equal(options.fixture, 'consumer');
    assert.deepEqual(options.fixtureArgs, [mode]);
  }
  assert.equal(parseConsumerOptions(['--wslg', '--button-wslg-output', 'captures'], 'linux').buttonOutput, 'captures');
  const servers = parseConsumerOptions(['--linux-servers', 'captures', '--divider-reference', 'reference'], 'linux');
  assert.equal(servers.fixture, 'consumer');
  assert.equal(servers.linuxServers, 'captures');
  assert.equal(servers.dividerReference, 'reference');
  assert.throws(() => parseConsumerOptions(['--linux-servers', 'captures'], 'linux'), /requires --divider-reference/);
  assert.throws(() => parseConsumerOptions(['--linux-servers', 'a', '--divider-reference', 'b', '--artwork'], 'linux'),
    /exercises the Divider consumer and matrix/);
  assert.throws(() => parseConsumerOptions(['--artwork', '--button-trace']), /Select one example/);
  assert.throws(() => parseConsumerOptions(['--button-wslg-output', 'captures']), /requires --wslg/);
});

test('generic selection passes fixture arguments verbatim and identifies the saved archive', () => {
  const options = parseConsumerOptions(['--archive', 'retained.crate', '--fixture', 'other',
    '--example', 'probe', '--run', '--', '--profile', 'fine dark']);
  assert.equal(options.archive, 'retained.crate');
  assert.equal(options.fixture, 'other');
  assert.deepEqual(options.target, {kind: 'example', name: 'probe'});
  assert.deepEqual(options.fixtureArgs, ['--profile', 'fine dark']);
  assert.equal(parseConsumerOptions(['--indicators']).fixture, 'indicators');
  assert.equal(parseConsumerOptions(['--content']).fixture, 'content-consumer');
  assert.throws(() => parseConsumerOptions(['--bin', 'first', '--example', 'probe']), /one Cargo executable/);
  assert.throws(() => parseConsumerOptions(['--audit', '--run']), /one verification mode/);
  assert.throws(() => parseConsumerOptions(['--', '--profile', 'dark']), /build or run mode/);
});

const pkg = {
  name: 'custom-fixture', id: 'staged-custom-fixture', targets: [
    {name: 'first', kind: ['bin']}, {name: 'application', kind: ['bin']},
    {name: 'probe', kind: ['example']},
  ],
};

test('Cargo metadata selects sole or default binaries and explicit targets', () => {
  assert.throws(() => selectExecutable(pkg), /explicit --bin or --example/);
  assert.deepEqual(selectExecutable({...pkg, default_run: 'application'}), {kind: 'bin', name: 'application'});
  assert.deepEqual(selectExecutable({...pkg, targets: [pkg.targets[1], pkg.targets[2]]}),
    {kind: 'bin', name: 'application'});
  const example = {kind: 'example', name: 'probe'};
  assert.deepEqual(selectExecutable(pkg, example), example);
  assert.throws(() => selectExecutable(pkg, {kind: 'bin', name: 'probe'}), /no bin target/);
});

test('only the selected artifact in this invocation can be launched', () => {
  const target = resolve('run-a/client-target/default');
  const otherTarget = resolve('run-b/client-target/default');
  const executable = resolve(target, 'actual-dir', process.platform === 'win32' ? 'application.exe' : 'application');
  const selection = {kind: 'bin', name: 'application'};
  const artifact = {reason: 'compiler-artifact', package_id: pkg.id, executable, target: pkg.targets[1]};
  const lines = [artifact, {...artifact, package_id: 'dependency', executable: 'ignored'}]
    .map(entry => JSON.stringify(entry)).join('\n');
  assert.equal(cargoExecutable(lines, pkg, selection, target), executable);
  assert.throws(() => cargoExecutable(lines, pkg, selection, otherTarget), /isolated executable/);
  assert.throws(() => cargoExecutable(JSON.stringify({...artifact, target: pkg.targets[2]}),
    pkg, selection, target), /isolated executable/);
});

test('archive membership rejects missing license text and extra or duplicate files', () => {
  const entries = {'LICENSE': {}, 'ui/module.slint': {}, '.cargo_vcs_info.json': {optional: true}};
  assert.doesNotThrow(() => checkMembers(entries, ['LICENSE', 'ui/module.slint']));
  assert.throws(() => checkMembers(entries, ['ui/module.slint']), /Missing from crate archive: LICENSE/);
  assert.throws(() => checkMembers(entries, ['LICENSE', 'ui/module.slint', 'ui/unreviewed.slint']), /Unexpected/);
  assert.throws(() => checkMembers(entries, ['LICENSE', 'ui/module.slint', 'LICENSE']), /duplicate/);
});

test('relocation edits only matching dependency path literals across Cargo tables', () => {
  const source = [
    'build-dependencies.leaf.path = "../.."',
    '[dependencies]',
    '"leaf" = { features = ["theme"], path = "../../.", package = "chrovelleaf", default-features = false }',
    'other = { path = "../.." }',
    "leaf-local = { package = 'chrovelleaf', path = './local-copy' }",
    '[dev-dependencies.leaf]',
    "'path' = './../..' # local development",
    "[target.'cfg(unix)'.build-dependencies.leaf]",
    'path = "../.."',
    '[workspace.dependencies.leaf]',
    "path = '../..'",
    '[package.metadata.leaf]',
    'path = "../.."',
    'notes = """',
    '[dependencies.leaf]',
    'path = "../.."',
    '"""',
  ].join('\r\n') + '\r\n';
  const pointsToCheckout = path => ['../..', '../../.', './../..'].includes(path);
  const archive = '../chrovelleaf-0.1.0';
  const expected = source
    .replace('build-dependencies.leaf.path = "../.."', 'build-dependencies.leaf.path = "' + archive + '"')
    .replace('path = "../../."', 'path = "' + archive + '"')
    .replace("'path' = './../..'", "'path' = \"" + archive + '"')
    .replace("[target.'cfg(unix)'.build-dependencies.leaf]\r\npath = \"../..\"",
      "[target.'cfg(unix)'.build-dependencies.leaf]\r\npath = \"" + archive + '"')
    .replace("[workspace.dependencies.leaf]\r\npath = '../..'",
      '[workspace.dependencies.leaf]\r\npath = "' + archive + '"');
  assert.equal(relocateManifest(source, new Set(['leaf', 'leaf-local']), pointsToCheckout, archive), expected);
});
