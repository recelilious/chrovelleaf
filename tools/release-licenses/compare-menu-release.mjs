import assert from 'node:assert/strict';
import {menuRuntimeNoticeKeys} from './graph.mjs';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {sha256} from '../distribution/inventory.mjs';

const json = file => JSON.parse(readFileSync(file, 'utf8'));
const reference = json(new URL('../../research/release-licenses-menu-default-8add4da.json', import.meta.url));
const targets = ['x86_64-pc-windows-msvc', 'x86_64-unknown-linux-gnu'];

function checkMenuNotices(receipt, inventory, metadata) {
  const byKey = new Map(inventory.packages.map(p => [p.key, p]));
  const retained = new Set(receipt.packages.map(p => p.key));
  assert.equal(retained.size, receipt.packages.length, 'Repeated scoped package');
  const buildOnly = inventory.builds.find(b => b.profile === 'menu-build-only');
  const baseline = new Set(buildOnly.packages.map(p => p.key));
  const localized = inventory.builds.find(b => b.profile === 'menu-default');
  const added = localized.packages.filter(p => !baseline.has(p.key)).map(p => p.key);
  assert.deepEqual(receipt.packagesAddedToDefaultBuild, added);
  const required = new Set([...added, ...menuRuntimeNoticeKeys(metadata, localized.packages)]);
  assert.deepEqual(retained, required, 'Scoped notice records differ from the resolved runtime graph');
  for (const pkg of receipt.packages) {
    const original = byKey.get(pkg.key);
    assert.ok(original, 'Unknown scoped package ' + pkg.key);
    const {files, ...metadata} = original;
    const profiles = Object.fromEntries(inventory.builds.flatMap(build => {
      const item = build.packages.find(p => p.key === pkg.key);
      return item ? [[build.profile, item.roles]] : [];
    }));
    assert.deepEqual(pkg, {...metadata, profiles, files: files.map(({evidencePath, ...file}) => file)});
  }
}

export function compareMenuRelease(archiveDigest, inputs) {
  assert.deepEqual(inputs.map(({receipt}) => receipt.target), targets, 'Expected Windows MSVC and Fedora GNU receipts in order');
  const source = inputs[0].receipt.source;
  assert.equal(source.archive.sha256, archiveDigest, 'Receipts must identify the supplied crate');
  const binaries = new Set();
  const results = inputs.map(({receipt, inventory, inventorySha256, metadataBytes}) => {
    const {target, profiles, packages} = receipt;
    assert.deepEqual(receipt.source, source, 'Different source archive, collation data or notice');
    assert.equal(receipt.probeSha256, reference.probeSha256, 'Different public menu probe');
    assert.match(inventorySha256, /^[0-9a-f]{64}$/);
    assert.equal(receipt.inventorySha256, inventorySha256, 'Inventory differs from the native executable replay');
    assert.equal(inventory.toolchain.target, target);
    assert.equal(inventory.toolchain.compiler, receipt.compiler);
    assert.deepEqual(profiles.map(p => p.profile), reference.profiles.map(p => p.profile));
    assert.equal(inventory.builds.length, profiles.length);
    const results = profiles.map((p, i) => {
      const expected = reference.profiles[i];
      const build = inventory.builds.find(b => b.profile === p.profile);
      assert.ok(build, 'Missing inventory for ' + p.profile);
      assert.equal(build.target, target);
      assert.equal(p.buildProfile, 'release', 'Expected an optimized executable');
      assert.equal(build.buildProfile, p.buildProfile);
      assert.equal(build.backend, 'offscreen');
      assert.deepEqual(build.archive, source.archive);
      assert.deepEqual(build.application, p.application);
      assert.deepEqual(build.lock, p.lock);
      assert.equal(p.packages, build.packages.length);
      for (const role of ['runtime', 'build', 'unclassified']) {
        assert.equal(p[role], build.packages.filter(pkg => pkg.roles.includes(role)).length, 'Wrong ' + role + ' count');
      }
      assert.equal(p.unclassified, 0);
      const libraryKey = packages.find(pkg => pkg.source === 'chrovelleaf-archive').key;
      assert.deepEqual(build.packages.find(pkg => pkg.key === libraryKey)?.roles,
        p.profile === 'menu-build-only' ? ['build'] : ['build', 'runtime']);
      assert.deepEqual(p.directChrovelleafDependencies, expected.directChrovelleafDependencies);
      assert.deepEqual(p.chrovelleafFeatures, expected.chrovelleafFeatures);
      assert.deepEqual(p.cases, expected.cases, 'Incomplete or incorrect public menu results');
      assert.equal(p.containsFullBlob, expected.containsFullBlob);
      assert.match(p.application.sha256, /^[0-9a-f]{64}$/);
      assert(!binaries.has(p.application.sha256), 'Repeated executable');
      binaries.add(p.application.sha256);
      assert.deepEqual(p.dynamicImports, build.dynamicImports);
      assert.equal(build.dynamicImports.tool, target === targets[0] ? 'dumpbin' : 'readelf');
      assert(build.dynamicImports.names.length > 0, 'Missing executable import inspection');
      return {profile: p.profile, executable: p.application.sha256, effectiveLock: p.lock.effective,
        containsFullBlob: p.containsFullBlob, cases: p.cases, compiledPackages: p.packages,
        runtimePackages: p.runtime, buildPackages: p.build, chrovelleafFeatures: p.chrovelleafFeatures,
        dynamicImports: build.dynamicImports};
    });
    assert.equal(profiles.find(p => p.profile === 'menu-default').metadataSha256, sha256(metadataBytes), 'Wrong localized Cargo metadata');
    checkMenuNotices(receipt, inventory, JSON.parse(metadataBytes));
    const notice = source.members.find(m => m.path === 'data/menu-search-collation.LICENSE');
    const library = packages.find(p => p.source === 'chrovelleaf-archive');
    assert.equal(library.files.find(f => f.sourcePath === notice.path)?.sha256, notice.sha256);
    return {target, compiler: receipt.compiler, scopedNoticePackages: packages.length, profiles: results};
  });
  return {source, probeSha256: reference.probeSha256, targets: results};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [archive, windows, linux, ...extra] = process.argv.slice(2);
  assert(archive && windows && linux && !extra.length, 'Usage: node compare-menu-release.mjs ARCHIVE WINDOWS_PROOF FEDORA_PROOF');
  const proofs = [windows, linux].map(dir => {
    const bytes = readFileSync(join(dir, 'inventory', 'inventory.json'));
    return {receipt: json(join(dir, 'release-receipt.json')), inventory: JSON.parse(bytes), inventorySha256: sha256(bytes),
      metadataBytes: readFileSync(join(dir, 'menu-default', 'metadata.json'))};
  });
  console.log(JSON.stringify(compareMenuRelease(sha256(readFileSync(archive)), proofs), null, 2));
}
