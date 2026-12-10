// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {publicFeatures, stagePaths, verifyPublicGraph} from './check-public-api.mjs';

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
