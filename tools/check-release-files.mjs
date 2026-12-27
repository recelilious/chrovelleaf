// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {packageIdentity} from './distribution/package-identity.mjs';
import {isMain} from './is-main.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// The first previews used the same filenames as 0.1.0. Trust the frozen
// schedule, including its hash of SHA256SUMS, before reading archive members.
export function checkReleaseFiles(path, {version, revision, sha256}) {
  const {archive, bundle, directory} = packageIdentity(version);
  const downloads = [archive, bundle, 'source-audit.json'];
  const files = [...downloads, 'SHA256SUMS'].sort();
  assert.match(revision, /^[0-9a-f]{40}$/);
  assert.deepEqual(Object.keys(sha256).sort(), files, 'Scheduled release files');
  assert.deepEqual(readdirSync(path).sort(), files, 'Expected exactly four release files');
  for (const name of files) {
    assert.equal(digest(readFileSync(join(path, name))), sha256[name], 'Frozen SHA-256 for ' + name);
  }
  const sums = downloads.map(name => sha256[name] + '  ' + name + '\n').join('');
  assert.equal(readFileSync(join(path, 'SHA256SUMS'), 'utf8'), sums, 'Checksum list and schedule');
  const member = (file, name) => execFileSync('tar', ['-xOf', resolve(path, file), name],
    {maxBuffer: 32 * 1024 * 1024});
  const vcs = JSON.parse(member(archive, directory + '/.cargo_vcs_info.json'));
  assert.equal(vcs.git.sha1, revision, 'Cargo source revision');
  assert(!vcs.git.dirty, 'Dirty Cargo source');
  const audit = JSON.parse(readFileSync(join(path, 'source-audit.json')));
  assert.equal(audit.archive, archive);
  assert.equal(audit.sha256, sha256[archive]);
  assert.equal(audit.sourceRevision, revision);
  const manifest = JSON.parse(member(bundle, 'bundle.json'));
  assert.equal(manifest.format, 'chrovelleaf-extended-source-v1');
  assert.equal(manifest.crateVersion, version);
  assert.equal(manifest.sourceRevision, revision);
  assert.equal(manifest.toolRevision, revision);
  for (const name of [archive, 'source-audit.json']) {
    assert.equal(manifest.files[name], sha256[name], 'Bundle manifest for ' + name);
    assert.equal(digest(member(bundle, name)), sha256[name], 'Embedded ' + name);
  }
}

if (isMain(import.meta)) {
  const [key, path, ...extra] = process.argv.slice(2);
  const schedule = JSON.parse(readFileSync(new URL('../project/schedule.json', import.meta.url)));
  const candidate = schedule[key]?.candidate;
  assert(candidate && path && !extra.length, 'Usage: node tools/check-release-files.mjs SCHEDULE_KEY DIRECTORY');
  checkReleaseFiles(path, candidate);
  console.log('Verified four release files for ' + candidate.version + ' at ' + candidate.revision);
}
