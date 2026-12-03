import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {sha256} from '../distribution/inventory.mjs';

const json = file => JSON.parse(readFileSync(file, 'utf8'));
const reference = json(new URL('../../research/release-licenses-menu-default-8add4da.json', import.meta.url));
const targets = ['x86_64-pc-windows-msvc', 'x86_64-unknown-linux-gnu'];

export function compareMenuRelease(archiveDigest, inputs) {
  assert.deepEqual(inputs.map(({receipt}) => receipt.target), targets, 'Expected Windows MSVC and Fedora GNU receipts in order');
  const source = inputs[0].receipt.source;
  assert.equal(source.archive.sha256, archiveDigest, 'Receipts must identify the supplied crate');
  const binaries = new Set();
  const results = inputs.map(({receipt, inventory}) => {
    const {target, profiles, packages} = receipt;
    assert.deepEqual(receipt.source, source, 'Different source archive, collation data or notice');
    assert.equal(receipt.probeSha256, reference.probeSha256, 'Different public menu probe');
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
      assert.equal(p.unclassified, 0);
      assert.deepEqual(p.chrovelleafFeatures, expected.chrovelleafFeatures);
      assert.deepEqual(p.cases, expected.cases, 'Incomplete or incorrect public menu results');
      assert.equal(p.containsFullBlob, expected.containsFullBlob);
      assert.match(p.application.sha256, /^[0-9a-f]{64}$/);
      assert(!binaries.has(p.application.sha256), 'Repeated executable');
      binaries.add(p.application.sha256);
      assert(build.dynamicImports.names.length > 0, 'Missing executable import inspection');
      return {profile: p.profile, executable: p.application.sha256, effectiveLock: p.lock.effective,
        containsFullBlob: p.containsFullBlob, cases: p.cases, compiledPackages: p.packages,
        runtimePackages: p.runtime, buildPackages: p.build, chrovelleafFeatures: p.chrovelleafFeatures,
        dynamicImports: build.dynamicImports};
    });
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
  const proofs = [windows, linux].map(dir => ({receipt: json(join(dir, 'release-receipt.json')),
    inventory: json(join(dir, 'inventory', 'inventory.json'))}));
  console.log(JSON.stringify(compareMenuRelease(sha256(readFileSync(archive)), proofs), null, 2));
}
