// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {publicFeatures, stagePaths, verifyPublicGraph} from './check-public-api.mjs';
import {verifyBuild, verifyLaunch} from './launch-public-api.mjs';

const tasks = [{id: 'items', controls: ['ListView', 'Collection']}];
const pages = 'fixture: items page rendered with 1 component instances\n' +
  'fixture: all 1 component instances mounted and Collection data verified\n';
const renderer = 'Slint: Build config: debug; Backend: software';
const frame = 'average frames per second: 30';

test('launch checks the exact locally built binary, manifest, lock and page log before execution', t => {
  const dir = mkdtempSync(join(tmpdir(), 'launch-public-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const target = 'x86_64-unknown-linux-gnu';
  const name = 'chrovelleaf-consumer';
  const edges = ['runtime', 'build'].map(kind => ({package: name, dependency: 'chrovelleaf', kind}));
  const receipt = {mode: 'offscreen', backend: 'wayland', flags: publicFeatures('linux', 'wayland'),
    graph: {package: name, target, edges}};
  const bin = join(dir, 'target', target, 'debug', 'examples');
  mkdirSync(bin, {recursive: true});
  mkdirSync(join(dir, 'fixture'));
  const files = [
    [join(dir, 'bundle.json'), 'bundleManifestSha256', '{"sourceRevision":"test"}'],
    [join(dir, 'fixture', 'Cargo.lock'), 'lockSha256', 'locked'],
    [join(dir, 'pages.log'), 'pagesSha256', pages],
    [join(bin, 'public-api'), 'binarySha256', 'binary'],
  ];
  for (const [path, key, contents] of files) {
    writeFileSync(path, contents);
    receipt[key] = createHash('sha256').update(contents).digest('hex');
  }
  writeFileSync(join(dir, 'receipt.json'), JSON.stringify(receipt));
  const check = (backend = 'wayland') => verifyBuild(dir, dir, 'linux', target, backend, tasks);
  assert.equal(check().binary, join(bin, 'public-api'));
  assert.throws(() => check('x11'));
  for (const [path, , contents] of files) {
    writeFileSync(path, contents + ' altered');
    assert.throws(() => check(), /Changed|Different/);
    writeFileSync(path, contents);
  }
});

test('native runs need all pages, a visible window, positive software frames and exit zero', () => {
  const win = {title: 'Chrovelleaf public consumer', visible: true, exitCode: 0};
  const log = pages + renderer + '\n' + frame;
  const check = (change, text = log) => verifyLaunch(tasks, undefined, 'abc', {...win, ...change}, text);
  check({});
  for (const change of [{visible: false}, {exitCode: 1}, {title: 'Other'}]) assert.throws(() => check(change));
  for (const text of [log.slice(pages.length), log.replace('software', 'skia'), log.replace('30', '0')]) {
    assert.throws(() => check({}, text));
  }
});

test('WSLg launch binds the traced process, protocol and completed frame to the offline build', () => {
  for (const protocol of ['wayland', 'x11']) {
    const wayland = protocol === 'wayland';
    const window = wayland ? 'committed wl_shm buffer wl_buffer#1; compositor frame callback wl_callback#2 done'
      : '0x101 _NET_WM_PID=100 Map State: IsViewable';
    const evidence = {renderer, frame, window};
    const completion = {mode: 'require-exit', verified_exit_code: 0};
    const obs = {protocol, server: wayland ? 'WSLg' : 'WSLg XWayland', executable: {sha256: 'abc'}, evidence, completion};
    const check = change => verifyLaunch(tasks, protocol, 'abc', {...obs, ...change}, pages);
    check({});
    for (const change of [{protocol: 'wrong'}, {server: 'private'}, {executable: {sha256: 'def'}},
      {completion: {...completion, mode: 'frame-only'}}, {completion: {...completion, verified_exit_code: 7}},
      {evidence: {...evidence, frame: 'average frames per second: 0'}},
      {evidence: {...evidence, window: wayland ? 'committed wl_shm buffer wl_buffer#1' : 'Map State: IsUnmapped'}}]) {
      assert.throws(() => check(change));
    }
  }
});

test('the public example exercises both dependency paths and selects one Linux backend', () => {
  const features = 'public-api,native-preferences';
  assert.deepEqual(publicFeatures('win32'), ['--features', features]);
  for (const backend of ['wayland', 'x11']) {
    assert.deepEqual(publicFeatures('linux', backend), ['--no-default-features', '--features', features + ',' + backend]);
    assert.throws(() => publicFeatures('win32', backend));
  }
  for (const backend of [undefined, 'x11,wayland', 'winit']) assert.throws(() => publicFeatures('linux', backend));
  assert.throws(() => publicFeatures('darwin'));
});

test('a build-only import and a runtime edge from a sibling cannot pass the extended check', () => {
  const name = 'chrovelleaf-consumer';
  const target = 'x86_64-pc-windows-msvc';
  const edges = ['build', 'runtime'].map(kind => ({package: name, dependency: 'chrovelleaf', kind}));
  const graph = {package: name, target, edges};
  verifyPublicGraph(graph, name, target);
  for (const edge of edges) {
    assert.throws(() => verifyPublicGraph({...graph, edges: [edge]}, name, target), /Missing/);
  }
  assert.throws(() => verifyPublicGraph({...graph, edges: [edges[0], {...edges[1], package: 'sibling'}]}, name, target), /runtime/);
  assert.throws(() => verifyPublicGraph(graph, name, 'x86_64-unknown-linux-gnu'));
});

test('a linked parent keeps the configured overlay path and resolves the staged dependency', t => {
  const root = mkdtempSync(join(tmpdir(), 'public-api-path-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const original = join(root, 'real directory');
  const link = join(root, 'link');
  mkdirSync(join(original, 'prepared', 'chrovelleaf-0.1.0'), {recursive: true});
  symlinkSync(original, link, process.platform === 'win32' ? 'junction' : 'dir');
  const prepared = join(link, 'prepared');
  assert.deepEqual(stagePaths(prepared, join(link, 'run')), {
    sources: prepared, destination: join(realpathSync(original), 'run'), archiveRoot: '../prepared/chrovelleaf-0.1.0',
  });
});
