// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkPublicPages} from '../distribution/consumer.mjs';
import {isMain} from '../is-main.mjs';
import {publicFeatures, verifyPublicGraph} from './check-public-api.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');

// Accept locally built examples only. A receipt identifies files, it does not authenticate a download.
export function verifyBuild(source, output, platform, target, backend, tasks, stock = false) {
  const flags = publicFeatures(platform, backend);
  const receipt = json(join(output, 'receipt.json'));
  assert.equal(receipt.mode, 'offscreen');
  assert.equal(receipt.backend, backend ?? 'winit');
  assert.deepEqual(receipt.flags, flags);
  verifyPublicGraph(receipt.graph, 'chrovelleaf-consumer', target);
  const name = platform === 'win32' ? 'public-api.exe' : 'public-api';
  const binary = join(output, 'target', target, 'debug', 'examples', name);
  const pages = join(output, 'pages.log');
  let revision;
  if (stock) {
    const audit = join(output, 'source-audit.json');
    assert.equal(hash(audit), receipt.auditSha256, 'Changed archive audit');
    const report = json(audit);
    assert.equal(hash(source), receipt.archiveSha256, 'Different source archive');
    assert.equal(report.sha256, receipt.archiveSha256, 'Archive and audit differ');
    assert.equal(hash(join(output, 'source.crate')), receipt.archiveSha256, 'Changed staged archive');
    revision = report.sourceRevision;
    assert.match(revision, /^[0-9a-f]{40}$/);
  } else {
    const manifest = join(source, 'bundle.json');
    assert.equal(hash(manifest), receipt.bundleManifestSha256, 'Different bundle manifest');
    revision = json(manifest).sourceRevision;
  }
  assert.equal(hash(join(output, 'fixture', 'Cargo.lock')), receipt.lockSha256, 'Changed external lockfile');
  assert.equal(hash(pages), receipt.pagesSha256, 'Changed offscreen results');
  checkPublicPages(tasks, readFileSync(pages, 'utf8'));
  assert.equal(hash(binary), receipt.binarySha256, 'Changed public example');
  return {binary, receipt, revision};
}

// Derive the filename from the traced PID. Never open a path supplied by a receipt.
function traceName(backend, observation) {
  assert.ok(backend === 'wayland' || backend === 'x11', 'Unknown WSLg protocol');
  const pid = observation.client_pid;
  assert.ok(Number.isSafeInteger(pid) && pid > 0, 'Missing WSLg client PID');
  return backend + '.connect.' + pid;
}

export function verifyLaunch(tasks, backend, binarySha256, observation, log, trace) {
  checkPublicPages(tasks, log);
  // The protocol probe reassembles Slint diagnostics split by interleaved Wayland messages.
  const diagnostics = backend ? observation.evidence.renderer + '\n' + observation.evidence.frame : log;
  assert.match(diagnostics, /^Slint: Build config: \w+; Backend: software$/m);
  assert.match(diagnostics, /^average frames per second: [1-9]\d*\b/m);
  if (backend) {
    assert.equal(observation.protocol, backend);
    assert.equal(observation.logs.connection, traceName(backend, observation), 'Wrong client trace');
    assert.equal(observation.logs.client, backend + '.log');
    const connection = observation.evidence.connection;
    const socket = observation.display.connected_socket;
    assert.ok(typeof socket === 'string' && socket.startsWith('/'), 'Expected an absolute display socket');
    assert.match(connection, /^connect\(\d+, \{sa_family=AF_UNIX, sun_path="[^"\r\n]+"\}, \d+\)\s+= 0$/);
    assert.ok(connection.includes('sun_path="' + socket + '"'), 'Wrong display endpoint');
    assert.ok(trace.split(/\r?\n/).includes(connection), 'Missing successful connection in the client trace');
    assert.equal(observation.server, backend === 'wayland' ? 'WSLg' : 'WSLg XWayland');
    assert.equal(observation.executable.sha256, binarySha256);
    assert.equal(observation.completion.mode, 'require-exit');
    assert.equal(observation.completion.verified_exit_code, 0);
    if (backend === 'wayland') {
      assert.match(observation.evidence.window, /committed wl_shm buffer .*; compositor frame callback .* done/);
    } else {
      const view = /^0x[\da-f]+ _NET_WM_PID=(\d+) Map State: IsViewable$/i.exec(observation.evidence.window);
      assert.equal(view?.[1], String(observation.client_pid), 'Expected a viewable window owned by the X11 client');
    }
  } else {
    assert(Number.isSafeInteger(observation.processId) && observation.processId > 0, 'Missing Windows process ID');
    assert(Number.isFinite(Date.parse(observation.startedUtc)), 'Missing Windows process start time');
    assert.equal(observation.windowOwner, observation.processId, 'Wrong Windows window owner');
    assert.equal(observation.executableSha256, binarySha256, 'Wrong Windows process image');
    assert.equal(observation.title, 'Chrovelleaf public consumer');
    assert.equal(observation.visible, true);
    assert.equal(observation.exitCode, 0);
  }
}

// Use the same validation for a new window and a replay of the saved raw observations.
export function launchRecord(tasks, backend, receipt, revision, destination) {
  const observation = json(join(destination, backend ? backend + '.receipt.json' : 'window.json'));
  const log = backend ? readFileSync(join(destination, backend + '.log'), 'utf8')
    : ['stdout.log', 'stderr.log'].map(file => readFileSync(join(destination, file), 'utf8')).join('\n');
  const trace = backend ? readFileSync(join(destination, traceName(backend, observation)), 'utf8') : undefined;
  verifyLaunch(tasks, backend, receipt.binarySha256, observation, log, trace);
  const sha = text => createHash('sha256').update(text).digest('hex');
  const record = {revision, build: receipt, observation, logSha256: sha(log)};
  if (backend) record.traceSha256 = sha(trace);
  return record;
}

export function replayLaunch(tasks, backend, receipt, revision, destination) {
  const saved = json(join(destination, 'native.json'));
  const expected = launchRecord(tasks, backend, receipt, revision, destination);
  assert.deepEqual(saved, expected, 'Saved launch differs from the local build or its raw observations');
}

function main(args) {
  const replay = args[0] === '--replay';
  if (replay) args = args.slice(1);
  const stock = args[0] === '--stock';
  const [source, output, logs, backend, ...extra] = stock ? args.slice(1) : args;
  assert(logs && !extra.length, 'Usage: node launch-public-api.mjs [--replay] (BUNDLE_DIRECTORY | --stock ARCHIVE) BUILD_OUTPUT LOGS [wayland|x11]');
  const target = execFileSync('rustc', ['-vV'], {encoding: 'utf8'}).match(/^host: (.+)$/m)[1].trim();
  const {tasks} = json(join(root, 'project/schedule.json'));
  const {binary, receipt, revision} = verifyBuild(source, realpathSync(output), process.platform, target, backend, tasks, stock);
  const destination = resolve(logs);
  if (replay) {
    replayLaunch(tasks, backend, receipt, revision, destination);
    console.log('Verified the saved ' + receipt.backend + ' launch at ' + revision);
    return;
  }
  if (backend) {
    execFileSync('python3', ['-B', join(root, 'tools/linux/smoke.py'), '--timeout', '45',
      '--require-exit', '--require-live-frame', '--logs', destination, backend, '--', binary], {stdio: 'inherit'});
  } else {
    mkdirSync(destination);
    const script = join(root, 'tools/native-semantics/observe-public-window.ps1');
    const result = execFileSync('pwsh', ['-NoProfile', '-File', script, binary, destination]);
    writeFileSync(join(destination, 'window.json'), result, {flag: 'wx'});
  }
  assert.equal(hash(binary), receipt.binarySha256, 'Example changed during the run');
  const result = launchRecord(tasks, backend, receipt, revision, destination);
  writeFileSync(join(destination, 'native.json'), JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
  console.log('Verified the native public example on ' + receipt.backend + ' at ' + revision);
}

if (isMain(import.meta)) main(process.argv.slice(2));
