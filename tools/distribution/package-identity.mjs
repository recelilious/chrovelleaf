// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {basename, join} from 'node:path';

const versionPattern = /^\d+\.\d+\.\d+(?:-[\da-z-]+(?:\.[\da-z-]+)*)?(?:\+[\da-z-]+(?:\.[\da-z-]+)*)?$/i;

export function packageIdentity(version) {
  assert(versionPattern.test(version), `Invalid Chrovelleaf package version: ${version}`);
  return {
    version,
    directory: `chrovelleaf-${version}`,
    archive: `chrovelleaf-${version}.crate`,
    bundle: `chrovelleaf-extended-${version}-v1.tar.gz`,
  };
}

export function archiveIdentity(path) {
  const file = basename(path);
  assert(file.startsWith('chrovelleaf-') && file.endsWith('.crate'), 'Expected a versioned Chrovelleaf .crate filename');
  return packageIdentity(file.slice('chrovelleaf-'.length, -'.crate'.length));
}

export function auditedArchivePath(directory, audit) {
  const {archive} = archiveIdentity(audit.archive);
  assert.equal(audit.archive, archive, 'Expected the audited archive basename only');
  return join(directory, archive);
}

export function readPackageIdentity(directory, filename = 'Cargo.toml') {
  const manifest = readFileSync(join(directory, filename), 'utf8');
  const pkg = manifest.split(/^\[/m).find(section => section.startsWith('package]')) ?? '';
  assert.match(pkg, /^name\s*=\s*"chrovelleaf"\s*$/m, 'Expected the Chrovelleaf package manifest');
  return packageIdentity(pkg.match(/^version\s*=\s*"([^"]+)"\s*$/m)?.[1]);
}

export function preparedPackage(directory) {
  const packages = readdirSync(directory, {withFileTypes: true})
    .filter(entry => entry.isDirectory() && entry.name.startsWith('chrovelleaf-') &&
      versionPattern.test(entry.name.slice('chrovelleaf-'.length)));
  assert.equal(packages.length, 1, 'Expected one versioned Chrovelleaf package directory');
  const name = packages[0].name;
  const identity = readPackageIdentity(join(directory, name));
  assert.equal(name, identity.directory, 'The prepared directory and Cargo version differ');
  return identity;
}
