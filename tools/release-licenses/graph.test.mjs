import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { compiledPackages } from './graph.mjs';

const target = 'test-apple-darwin';
const root = resolve('example-proof');
const edge = (pkg, ...kinds) => ({pkg, dep_kinds: kinds.map(kind => ({kind}))});
const artifact = (id, kind, output) => ({
  reason: 'compiler-artifact', package_id: id, target: {kind: [kind]},
  filenames: [join(root, output, 'debug', id)],
});

test('classifies host artifacts separately from target and example dependencies', () => {
  const deps = {
    app: [edge('shared', null, 'build'), edge('macros', null), edge('helper', 'dev')],
    shared: [edge('screen', null), edge('optional', null)],
    helper: [edge('example-only', null)],
    macros: [edge('parser', null)],
    parser: [], screen: [], optional: [], 'example-only': [],
  };
  const metadata = {
    workspace_root: join(root, 'sources', 'fixture'),
    resolve: {root: 'app', nodes: Object.entries(deps).map(([id, deps]) => ({id, deps}))},
    packages: Object.keys(deps).map(id => ({id})),
  };
  const messages = [
    artifact('app', 'example', join('target', target)),
    artifact('app', 'custom-build', 'build'),
    artifact('shared', 'lib', 'build'),
    artifact('shared', 'lib', join('build', target)),
    artifact('macros', 'proc-macro', 'build'),
    artifact('parser', 'lib', 'build'),
    artifact('helper', 'lib', join('build', target)),
    artifact('example-only', 'lib', join('build', target)),
    artifact('screen', 'lib', join('build', target)),
  ];
  const roles = (events, targetKind) => Object.fromEntries(compiledPackages(metadata, events, targetKind, target)
    .map(({pkg, roles}) => [pkg.id, roles]));
  assert.deepEqual(roles(messages, 'example'), {
    app: ['application', 'build'], shared: ['build', 'runtime'], macros: ['build'], parser: ['build'],
    helper: ['example-dev'], 'example-only': ['example-dev'], screen: ['runtime'],
  });
  assert.deepEqual(roles(messages.filter(event => !['helper', 'example-only'].includes(event.package_id)), 'bin'), {
    app: ['application', 'build'], shared: ['build', 'runtime'], macros: ['build'], parser: ['build'], screen: ['runtime'],
  });
});
