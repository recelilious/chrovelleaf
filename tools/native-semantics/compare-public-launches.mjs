// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {isMain} from '../is-main.mjs';
import {publicFeatures, verifyPublicGraph} from './check-public-api.mjs';
import {replayLaunch} from './launch-public-api.mjs';

const json = path => JSON.parse(readFileSync(path, 'utf8'));
const digest = /^[0-9a-f]{64}$/;
const clients = ['winit', 'wayland', 'x11'];

// Compare already verified builds. A log directory alone cannot prove which
// source files were on the build host. Replay there first with --replay.
export function compareBuilds(records) {
  const processes = new Set();
  const builds = new Map();
  let common;
  for (const {revision, build, observation} of records) {
    const {backend, graph, flags, archiveSha256, bundleManifestSha256, lockSha256, pagesSha256} = build;
    assert.ok(clients.includes(backend), 'Unknown public client');
    assert.equal(build.mode, 'offscreen');
    const windows = backend === 'winit';
    assert.deepEqual(flags, publicFeatures(windows ? 'win32' : 'linux', windows ? undefined : backend));
    assert.match(graph.target, windows ? /-windows-/ : /-linux-/);
    verifyPublicGraph(graph, 'chrovelleaf-consumer', graph.target);
    assert.match(revision, /^[0-9a-f]{40}$/);
    assert.notEqual(archiveSha256 === undefined, bundleManifestSha256 === undefined, 'Expected one source profile');
    const source = archiveSha256 === undefined ? bundleManifestSha256 : archiveSha256;
    for (const hash of [source, lockSha256, pagesSha256, build.binarySha256]) assert.match(hash, digest);
    const profile = archiveSha256 ? 'stock' : 'bundle';
    const shared = {revision, profile, source, lockSha256, pagesSha256};
    common ??= shared;
    assert.deepEqual(shared, common, 'Different revision, profile, lockfile or pages');

    const pid = windows ? observation.processId : observation.client_pid;
    const time = Date.parse(windows ? observation.startedUtc : observation.completed_at_utc);
    assert.ok(Number.isSafeInteger(pid) && pid > 0 && Number.isFinite(time), 'Invalid process record');
    const identity = [windows ? 'windows' : 'linux', pid, time].join('/');
    assert.ok(!processes.has(identity), 'Duplicate process record');
    processes.add(identity);
    if (builds.has(backend)) assert.deepEqual(build, builds.get(backend), 'Different build for repeated client');
    builds.set(backend, build);
  }
  for (const name of clients) assert.ok(builds.has(name), 'Missing client ' + name);
  assert.equal(builds.get('wayland').graph.target, builds.get('x11').graph.target, 'Different Linux targets');
  const binaries = new Set([...builds.values()].map(build => build.binarySha256));
  assert.equal(binaries.size, clients.length, 'Expected separate client binaries');
  return {...common, binaries: binaries.size, launches: processes.size};
}

export function compareDirectories(tasks, directories) {
  const records = directories.map(directory => {
    const record = json(join(directory, 'native.json'));
    const {build, revision} = record;
    assert.ok(clients.includes(build.backend), 'Unknown public client');
    replayLaunch(tasks, build.backend === 'winit' ? undefined : build.backend, build, revision, directory);
    return record;
  });
  return compareBuilds(records);
}

if (isMain(import.meta)) {
  const directories = process.argv.slice(2);
  assert.ok(directories.length >= 3, 'Usage: node compare-public-launches.mjs WINDOWS_LOG WAYLAND_LOG X11_LOG [REPEAT_LOG...]');
  const {tasks} = json(new URL('../../project/schedule.json', import.meta.url));
  console.log(JSON.stringify(compareDirectories(tasks, directories), null, 2));
}
