// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {packageIdentity} from '../distribution/package-identity.mjs';

export const format = 'chrovelleaf-extended-source-v1';
export const bundledInterFontLicense = 'licenses/slint/OFL-1.1-RFN.txt';
export const slintNotices = ['Apache-2.0.txt', 'CC-BY-ND-4.0.txt', 'GPL-3.0-only.txt',
  'LicenseRef-Slint-Royalty-free-2.0.md', 'LicenseRef-Slint-Software-3.0.md', 'MIT.txt'];
const commonBundleFiles = [
  'LICENSE', 'README.md', 'source-audit.json',
  ...slintNotices.map(file => `licenses/slint/${file}`), bundledInterFontLicense,
  'tools/native-semantics/workspace.mjs', 'tools/native-semantics/sources.mjs',
  'tools/native-semantics/patches.mjs', 'tools/native-semantics/action-bar-patches.mjs',
  'tools/native-semantics/divider-placement-1.19.1.patch',
  'tools/native-semantics/disclosure-patches.mjs', 'tools/native-semantics/disclosure-focus-patches.mjs',
  'tools/native-semantics/form-validation-patches.mjs', 'tools/native-semantics/listview-atspi-table-patches.mjs',
  'tools/native-semantics/listview-grid-patches.mjs',
  'tools/native-semantics/menu-patches.mjs',
  'tools/native-semantics/modal-patches.mjs', 'tools/native-semantics/numberfield-focus-patches.mjs',
  'tools/native-semantics/tabs-panel-patches.mjs', 'tools/native-semantics/windows-skia-performance.mjs',
  'tools/native-semantics/text-replacement-patches.mjs',
  'tools/native-semantics/windows-uia-performance.mjs', 'tools/native-semantics/windows-winit-performance.mjs',
  'tools/native-semantics/windows-flip.mjs', 'tools/native-semantics/windows-flip.rs',
  'tools/native-semantics/fast-bindings.mjs', 'tools/native-semantics/fast-bindings.rs',
  'tools/native-semantics/fast-paint.mjs', 'tools/native-semantics/fast-paint.test.rs',
  'tools/native-semantics/fast-text.mjs', 'tools/native-semantics/text-cache.rs',
  'tools/native-semantics/paragraph-runs.mjs', 'tools/native-semantics/paragraph-runs.rs',
  'tools/native-semantics/ascii-selector.rs',
  'tools/native-semantics/licenses/LICENSE-APACHE',
  'tools/native-semantics/licenses/LICENSE-MIT', 'tools/native-semantics/licenses/LICENSE.chromium',
  'tools/table-accessibility/patches.mjs', 'tools/overlay-pointer-gate/apply.mjs',
  'tools/overlay-pointer-gate/slint-1.19.1.patch',
  'tools/distribution/package-identity.mjs',
];
export function bundleFiles(version, windowsUnicodePackets) {
  return [packageIdentity(version).archive, ...commonBundleFiles,
    ...(windowsUnicodePackets ? ['licenses/winit/LICENSE', 'tools/windows-unicode-packets/winit-0.30.13.patch'] : []),
  ].sort();
}

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const configFile = 'cargo-overlay.toml';
const appleDesktopTargets = new Set(['aarch64-apple-darwin', 'x86_64-apple-darwin']);

function fileDigests(directory, ignored = []) {
  assert(lstatSync(directory).isDirectory(), 'Expected a plain source directory');
  const files = new Map();
  function visit(base, prefix) {
    for (const entry of readdirSync(base, {withFileTypes: true})) {
      const path = join(base, entry.name);
      const name = prefix + entry.name;
      if (ignored.includes(name)) continue;
      if (entry.isDirectory()) visit(path, name + '/');
      else {
        assert(entry.isFile(), `Expected a regular file at ${name}`);
        files.set(name, digest(readFileSync(path)));
      }
    }
  }
  visit(directory, '');
  return Object.fromEntries([...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

export const treeDigest = directory => digest(JSON.stringify(fileDigests(directory, [configFile])));

export function verifyBundleIdentity(manifest, audit) {
  const identity = packageIdentity(manifest.crateVersion);
  assert.equal(audit.archive, identity.archive, 'Bundle and source audit archive names differ');
  assert.equal(audit.sourceRevision, manifest.sourceRevision, 'Bundle and source audit revisions differ');
  assert(Object.hasOwn(manifest.files, identity.archive) && audit.sha256 === manifest.files[identity.archive],
    'Bundle and source audit archive digests differ');
  return identity;
}

function readBundle(root) {
  const manifestPath = join(root, 'bundle.json');
  assert(lstatSync(manifestPath).isFile(), 'Expected a regular bundle manifest');
  const manifest = readJson(manifestPath);
  assert.equal(manifest.format, format, 'Unsupported extended source bundle format');
  assert(manifest.fastRendering === undefined || manifest.fastRendering === true,
    'Unexpected fastRendering flag');
  assert(manifest.incrementalText === undefined || manifest.incrementalText === true,
    'Unexpected incrementalText flag');
  assert(manifest.dividerPlacement === undefined || manifest.dividerPlacement === true,
    'Unsupported Divider placement selection');
  assert(manifest.windowsUnicodePackets === undefined || manifest.windowsUnicodePackets === true,
    'Unsupported Windows Unicode packet selection');
  assert.deepEqual(Object.keys(manifest.files).sort(), bundleFiles(manifest.crateVersion, manifest.windowsUnicodePackets),
    'Unexpected bundle manifest files');
  assert.deepEqual(fileDigests(root, ['bundle.json']), manifest.files, 'Changed extended bundle files');
  const audit = readJson(join(root, 'source-audit.json'));
  return {...manifest, identity: verifyBundleIdentity(manifest, audit)};
}

function cargoConfig(destination, sources) {
  const paths = sources.map(({name, stem}) => {
    const path = join(destination, 'vendor', stem).replaceAll('\\', '/');
    return `${name} = { path = ${JSON.stringify(path)} }`;
  });
  return ['[patch.crates-io]', ...paths, ''].join('\n');
}

function verifyPrepared(destination, manifest) {
  assert.equal(treeDigest(destination), manifest.preparedSha256, 'Prepared extended sources differ from the bundle');
  const path = join(destination, configFile);
  assert(lstatSync(path).isFile(), 'Expected a regular Cargo overlay config');
  assert.equal(readFileSync(path, 'utf8'), cargoConfig(destination, manifest.sources), 'Changed Cargo overlay link paths');
  return path;
}

async function fetchInputs(directory, sources) {
  mkdirSync(directory, {recursive: true});
  assert(lstatSync(directory).isDirectory(), 'Expected a plain archive cache directory');
  for (const input of sources) {
    const path = join(directory, input.file);
    if (!existsSync(path)) {
      const response = await fetch(input.url, {redirect: 'error', signal: AbortSignal.timeout(60_000)});
      assert(response.ok, `Download failed for ${input.file} (HTTP ${response.status})`);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(digest(bytes), input.sha256, 'Downloaded archive checksum mismatch for ' + input.file);
      const scratch = mkdtempSync(join(directory, '.fetch-'));
      try {
        const staged = join(scratch, input.file);
        writeFileSync(staged, bytes);
        try {
          linkSync(staged, path);
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
        }
      } finally {
        rmSync(scratch, {recursive: true, force: true});
      }
    }
    assert(lstatSync(path).isFile(), 'Expected a regular archive for ' + input.file);
    assert.equal(digest(readFileSync(path)), input.sha256, 'Archive checksum mismatch for ' + input.file);
    console.log(`Verified ${input.file}`);
  }
}

function prepare(root, destination, inputs, manifest, preparation) {
  const registry = manifest.sources.map(input => ({...input, archive: join(inputs, input.file)}));
  for (const input of registry) {
    assert(lstatSync(input.archive).isFile(), 'Expected a regular archive for ' + input.file);
    preparation.verifyRegistryArchive(input);
  }
  if (!existsSync(destination)) {
    mkdirSync(dirname(destination), {recursive: true});
    const staging = mkdtempSync(join(dirname(destination), '.chrovelleaf-extended-'));
    try {
      preparation.prepareSources({archive: join(root, manifest.identity.archive), destination: staging, registry,
        requirePointer: true, dividerPlacement: manifest.dividerPlacement, windowsUnicodePackets: manifest.windowsUnicodePackets,
        fastRendering: manifest.fastRendering, incrementalText: manifest.incrementalText,
        interLicensePath: join(root, bundledInterFontLicense)});
      assert.equal(treeDigest(staging), manifest.preparedSha256, 'Prepared sources differ from the reviewed bundle tree');
      writeFileSync(join(staging, configFile), cargoConfig(destination, manifest.sources));
      try {
        renameSync(staging, destination);
      } catch (error) {
        if (!existsSync(destination)) throw error;
        verifyPrepared(destination, manifest);
      }
    } finally {
      if (existsSync(staging)) rmSync(staging, {recursive: true, force: true});
    }
  }
  console.log(verifyPrepared(destination, manifest));
}

function selectPackage(metadata, requestedManifest, packageName) {
  const members = metadata.packages.filter(pkg => metadata.workspace_members.includes(pkg.id));
  const requested = realpathSync(requestedManifest);
  const workspace = realpathSync(join(metadata.workspace_root, 'Cargo.toml'));
  const manifestMember = members.find(pkg => relative(requested, realpathSync(pkg.manifest_path)) === '');
  if (packageName === undefined) {
    assert(manifestMember, 'A virtual workspace manifest requires --package NAME');
    return manifestMember;
  }
  const selected = members.find(pkg => pkg.name === packageName);
  assert(selected, `Unknown workspace package ${packageName}`);
  assert(relative(requested, workspace) === '' || selected.id === manifestMember?.id,
    `The member manifest does not belong to ${packageName}`);
  return selected;
}

const packageKey = (name, version, directory) => JSON.stringify([name, version, directory ?? null]);
const metadataKey = pkg => packageKey(pkg.name, pkg.version, pkg.source === null
  ? realpathSync(dirname(pkg.manifest_path)) : null);

function treePackageKey(line) {
  const entry = line.replace(/(?: \((?:\*|proc-macro)\))+$/, '');
  const match = /^([\w-]+) v(\S+)(?: \((.+)\))?$/.exec(entry);
  assert(match, `Unexpected cargo tree package: ${line}`);
  const [, name, version, location] = match;
  return packageKey(name, version, location && isAbsolute(location) ? realpathSync(location) : null);
}

function treeLines(args, options) {
  return execFileSync('cargo', ['tree', '--color', 'never', '--format', '{p}', ...args], options)
    .trim().split(/\r?\n/);
}

function treePackages(args, options) {
  return new Set(treeLines(['--prefix', 'none', ...args], options).map(treePackageKey));
}

function compilerOnBuildPath(lines, selected, helpers) {
  // The reverse tree has compiler → slint-build → selected app. The edge label identifies the host use.
  let prefix;
  let build = false;
  for (const line of lines.slice(1)) {
    const helper = /^([|`])-- (.+)$/.exec(line);
    if (helper) {
      prefix = helpers.has(treePackageKey(helper[2])) ? (helper[1] === '|' ? '|   ' : '    ') : undefined;
      build = false;
      continue;
    }
    if (!prefix || !line.startsWith(prefix)) continue;
    const entry = line.slice(prefix.length);
    if (entry === '[build-dependencies]') build = true;
    const app = /^[|`]-- (.+)$/.exec(entry);
    if (build && app && treePackageKey(app[1]) === selected) return true;
  }
  return false;
}

function workspaceContext(workspace, flags, config) {
  const options = {encoding: 'utf8', cwd: dirname(workspace), stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024};
  const workspaceRoot = dirname(execFileSync('cargo', ['locate-project', '--workspace', '--message-format', 'plain',
    '--manifest-path', workspace], options).trim());
  const cargoOptions = {...options, cwd: workspaceRoot};
  const rust = execFileSync('rustc', ['-vV'], cargoOptions);
  const target = flags.target ?? rust.match(/^host: (.+)$/m)?.[1].trim();
  assert(target?.includes('-windows-') || target?.includes('-linux-') || appleDesktopTargets.has(target),
    'Verify a Windows, Linux, or Apple desktop Rust target');
  const lockArgs = ['--locked', '--offline', '--config', config];
  const metadataArgs = ['metadata', '--format-version', '1', ...lockArgs];
  const membership = JSON.parse(execFileSync('cargo', [...metadataArgs, '--no-deps', '--manifest-path', workspace], cargoOptions));
  const selected = selectPackage(membership, workspace, flags.package);
  const selection = ['--manifest-path', selected.manifest_path,
    ...(flags.features ? ['--features', flags.features] : []),
    ...(flags['no-default-features'] ? ['--no-default-features'] : [])];
  return {cargoOptions, workspaceRoot, target, lockArgs, metadataArgs, selected, selection};
}

// These registry adapters form the reviewed AccessKit cohort. Pin parents before children so
// semver-compatible newer transports cannot force newer versions of the prepared patches.
const registryAdapters = [
  ['accesskit_winit', '0.34.2'],
  ['accesskit_android', '0.9.1'],
  ['accesskit_ios', '0.2.2'],
  ['accesskit_macos', '0.27.2'],
  ['accesskit_unix', '0.24.1'],
];
const preparedAdapters = ['accesskit_windows', 'accesskit_atspi_common', 'accesskit_consumer', 'accesskit'];
const cratesIo = 'registry+https://github.com/rust-lang/crates.io-index';
const releaseSeries = version => version.split('.').slice(0, 2).join('.');

function lockedRegistrySeries(lockfile, name, reviewedVersion) {
  // A Cargo.lock package without a source may come from any local directory. Resolve
  // those identities using the selected Cargo graph, not an unqualified lock record.
  const entries = readFileSync(lockfile, 'utf8').replaceAll('\r\n', '\n').split('[[package]]\n').slice(1);
  return entries.flatMap(entry => {
    const match = /^name = "([^"]+)"\nversion = "([^"]+)"\nsource = "([^"]+)"\n/.exec(entry);
    if (!match || match[1] !== name || match[3] !== cratesIo || releaseSeries(match[2]) !== releaseSeries(reviewedVersion)) return [];
    return [match[2]];
  });
}

function resolveWorkspace(destination, workspace, manifest, flags) {
  const config = verifyPrepared(destination, manifest);
  const {cargoOptions, workspaceRoot, target} = workspaceContext(workspace, flags, config);
  const lockfile = join(workspaceRoot, 'Cargo.lock');
  const resolutionArgs = ['--config', config, ...(flags.offline ? ['--offline'] : [])];
  function run(label, command, args) {
    try {
      execFileSync('cargo', [command, ...args, ...resolutionArgs], {
        ...cargoOptions, stdio: ['ignore', 'ignore', 'inherit'],
      });
    } catch (error) {
      throw new Error(label + ' failed. See Cargo’s diagnostic above.', {cause: error});
    }
  }

  // Let Cargo create a new lock or register manifest changes conservatively while keeping the
  // versions already locked for the workspace. All further updates are precise and per package.
  run('Workspace lock initialization', 'update', ['--workspace']);
  const prepared = new Map(manifest.sources.map(source => [source.name, source.version]));
  const preparedPins = [...preparedAdapters, ...(manifest.windowsUnicodePackets ? ['winit'] : []),
    ...(manifest.incrementalText ? ['parley', 'parley_engine'] : [])];
  const pins = [...registryAdapters, ...preparedPins.map(name => [name, prepared.get(name)])];
  for (const [name, version] of pins) {
    assert(version, 'Missing reviewed version for ' + name);
    const candidates = lockedRegistrySeries(lockfile, name, version);
    assert(candidates.length <= 1, 'Multiple crates.io versions for ' + name + ' in series ' + releaseSeries(version));
    const [current] = candidates;
    if (!current || (current === version && !prepared.has(name))) continue;
    const id = cratesIo + '#' + name + '@' + current;
    run('Resolving ' + name + ' to ' + version, 'update', ['--package', id, '--precise', version]);
  }

  run('Fetching the reviewed target graph', 'fetch', ['--locked', '--target', target]);
  verifyWorkspace(destination, workspace, manifest, flags);
}

function runtimeDependency(packages, nodes, parent, name) {
  return nodes.get(parent.id).deps
    .filter(dep => dep.dep_kinds.some(({kind}) => kind === null))
    .map(dep => packages.get(dep.pkg))
    .find(pkg => pkg.name === name);
}

function verifyRegistryAdapter(packages, nodes, parent, name, selectedName) {
  const expected = registryAdapters.find(([adapter]) => adapter === name)[1];
  const child = runtimeDependency(packages, nodes, parent, name);
  assert(child?.source === cratesIo && child.version === expected,
    'Expected crates.io ' + name + '@' + expected + ' on the selected runtime path for package ' + selectedName);
  return child;
}

function normalTreeEdges(args, options) {
  const lines = treeLines([...args, '--edges', 'no-build,no-dev,no-proc-macro', '--prefix', 'indent', '--charset', 'ascii'], options);
  const parents = [];
  const edges = new Map();
  for (const line of lines) {
    const indent = /^(?:\|   |    )*(?:\|-- |`-- )/.exec(line)?.[0].length ?? 0;
    const depth = indent / 4;
    const child = treePackageKey(line.slice(indent));
    if (depth > 0) {
      const parent = parents[depth - 1];
      if (!edges.has(parent)) edges.set(parent, new Set());
      edges.get(parent).add(child);
    }
    parents[depth] = child;
  }
  return edges;
}

function verifyMacosAccessKit(packages, nodes, selected, backend, winit, treeArgs, cargoOptions) {
  const selectedName = selected.name;
  const normal = normalTreeEdges(treeArgs, cargoOptions);
  const normalEdge = (parent, child) => normal.get(metadataKey(parent))?.has(metadataKey(child));
  const slint = runtimeDependency(packages, nodes, selected, 'slint');
  const selector = slint && runtimeDependency(packages, nodes, slint, 'i-slint-backend-selector');
  const slintBackend = selector && runtimeDependency(packages, nodes, selector, 'i-slint-backend-winit');
  assert(slintBackend?.id === backend.id && normalEdge(selected, slint) && normalEdge(slint, selector) && normalEdge(selector, backend),
    `Missing the prepared winit backend on the selected Slint runtime path for package ${selectedName}`);

  const adapter = verifyRegistryAdapter(packages, nodes, winit, 'accesskit_macos', selectedName);
  const consumer = runtimeDependency(packages, nodes, adapter, 'accesskit_consumer');
  const core = consumer && runtimeDependency(packages, nodes, consumer, 'accesskit');
  const directCore = runtimeDependency(packages, nodes, adapter, 'accesskit');
  assert(core?.source === null && consumer.source === null && directCore?.id === core.id,
    `Expected the macOS adapter and its prepared accesskit_consumer to use the same prepared accesskit core for package ${selectedName}`);

  // Check every edge in the selected tree as well as its source-qualified Cargo metadata.
  const reviewed = [[backend, winit], [winit, adapter], [adapter, consumer], [adapter, core], [consumer, core]];
  return reviewed.map(([parent, child]) => {
    assert(normalEdge(parent, child),
      `Missing ${parent.name} -> ${child.name} in the selected normal graph for package ${selectedName}`);
    return {from: parent.name, to: child.name, version: child.version, source: child.source ?? 'prepared'};
  });
}

function verifyWorkspace(destination, workspace, manifest, flags) {
  const config = verifyPrepared(destination, manifest);
  const {cargoOptions, workspaceRoot, target, lockArgs, metadataArgs, selected, selection} =
    workspaceContext(workspace, flags, config);
  const metadata = JSON.parse(execFileSync('cargo', [...metadataArgs, ...selection, '--filter-platform', target], cargoOptions));
  assert.equal(relative(workspaceRoot, metadata.workspace_root), '', 'Cargo selected another workspace root');
  assert(lstatSync(join(workspaceRoot, 'Cargo.lock')).isFile(), 'Expected the lockfile at the workspace root');

  // Metadata resolves workspace-wide features. Scope the enabled crates and direct edges to one Cargo tree.
  const treeArgs = [...lockArgs, ...selection, '--target', target, '--package', selected.name];
  const directRuntime = treePackages([...treeArgs, '--edges', 'normal', '--depth', '1'], cargoOptions);
  const build = treePackages([...treeArgs, '--edges', 'build', '--depth', '1'], cargoOptions);
  const runtime = treePackages([...treeArgs, '--edges', 'no-build,no-dev,no-proc-macro'], cargoOptions);
  const reachable = treePackages([...treeArgs, '--edges', 'normal,build'], cargoOptions);
  const packages = new Map(metadata.packages.map(pkg => [pkg.id, pkg]));
  const nodes = new Map(metadata.resolve.nodes.map(node => [node.id, node]));
  const direct = nodes.get(selected.id).deps;
  const edges = direct.filter(dep => ['chrovelleaf', 'slint', 'slint-build'].includes(packages.get(dep.pkg).name))
    .flatMap(dep => {
      const pkg = packages.get(dep.pkg);
      const key = metadataKey(pkg);
      return dep.dep_kinds.filter(({kind}) => (kind === null && directRuntime.has(key)) || (kind === 'build' && build.has(key)))
        .map(({kind}) => ({package: selected.name, dependency: pkg.name, kind: kind ?? 'runtime'}));
    });
  for (const [dependency, kind] of [['chrovelleaf', 'build'], ['slint-build', 'build'], ['slint', 'runtime']]) {
    assert(edges.some(edge => edge.dependency === dependency && edge.kind === kind),
      `Missing ${kind} edge to ${dependency} for package ${selected.name}`);
  }

  const prepared = new Map(manifest.sources.map(source => [source.name, {...source, directory: join('vendor', source.stem)}]));
  prepared.set('chrovelleaf', manifest.identity);
  const names = new Set();
  const runtimeNames = new Set();
  let compiler;
  let backend;
  for (const pkg of packages.values()) {
    const key = metadataKey(pkg);
    if (!reachable.has(key)) continue;
    const expected = prepared.get(pkg.name);
    if (pkg.name === 'slint' || pkg.name === 'slint-build' || pkg.name.startsWith('i-slint-')) {
      assert.equal(pkg.version, '1.19.1', `Incompatible ${pkg.name} version for package ${selected.name}`);
    }
    if (expected) {
      assert.equal(pkg.version, expected.version, `Incompatible ${pkg.name} version for package ${selected.name}`);
      const path = realpathSync(join(destination, expected.directory, 'Cargo.toml'));
      assert(pkg.source === null && relative(path, realpathSync(pkg.manifest_path)) === '',
        `Cargo did not select the prepared ${pkg.name} source`);
    }
    names.add(pkg.name);
    if (runtime.has(key)) runtimeNames.add(pkg.name);
    if (pkg.name === 'i-slint-compiler') compiler = pkg;
    if (pkg.name === 'i-slint-backend-winit' && runtime.has(key)) backend = pkg;
  }

  const macos = appleDesktopTargets.has(target);
  if (manifest.incrementalText) {
    for (const name of ['parley', 'parley_engine']) {
      assert(runtimeNames.has(name), 'Missing the prepared ' + name + ' in the runtime graph');
    }
  }
  const adapter = macos ? 'accesskit_macos'
    : target.includes('-windows-') ? 'accesskit_windows' : 'accesskit_atspi_common';
  for (const name of ['slint', 'i-slint-common', 'i-slint-core', 'i-slint-backend-winit', 'accesskit', 'accesskit_consumer', adapter]) {
    assert(runtimeNames.has(name), `Missing ${name} in the runtime graph for package ${selected.name}. Check its winit accessibility features.`);
  }
  const winit = verifyRegistryAdapter(packages, nodes, backend, 'accesskit_winit', selected.name);
  if (target.includes('-linux-')) {
    if (prepared.has('accesskit_unix')) {
      const unix = runtimeDependency(packages, nodes, winit, 'accesskit_unix');
      assert(unix && runtime.has(metadataKey(unix)),
        'Expected prepared accesskit_unix on the Linux runtime path for package ' + selected.name);
    } else {
      verifyRegistryAdapter(packages, nodes, winit, 'accesskit_unix', selected.name);
    }
  }
  const accessKitEdges = macos && verifyMacosAccessKit(packages, nodes, selected, backend, winit, treeArgs, cargoOptions);
  if (manifest.windowsUnicodePackets) {
    const input = runtimeDependency(packages, nodes, backend, 'winit');
    assert(input && runtime.has(metadataKey(input)) && input.source === null && input.version === prepared.get('winit').version
      && relative(realpathSync(join(destination, prepared.get('winit').directory, 'Cargo.toml')),
        realpathSync(input.manifest_path)) === '',
    `Expected prepared winit on the Slint backend runtime path for package ${selected.name}`);
  }
  const helpers = new Set(direct.map(dep => packages.get(dep.pkg)).filter(pkg => pkg.name === 'slint-build')
    .map(metadataKey).filter(key => build.has(key)));
  const compilerGraph = compiler && treeLines([...treeArgs, '--edges', 'normal,build', '--invert', compiler.id,
    '--prefix', 'indent', '--charset', 'ascii', '--depth', '2', '--no-dedupe'], cargoOptions);
  assert(compilerGraph && compilerOnBuildPath(compilerGraph, metadataKey(selected), helpers),
    `Missing the prepared i-slint-compiler on the slint-build dependency path for package ${selected.name}`);
  console.log(JSON.stringify({package: selected.name, target,
    sources: [...prepared.keys()].filter(name => names.has(name)), edges,
    ...(accessKitEdges ? {accessKitEdges} : {})}, null, 2));
}

async function main() {
  const {values, positionals: [mode, path, second, ...extra]} = parseArgs({allowPositionals: true, options: {
    package: {type: 'string', short: 'p'}, target: {type: 'string'}, features: {type: 'string'},
    'no-default-features': {type: 'boolean'}, offline: {type: 'boolean'},
  }});
  assert(path && !extra.length && ((mode === 'fetch' && !second) || (['prepare', 'resolve', 'verify'].includes(mode) && second))
    && (['verify', 'resolve'].includes(mode) || !Object.keys(values).length)
    && (mode === 'resolve' || !values.offline),
  'Usage: node workspace.mjs fetch INPUTS | prepare OUTPUT INPUTS | resolve OUTPUT MANIFEST [--offline] [SELECTION] | verify OUTPUT MANIFEST [--package NAME] [--target TRIPLE] [--features LIST] [--no-default-features]');
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const manifest = readBundle(root);
  const preparation = await import('./sources.mjs');
  assert.deepEqual(manifest.sources, preparation.registrySources(manifest.dividerPlacement || manifest.fastRendering,
    manifest.windowsUnicodePackets, manifest.incrementalText),
    'Bundle and implementation source pins differ');
  assert.equal(manifest.files[bundledInterFontLicense], preparation.interFontLicenseSha256, 'Bundled Inter OFL text differs');
  if (manifest.windowsUnicodePackets) {
    assert.equal(manifest.files['licenses/winit/LICENSE'], preparation.windowsPacketWinitLicenseSha256, 'Bundled winit notice differs');
  }
  if (mode === 'fetch') await fetchInputs(resolve(path), manifest.sources);
  if (mode === 'prepare') prepare(root, resolve(path), resolve(second), manifest, preparation);
  if (mode === 'resolve') resolveWorkspace(resolve(path), resolve(second), manifest, values);
  if (mode === 'verify') verifyWorkspace(resolve(path), resolve(second), manifest, values);
}

// This CLI also runs standalone in extracted source bundles on older Node versions.
const entry = process.argv[1];
if (import.meta.main ?? (entry && existsSync(entry) && realpathSync(entry) === fileURLToPath(import.meta.url))) {
  try {
    await main();
  } catch (error) {
    console.error(`Extended source preparation: ${error.message}`);
    process.exitCode = 1;
  }
}
