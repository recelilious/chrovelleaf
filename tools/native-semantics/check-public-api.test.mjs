// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {checkStockArtifacts, publicFeatures, stagePaths, stockGraph, verifyPublicGraph} from './check-public-api.mjs';
import {launchRecord, replayLaunch, verifyBuild, verifyLaunch} from './launch-public-api.mjs';

const tasks = [{id: 'items', controls: ['ListView', 'Collection']}];
const pages = 'fixture: items page rendered with 1 component instances\n' +
  'fixture: all 1 component instances mounted and Collection data verified\n';
const renderer = 'Slint: Build config: debug; Backend: software';
const frame = 'average frames per second: 30';

test('stock imports use the extracted library twice and compile unpatched registry Slint', () => {
  const pkg = {name: 'chrovelleaf-consumer', id: 'app'};
  const library = {name: 'chrovelleaf', id: 'crate', source: null, manifest_path: import.meta.filename};
  const deps = [{pkg: library.id, dep_kinds: [{kind: null}, {kind: 'build'}]}];
  const slint = ['slint', 'slint-build', 'i-slint-compiler', 'i-slint-core', 'i-slint-backend-winit'].map(name =>
    ({id: 'registry+' + name, name, version: '1.19.1', source: 'registry+https://github.com/rust-lang/crates.io-index'}));
  const metadata = {packages: [pkg, library, ...slint], resolve: {root: pkg.id, nodes: [{id: pkg.id, deps}]}};
  const check = (data = metadata, manifest = import.meta.filename) => stockGraph(data, pkg, manifest, 'target');
  const {required} = check();
  assert.deepEqual(new Set(required), new Set([library.id, ...slint.map(s => s.id)]));
  const messages = required.map(package_id => JSON.stringify({reason: 'compiler-artifact', package_id}));
  checkStockArtifacts(messages.join('\n'), required);
  for (const missing of messages) {
    const log = messages.map(line => line === missing ? line.replace('compiler-artifact', 'compiler-message') : line);
    assert.throws(() => checkStockArtifacts(log.join('\n'), required), /Missing compiled package/);
  }
  assert.throws(() => check(metadata, import.meta.dirname), /Wrong Chrovelleaf/);
  for (const change of [
    m => { m.resolve.root = 'sibling'; },
    m => { m.resolve.nodes[0].deps[0].dep_kinds[0].kind = 'dev'; },
    m => { m.resolve.nodes[0].deps[0].dep_kinds.pop(); },
    m => { m.packages[4].source = null; },
    m => { m.packages[2].version = '1.19.0'; },
    m => { m.packages.push({...library, id: 'other'}); },
  ]) {
    const data = structuredClone(metadata);
    change(data);
    assert.throws(() => check(data));
  }
});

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

  const archive = join(dir, 'candidate.crate');
  const staged = join(dir, 'source.crate');
  const audit = join(dir, 'source-audit.json');
  const sha = text => createHash('sha256').update(text).digest('hex');
  const revision = '1'.repeat(40);
  const body = JSON.stringify({sourceRevision: revision, sha256: sha('archive')});
  delete receipt.bundleManifestSha256;
  receipt.auditSha256 = sha(body);
  receipt.archiveSha256 = sha('archive');
  writeFileSync(join(dir, 'receipt.json'), JSON.stringify(receipt));
  const stock = () => verifyBuild(archive, dir, 'linux', target, 'wayland', tasks, true);
  const sources = [[archive, 'archive'], [staged, 'archive'], [audit, body]];
  for (const [path, text] of sources) writeFileSync(path, text);
  assert.equal(stock().revision, revision);
  assert.throws(() => check(), /Different bundle/);
  for (const [path, text] of sources) {
    writeFileSync(path, text + ' altered');
    assert.throws(stock, /Different|Changed/);
    writeFileSync(path, text);
  }
});

test('native runs need all pages, a visible window, positive software frames and exit zero', () => {
  const win = {title: 'Chrovelleaf public consumer', visible: true, exitCode: 0,
    processId: 2357, windowOwner: 2357, executableSha256: 'abc', startedUtc: '2026-12-01T10:11:12.1234567Z'};
  const log = pages + renderer + '\n' + frame;
  const check = (change, text = log) => verifyLaunch(tasks, undefined, 'abc', {...win, ...change}, text);
  check({});
  for (const change of [{visible: false}, {exitCode: 1}, {title: 'Other'}, {processId: 0}, {startedUtc: 'unknown'},
    {windowOwner: undefined}, {windowOwner: 2358}, {executableSha256: undefined}, {executableSha256: 'def'}]) {
    assert.throws(() => check(change));
  }
  for (const text of [log.slice(pages.length), log.replace('software', 'skia'), log.replace('30', '0')]) {
    assert.throws(() => check({}, text));
  }
});

test('WSLg launch binds the traced process, protocol and completed frame to the offline build', () => {
  for (const protocol of ['wayland', 'x11']) {
    const wayland = protocol === 'wayland';
    const window = wayland ? 'committed wl_shm buffer wl_buffer#1; compositor frame callback wl_callback#2 done'
      : '0x101 _NET_WM_PID=100 Map State: IsViewable';
    const socket = wayland ? '/run/user/1000/wayland-0' : '/tmp/.X11-unix/X0';
    const connection = 'connect(4, {sa_family=AF_UNIX, sun_path="' + socket + '"}, 110) = 0';
    const evidence = {renderer, frame, window, connection};
    const logs = {client: protocol + '.log', connection: protocol + '.connect.100'};
    const completion = {mode: 'require-exit', verified_exit_code: 0};
    const obs = {protocol, server: wayland ? 'WSLg' : 'WSLg XWayland', executable: {sha256: 'abc'},
      client_pid: 100, logs, display: {connected_socket: socket}, evidence, completion};
    const check = (change, trace = connection + '\n') => verifyLaunch(tasks, protocol, 'abc', {...obs, ...change}, pages, trace);
    check({});
    assert.throws(() => check({}, ''), /Missing successful connection/);
    assert.throws(() => check({}, 'prefix ' + connection), /Missing successful connection/);
    const failed = connection.replace('= 0', '= -1 ENOENT');
    assert.throws(() => check({evidence: {...evidence, connection: failed}}, failed));
    if (!wayland) assert.throws(() => check({evidence: {...evidence, window: window.replace('100', '1000')}}));
    for (const change of [{client_pid: undefined}, {client_pid: 0}, {client_pid: 101},
      {logs: {...logs, connection: '../' + logs.connection}}, {display: {connected_socket: '/wrong'}},
      {protocol: 'wrong'}, {server: 'private'}, {executable: {sha256: 'def'}},
      {completion: {...completion, mode: 'frame-only'}}, {completion: {...completion, verified_exit_code: 7}},
      {evidence: {...evidence, frame: 'average frames per second: 0'}},
      {evidence: {...evidence, window: wayland ? 'committed wl_shm buffer wl_buffer#1' : 'Map State: IsUnmapped'}}]) {
      assert.throws(() => check(change));
    }
  }
});

test('saved Windows runs must agree with the raw process, logs, build and revision', t => {
  const dir = mkdtempSync(join(tmpdir(), 'window-replay-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const observation = {title: 'Chrovelleaf public consumer', visible: true, exitCode: 0, processId: 87,
    windowOwner: 87, executableSha256: 'abc', startedUtc: '2026-12-01T10:11:12.1234567Z'};
  const receipt = {binarySha256: 'abc', lockSha256: 'lock'};
  const save = (file, item) => writeFileSync(join(dir, file), JSON.stringify(item));
  save('window.json', observation);
  writeFileSync(join(dir, 'stdout.log'), pages);
  writeFileSync(join(dir, 'stderr.log'), renderer + '\n' + frame);
  const record = launchRecord(tasks, undefined, receipt, 'rev', dir);
  save('native.json', record);
  const check = () => replayLaunch(tasks, undefined, receipt, 'rev', dir);
  check();
  for (const change of [{revision: 'other'}, {build: {...receipt, lockSha256: 'other'}},
    {observation: {...observation, processId: 88, windowOwner: 88}}, {logSha256: 'other'}]) {
    save('native.json', {...record, ...change});
    assert.throws(check, /Saved launch/);
  }
  save('native.json', record);
  save('window.json', {...observation, windowOwner: 88});
  assert.throws(check, /window owner/);
  save('window.json', observation);
  writeFileSync(join(dir, 'stderr.log'), renderer + '\n' + frame + '\nextra');
  assert.throws(check, /Saved launch/);
});

test('replay requires the complete original PID-specific connection trace', t => {
  const dir = mkdtempSync(join(tmpdir(), 'trace-replay-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const connection = 'connect(4, {sa_family=AF_UNIX, sun_path="/tmp/.X11-unix/X0"}, 110) = 0';
  const file = join(dir, 'x11.connect.102');
  const observation = {
    protocol: 'x11', server: 'WSLg XWayland', client_pid: 102, executable: {sha256: 'abc'},
    display: {connected_socket: '/tmp/.X11-unix/X0'}, logs: {client: 'x11.log', connection: 'x11.connect.102'},
    evidence: {window: '0x101 _NET_WM_PID=102 Map State: IsViewable', renderer, frame, connection},
    completion: {mode: 'require-exit', verified_exit_code: 0}
  };
  const receipt = {binarySha256: 'abc'};
  writeFileSync(join(dir, 'x11.receipt.json'), JSON.stringify(observation));
  writeFileSync(join(dir, 'x11.log'), pages);
  writeFileSync(file, connection + '\n');
  const record = launchRecord(tasks, 'x11', receipt, 'rev', dir);
  writeFileSync(join(dir, 'native.json'), JSON.stringify(record));
  const check = () => replayLaunch(tasks, 'x11', receipt, 'rev', dir);
  check();
  writeFileSync(file, connection + '\nother connection\n');
  assert.throws(check, /Saved launch/);
  writeFileSync(file, '');
  assert.throws(check, /Missing successful connection/);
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
  const library = join(original, 'prepared', 'chrovelleaf-0.1.0-beta.2');
  mkdirSync(library, {recursive: true});
  writeFileSync(join(library, 'Cargo.toml'), '[package]\nname = "chrovelleaf"\nversion = "0.1.0-beta.2"\n');
  symlinkSync(original, link, process.platform === 'win32' ? 'junction' : 'dir');
  const prepared = join(link, 'prepared');
  assert.deepEqual(stagePaths(prepared, join(link, 'run')), {
    sources: prepared, destination: join(realpathSync(original), 'run'), archiveRoot: '../prepared/chrovelleaf-0.1.0-beta.2',
  });
});
