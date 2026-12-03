import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {sha256} from '../distribution/inventory.mjs';

const [proof, cache] = process.argv.slice(2);
assert(proof && cache && process.argv.length === 4,
  'Usage: node legacy-menu-notices.mjs PROOF_DIRECTORY REGISTRY_CACHE_DIRECTORY');
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const review = json(new URL('../../research/release-licenses-menu-legacy-4afdc7c.json', import.meta.url));
const inventoryBytes = readFileSync(join(proof, 'inventory', 'inventory.json'));
const inventoryHash = sha256(inventoryBytes);
const inventory = JSON.parse(inventoryBytes);
const target = inventory.toolchain.target;
assert.equal(inventoryHash, review.inventories[target], 'Unexpected host inventory');
for (const build of inventory.builds) assert.deepEqual(build.archive, review.archive);
const flagged = inventory.packages.filter(pkg => pkg.review);
assert.deepEqual(flagged.map(pkg => pkg.name), review.packages.map(pkg => pkg.name));

for (const [index, pkg] of flagged.entries()) {
  const expected = review.packages[index];
  const prefix = pkg.name + '-' + pkg.version;
  assert.equal(pkg.source, 'registry+https://github.com/rust-lang/crates.io-index');
  for (const field of ['version', 'archiveSha256', 'revision', 'declaredLicense']) {
    assert.equal(pkg[field], expected[field], prefix + ': ' + field);
  }
  assert.deepEqual(pkg.review.reasons, ['The manifest uses legacy slash-separated license notation.']);
  const archive = join(cache, prefix + '.crate');
  assert.equal(sha256(readFileSync(archive)), expected.archiveSha256, prefix + ': archive');
  const member = path => execFileSync('tar', ['-xOf', archive, prefix + '/' + path]);
  assert.equal(JSON.parse(member('.cargo_vcs_info.json')).git.sha1, expected.revision);
  const manifestLicense = member('Cargo.toml.orig').toString('utf8').match(/^license\s*=\s*"([^"]+)"\s*$/m);
  assert.equal(manifestLicense?.[1], expected.declaredLicense);
  assert.equal(sha256(member(expected.grant.file)), expected.grant.sha256, prefix + ': source grant');
  assert.deepEqual(pkg.files.map(f => f.sourcePath), Object.keys(expected.notices));
  for (const file of pkg.files) {
    const digest = expected.notices[file.sourcePath];
    assert.equal(file.sha256, digest);
    assert.equal(sha256(member(file.sourcePath)), digest);
    assert.equal(sha256(readFileSync(join(proof, 'inventory', file.evidencePath))), digest,
      prefix + ': retained ' + file.sourcePath);
  }
}
console.log(target + ': verified four reviewed source grants and eight retained notices.');
