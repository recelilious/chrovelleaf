import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { compiledPackages, menuRuntimeNoticeKeys } from './graph.mjs';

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

test('menu notices include shared transitive runtime dependencies and exclude build-only edges', () => {
  const deps = {
    app: [edge('chrovelleaf', null), edge('shared', null), edge('outside', null)],
    chrovelleaf: [edge('collator', null), edge('tool', 'build')],
    collator: [edge('shared', null), edge('proc-macro', null)],
    shared: [], outside: [], tool: [], 'proc-macro': [],
  };
  const packages = Object.keys(deps).map(name => ({id: name, name, version: '1', source: name === 'chrovelleaf' ? null : 'registry'}));
  const metadata = {packages, resolve: {nodes: Object.entries(deps).map(([id, deps]) => ({id, deps}))}};
  const compiled = packages.map(pkg => ({key: pkg.name + '@1:' + (pkg.source ?? 'chrovelleaf-archive'),
    roles: ['tool', 'proc-macro'].includes(pkg.name) ? ['build'] : ['runtime']}));
  assert.deepEqual(menuRuntimeNoticeKeys(metadata, compiled).sort(),
    ['chrovelleaf@1:chrovelleaf-archive', 'collator@1:registry', 'shared@1:registry']);
});
