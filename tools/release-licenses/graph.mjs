import assert from 'node:assert/strict';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

export function compiledPackages(metadata, messages, targetKind, target, outputRoots =
  ['build', 'target'].map(directory => join(resolve(metadata.workspace_root, '../..'), directory))) {
  const artifacts = new Map();
  for (const event of messages) {
    if (event.reason !== 'compiler-artifact') continue;
    const summary = artifacts.get(event.package_id) ?? {kinds: new Set(), host: false, target: false};
    const paths = event.filenames.flatMap(path => outputRoots.map(root => relative(root, path)))
      .map(path => path.split(sep)[0]).filter(part => part && part !== '..' && !isAbsolute(part));
    assert(paths.length, 'Cargo artifact is outside the recorded build/output directories.');
    summary.host ||= paths.some(part => part !== target);
    summary.target ||= paths.includes(target);
    for (const kind of event.target.kind) summary.kinds.add(kind);
    artifacts.set(event.package_id, summary);
  }

  const root = metadata.resolve?.root;
  assert(root && artifacts.get(root)?.target, 'Cargo must report a resolved application compiled for the recorded target.');
  const nodes = new Map(metadata.resolve.nodes.map(node => [node.id, node]));
  const roles = new Map();
  const queue = [[root, 'runtime']];
  for (let i = 0; i < queue.length; i++) {
    const [id, phase] = queue[i];
    if (!artifacts.get(id)?.target) continue;
    const assigned = roles.get(id) ?? new Set();
    if (assigned.has(phase)) continue;
    assigned.add(phase);
    roles.set(id, assigned);
    for (const {pkg, dep_kinds} of nodes.get(id).deps) {
      for (const {kind} of dep_kinds) {
        if (kind === null) queue.push([pkg, phase]);
        if (kind === 'dev' && id === root && targetKind === 'example') queue.push([pkg, 'example-dev']);
      }
    }
  }

  const packages = new Map(metadata.packages.map(pkg => [pkg.id, pkg]));
  return [...artifacts].map(([id, {kinds, host}]) => {
    const pkg = packages.get(id);
    assert(pkg, 'A compiled package is absent from the locked Cargo metadata.');
    const observed = roles.get(id) ?? new Set();
    if (host || kinds.has('custom-build') || kinds.has('proc-macro')) observed.add('build');
    if (id === root) {
      observed.delete('runtime');
      observed.add('application');
    }
    if (!observed.size) observed.add('unclassified');
    return {pkg, roles: [...observed].sort(), targetKinds: [...kinds].sort()};
  });
}

export function menuRuntimeNoticeKeys(metadata, compiled) {
  const nodes = new Map(metadata.resolve.nodes.map(node => [node.id, node]));
  const packages = new Map(metadata.packages.map(pkg => [pkg.id, pkg]));
  const runtime = new Set(compiled.filter(p => p.roles.includes('runtime')).map(p => p.key));
  const library = metadata.packages.find(p => p.name === 'chrovelleaf');
  assert.ok(library, 'The resolved graph is missing Chrovelleaf');
  const reachable = new Set([library.id]);
  const keys = [];
  for (const id of reachable) {
    for (const dep of nodes.get(id).deps) {
      if (dep.dep_kinds.some(kind => kind.kind === null)) reachable.add(dep.pkg);
    }
    const pkg = packages.get(id);
    const key = pkg.name + '@' + pkg.version + ':' + (pkg.source ?? 'chrovelleaf-archive');
    if (runtime.has(key)) keys.push(key);
  }
  return keys;
}
