import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { sha256 } from '../distribution/inventory.mjs';

const [directory, inventoryDirectory, output, ...extra] = process.argv.slice(2);
const bindInventory = extra.length === 1 && extra[0] === '--bind-inventory';
assert(directory && inventoryDirectory && output && (!extra.length || bindInventory),
  'Usage: node tools/release-licenses/menu-evidence.mjs PROOF_DIRECTORY INVENTORY_DIRECTORY NEW_RECEIPT [--bind-inventory]');
const proof = resolve(directory);
const inventoryRoot = resolve(inventoryDirectory);
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const inventoryBytes = readFileSync(join(inventoryRoot, 'inventory.json'));
const inventory = JSON.parse(inventoryBytes);
const profiles = new Map([
  ['menu-default', 'localized'],
  ['menu-rust-fallback', 'rust-fallback'],
  ['menu-build-only', 'build-only'],
]);
assert.equal(inventory.builds.length, profiles.size, 'Expected the three menu profiles in one inventory');
const readFiles = files => files.map(({evidencePath, ...file}) => {
  assert.equal(sha256(readFileSync(join(inventoryRoot, evidencePath))), file.sha256, `Changed notice ${file.sourcePath}`);
  return file;
});

const assets = ['data/menu-search-collation.postcard', 'data/menu-search-collation.LICENSE'];
const textDigest = path => sha256(readFileSync(path, 'utf8').replace(/\r\n/g, '\n'));
const probeSha256 = textDigest(new URL('./menu-probe.rs', import.meta.url));
const scopedPackages = new Set();
const results = [];
let source;

for (const [profile, mode] of profiles) {
  const dir = join(proof, profile);
  const evidence = json(join(dir, 'build-evidence.json'));
  const audit = json(join(dir, 'source-audit.json'));
  assert.equal(textDigest(join(dir, 'sources', 'fixture', 'src', 'main.rs')), probeSha256, 'The staged menu probe changed');
  const build = inventory.builds.find(build => build.profile === profile);
  const {packages, systemLibraries, ...built} = build;
  assert.deepEqual(evidence, built, `Inventory evidence changed for ${profile}`);
  const targetPlatform = process.platform === 'win32' ? 'windows' : process.platform;
  assert(evidence.target.includes(`-${targetPlatform}-`), 'Run the evidence probe on the build platform');
  assert.equal(evidence.target, inventory.toolchain.target);
  assert.equal(evidence.backend, 'offscreen');
  assert.equal(evidence.compiler, inventory.toolchain.compiler);
  if (results.length) assert.equal(evidence.buildProfile, results[0].buildProfile, 'Compare matching build profiles');
  assert.equal(sha256(readFileSync(join(dir, 'candidate.crate'))), evidence.archive.sha256);
  assert.deepEqual(evidence.archive, {sourceRevision: audit.sourceRevision, sha256: audit.sha256});
  const archived = join(dir, 'sources', audit.archive.replace(/\.crate$/, ''));
  const members = assets.map(path => {
    const file = audit.files.find(file => file.path === path);
    const bytes = readFileSync(join(archived, path));
    assert.equal(sha256(bytes), file.sha256, `Changed archive member ${path}`);
    assert.equal(bytes.length, file.bytes);
    return file;
  });
  const origins = Object.fromEntries(members[0].origins.map(origin => [origin, audit.origins[origin]]));
  const candidate = {archive: evidence.archive, members, origins, defaultRuntimeFeatures: audit.defaultRuntimeFeatures};
  if (source) assert.deepEqual(source, candidate, 'Menu profiles use different archive evidence');
  source = candidate;

  const metadata = json(join(dir, 'metadata.json'));
  const nodes = new Map(metadata.resolve.nodes.map(node => [node.id, node]));
  const sources = new Map(metadata.packages.map(pkg => [pkg.id, pkg]));
  const app = sources.get(metadata.resolve.root);
  const chrovelleaf = metadata.packages.find(pkg => pkg.name === 'chrovelleaf');
  assert.equal(relative(archived, chrovelleaf.manifest_path), 'Cargo.toml', 'Chrovelleaf must come from the expanded archive');
  const library = app.dependencies.filter(dep => dep.name === 'chrovelleaf');
  assert.deepEqual(library.filter(dep => dep.kind === 'build').map(dep => dep.uses_default_features), [false]);
  assert.deepEqual(library.filter(dep => dep.kind === null).map(dep => dep.uses_default_features),
    mode === 'build-only' ? [] : [mode === 'localized']);

  const compiledVariants = new Map();
  const roots = json(join(dir, 'cargo-output-roots.json'));
  for (const line of readFileSync(join(dir, 'build.jsonl'), 'utf8').split(/\r?\n/).filter(line => line.startsWith('{'))) {
    const event = JSON.parse(line);
    if (event.reason !== 'compiler-artifact' || event.package_id !== chrovelleaf.id) continue;
    for (const filename of event.filenames) {
      const part = roots.map(root => relative(root, filename))
        .find(path => path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path));
      assert(part, 'Chrovelleaf artifact outside the recorded build outputs');
      const side = part.split(sep)[0] === evidence.target ? 'target' : 'host';
      if (compiledVariants.has(side)) assert.deepEqual(compiledVariants.get(side), event.features);
      compiledVariants.set(side, event.features);
    }
  }
  assert.deepEqual(compiledVariants.get('host'), [], `${profile} must use the zero-dependency build helper`);
  assert.deepEqual(compiledVariants.get('target'), mode === 'build-only' ? undefined :
    mode === 'localized' ? ['default', 'menu-locale'] : [], `${profile} used unexpected target features`);
  const helper = packages.find(item => item.key === `chrovelleaf@${chrovelleaf.version}:chrovelleaf-archive`);
  assert.deepEqual(helper.roles, mode === 'build-only' ? ['build'] : ['build', 'runtime']);

  const direct = nodes.get(chrovelleaf.id).deps.filter(dep => dep.dep_kinds.some(kind => kind.kind === null))
    .map(dep => sources.get(dep.pkg).name).sort();
  assert.deepEqual(direct, mode === 'localized' ? ['icu_collator', 'icu_locale_core', 'icu_locale_fallback',
    'icu_normalizer', 'icu_provider', 'icu_provider_adapters', 'icu_provider_blob'] : []);
  if (mode === 'localized') {
    const seen = new Set([chrovelleaf.id]);
    for (const id of seen) {
      for (const dep of nodes.get(id).deps) {
        if (dep.dep_kinds.some(kind => kind.kind === null)) seen.add(dep.pkg);
      }
      const pkg = sources.get(id);
      const key = `${pkg.name}@${pkg.version}:${pkg.source ?? 'chrovelleaf-archive'}`;
      if (packages.some(item => item.key === key && item.roles.includes('runtime'))) scopedPackages.add(key);
    }
  }

  const executable = join(dir, evidence.application.binary);
  const binary = readFileSync(executable);
  assert.equal(sha256(binary), evidence.application.sha256, `Changed ${profile} executable`);
  const containsFullBlob = binary.includes(readFileSync(join(archived, assets[0])));
  assert.equal(containsFullBlob, mode === 'localized', `${profile} has unexpected packaged menu collation data`);
  const [modeLine, ...lines] = execFileSync(executable, [], {encoding: 'utf8', timeout: 20000, windowsHide: true})
    .trim().split(/\r?\n/);
  assert.equal(modeLine, `mode=${mode}`);
  const cases = Object.fromEntries(lines.map(line => {
    const match = /^([a-z-]+)=(true|false)$/.exec(line);
    assert(match, `Unexpected ${profile} probe result`);
    return [match[1], match[2] === 'true'];
  }));
  assert.equal(Object.keys(cases).length, 12, `Incomplete ${profile} probe`);
  assert.equal(cases.supplementary, mode === 'localized');
  assert.equal(cases['split-surrogate'], false);
  assert.equal(cases['turkish-i'], mode !== 'localized');
  const count = role => packages.filter(item => item.roles.includes(role)).length;
  results.push({profile, buildProfile: evidence.buildProfile, application: evidence.application, lock: evidence.lock,
    packages: packages.length, runtime: count('runtime'), build: count('build'), unclassified: count('unclassified'),
    chrovelleafFeatures: Object.fromEntries(compiledVariants), directChrovelleafDependencies: direct,
    ...(bindInventory ? {dynamicImports: evidence.dynamicImports} : {}), containsFullBlob, cases});
}

const baseline = new Set(inventory.builds.find(build => build.profile === 'menu-build-only').packages.map(p => p.key));
const added = inventory.builds.find(build => build.profile === 'menu-default').packages
  .filter(p => !baseline.has(p.key)).map(p => p.key);
for (const key of added) scopedPackages.add(key);
const packages = inventory.packages.filter(p => scopedPackages.has(p.key)).map(({files, ...pkg}) => ({
  ...pkg,
  files: readFiles(files),
  profiles: Object.fromEntries(inventory.builds.flatMap(build => {
    const item = build.packages.find(item => item.key === pkg.key);
    return item ? [[build.profile, item.roles]] : [];
  })),
}));
const packageNotice = packages.find(pkg => pkg.source === 'chrovelleaf-archive').files.find(file => file.sourcePath === assets[1]);
assert.equal(packageNotice.sha256, source.members[1].sha256, 'The archive and Cargo license inventories differ');
const receipt = {source, ...(bindInventory ? {inventorySha256: sha256(inventoryBytes)} : {}), target: inventory.toolchain.target, compiler: inventory.toolchain.compiler,
  probeSha256, profiles: results, packagesAddedToDefaultBuild: added, packages};
writeFileSync(output, JSON.stringify(receipt, null, 2) + '\n', {flag: 'wx'});
console.log(`Verified ${results.length} menu executables and ${packages.length} scoped package notice records.`);
