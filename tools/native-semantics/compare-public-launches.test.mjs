// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {publicFeatures} from './check-public-api.mjs';
import {compareBuilds} from './compare-public-launches.mjs';

const digest = digit => digit.repeat(64);
const name = 'chrovelleaf-consumer';
function record(backend, pid) {
  const win = backend === 'winit';
  const target = win ? 'x86_64-pc-windows-msvc' : 'x86_64-unknown-linux-gnu';
  const flags = publicFeatures(win ? 'win32' : 'linux', win ? undefined : backend);
  const edges = ['build', 'runtime'].map(kind => ({package: name, dependency: 'chrovelleaf', kind}));
  const graph = {package: name, target, edges};
  const binarySha256 = digest({winit: '1', wayland: '2', x11: '3'}[backend]);
  const build = {backend, mode: 'offscreen', flags, graph, binarySha256,
    archiveSha256: digest('a'), lockSha256: digest('b'), pagesSha256: digest('c')};
  const time = '2026-12-10T10:00:00Z';
  const observation = win ? {processId: pid, startedUtc: time} : {client_pid: pid, completed_at_utc: time};
  return {revision: 'a'.repeat(40), build, observation};
}
const clients = () => [record('winit', 1), record('wayland', 1), record('x11', 2)];

test('compare separate builds of one stock or extended source in any order', () => {
  const runs = clients().reverse();
  assert.equal(compareBuilds(runs).profile, 'stock');
  runs.push(record('winit', 2));
  for (const {build} of runs) {
    delete build.archiveSha256;
    build.bundleManifestSha256 = digest('e');
  }
  const result = compareBuilds(runs);
  assert.equal(result.profile, 'bundle');
  assert.equal(result.launches, 4);
  assert.equal(result.binaries, 3);
  runs[0].build.bundleManifestSha256 = digest('f');
  assert.throws(() => compareBuilds(runs), /Different revision/);
});

test('reject mixed sources, dependency graphs, locks, pages and client identities', () => {
  for (const change of [
    r => { r.revision = 'f'.repeat(40); },
    r => { r.build.archiveSha256 = digest('f'); },
    r => { r.build.bundleManifestSha256 = digest('f'); },
    r => { delete r.build.archiveSha256; },
    r => { r.build.pagesSha256 = digest('f'); },
    r => { r.build.lockSha256 = digest('f'); },
    r => { r.build.flags = publicFeatures('linux', 'x11'); },
    r => { r.build.graph.edges.pop(); },
    r => { r.build.graph.target = 'aarch64-unknown-linux-gnu'; },
    r => { r.build.binarySha256 = digest('3'); },
    r => { r.observation.completed_at_utc = 'unknown'; },
    r => { r.observation.client_pid = 2; },
  ]) {
    const runs = clients();
    change(runs[1]);
    assert.throws(() => compareBuilds(runs), assert.AssertionError);
  }
});

test('require every client, separate processes and unchanged builds for repeats', () => {
  const runs = clients();
  for (const missing of runs) {
    assert.throws(() => compareBuilds(runs.filter(r => r !== missing)), /Missing client/);
  }
  assert.throws(() => compareBuilds([...runs, structuredClone(runs[0])]), /Duplicate process/);
  const repeat = record('winit', 2);
  repeat.build.binarySha256 = digest('5');
  assert.throws(() => compareBuilds([...runs, repeat]), /Different build/);
});
