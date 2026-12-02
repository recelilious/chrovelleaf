import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { normalizedTextSha256, sha256 } from '../distribution/inventory.mjs';
import { accessKitLicenses, upstream } from '../native-semantics/patches.mjs';

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const archiveMember = (archive, member) => execFileSync('tar', ['-xOf', archive, member]);
const cldrSource = 'src/date_locale/data.rs';
const tzifPath = 'concatenated-zoneinfo.dat';
const interNotice = 'sharedfontique/Inter-VariableFont.ttf.license';
const ianaVersion = '2026f';
const ianaNoticePath = 'notices/iana-tzdb-2026f/LICENSE';
const ianaNoticeSha256 = '0613408568889f5739e5ae252b722a2659c02002839ad970a63dc5e9174b27cf';

const {values, positionals} = parseArgs({allowPositionals: true, options: {
  output: {type: 'string'}, record: {type: 'string'}, tzdb: {type: 'string'}, overlay: {type: 'string'},
  'verify-candidate': {type: 'boolean'},
}});
assert(values.output && values.record && values.tzdb && values.overlay && positionals.length,
  'Usage: node tools/release-licenses/date-locale-evidence.mjs --output NEW_FILE --record RECORD_JSON --tzdb JIFF_TZDB_CRATE --overlay PREPARED_MENU_OVERLAY [--verify-candidate] BUILD_EVIDENCE...');
const record = readJson(values.record);
const datePackages = record.packages.filter(pkg => ['jiff', 'jiff-core', 'jiff-tzdb'].includes(pkg.name));
assert.equal(datePackages.length, 3, 'Expected the three compiled Jiff packages');
for (const pkg of datePackages) {
  for (const path of ['COPYING', 'LICENSE-MIT', 'UNLICENSE']) {
    assert(pkg.files.some(file => file.sourcePath === path), 'Missing Jiff license record for ' + pkg.name + '/' + path);
  }
}
const tzdb = datePackages.find(pkg => pkg.name === 'jiff-tzdb');
assert.equal(sha256(readFileSync(values.tzdb)), tzdb.archiveSha256, 'The TZDB archive differs from the locked source');
const tzdbRoot = tzdb.name + '-' + tzdb.version + '/';
const version = archiveMember(values.tzdb, tzdbRoot + 'tzname.rs').toString('utf8').match(/\bVERSION: &str = "([^"]+)";/)?.[1];
assert.equal(version, ianaVersion, 'Update the IANA data notice for the new bundled database');
const tzif = archiveMember(values.tzdb, tzdbRoot + tzifPath);
assert.equal(tzif.subarray(0, 4).toString('ascii'), 'TZif');
const noticeBytes = readFileSync(new URL(ianaNoticePath, import.meta.url));
assert.equal(sha256(noticeBytes), ianaNoticeSha256, 'The pinned IANA notice changed');

function localeEvidence(dir) {
  const evidence = readJson(join(dir, 'build-evidence.json'));
  const {application, archive, target, backend, buildProfile, lock} = evidence;
  const build = record.builds.find(entry => entry.profile === 'date-locale' && entry.target === target &&
    entry.backend === backend && entry.buildProfile === buildProfile && entry.application.sha256 === application.sha256);
  assert(build, 'The license record is missing a date-locale build');
  assert.deepEqual(archive, build.archive);
  assert.deepEqual(lock, build.lock);
  for (const pkg of datePackages) {
    assert(pkg.builds.some(entry => entry.index === build.index && entry.roles.includes('runtime')),
      'Expected a runtime dependency in the date-locale build: ' + pkg.name);
  }
  const source = readJson(join(dir, 'source-audit.json'));
  assert.equal(source.sourceRevision, archive.sourceRevision);
  assert.equal(source.sha256, archive.sha256);
  const candidate = join(dir, 'candidate.crate');
  assert.equal(sha256(readFileSync(candidate)), archive.sha256, 'The audited source archive changed');
  const origin = source.origins['unicode-cldr'];
  assert(origin, 'The archive is missing its CLDR origin');
  const label = 'फाल्गुन';
  const sampleBytes = Buffer.from(label);
  const files = [cldrSource, ...origin.licenseFiles].map(path => {
    const entry = source.files.find(file => file.path === path);
    assert(entry?.origins.includes('unicode-cldr'), 'Missing CLDR source attribution for ' + path);
    const bytes = archiveMember(candidate, source.archive.replace(/\.crate$/, '') + '/' + path);
    assert.equal(bytes.length, entry.bytes);
    assert.equal(sha256(bytes), entry.sha256);
    if (path === cldrSource) assert(bytes.includes(sampleBytes), 'The CLDR sample label is missing from the archive');
    return {path, bytes: entry.bytes, sha256: entry.sha256, normalizedTextSha256: normalizedTextSha256(bytes)};
  });
  const preview = readFileSync(join(dir, application.binary));
  assert.equal(sha256(preview), application.sha256, 'The preview executable changed');
  return {archive, target, backend, buildProfile, lock, application,
    packagesCompiled: record.packages.filter(pkg => pkg.builds.some(entry => entry.index === build.index)).length,
    tzifPresent: preview.includes(tzif),
    cldr: {origin, files, sampleLabel: {text: label, present: preview.includes(sampleBytes)}},
  };
}

function menuNotices(dir, sourceRevision) {
  assert.equal(readFileSync(join(dir, 'mode.txt'), 'utf8').trim(), 'extended');
  assert.match(readFileSync(join(dir, 'consumer', 'Cargo.toml'), 'utf8'), /name = "chrovelleaf-menus-consumer"/);
  const source = readJson(join(dir, 'chrovelleaf-0.1.0', '.cargo_vcs_info.json'));
  assert.equal(source.git.sha1, sourceRevision);
  const pinned = accessKitLicenses();
  const accessKit = Object.entries(upstream).filter(([name]) => name.startsWith('accesskit_'))
    .map(([name, pin]) => {
      const root = join(dir, 'vendor', name + '-' + pin.version);
      assert.equal(readJson(join(root, '.cargo_vcs_info.json')).git.sha1, pin.commit);
      const files = pinned.map(({file, bytes, upstream: origin}) => {
        const staged = readFileSync(join(root, file));
        assert.deepEqual(staged, bytes, 'The staged AccessKit notice differs: ' + name + '/' + file);
        return {path: file, sha256: sha256(staged), upstream: origin};
      });
      return {name, version: pin.version, revision: pin.commit, archiveSha256: pin.sha256, files};
    });
  const slint = upstream['i-slint-common'];
  const fontNotice = record.packages.find(pkg => pkg.name === 'i-slint-common')?.files.find(file => file.sourcePath === interNotice);
  const stagedNotice = readFileSync(join(dir, 'vendor', 'i-slint-common-' + slint.version, interNotice));
  assert.equal(sha256(stagedNotice), fontNotice?.sha256, 'The staged Slint font notice differs from the registry record');
  return {sourceRevision, accessKit,
    slint: {name: 'i-slint-common', version: slint.version, revision: slint.commit, path: interNotice, sha256: fontNotice.sha256},
  };
}

const builds = positionals.map(localeEvidence);
assert(builds.every(build => build.archive.sha256 === builds[0].archive.sha256), 'Use one source archive per receipt');
if (values['verify-candidate']) {
  for (const [target, backend] of [['x86_64-pc-windows-msvc', 'winit'], ['x86_64-unknown-linux-gnu', 'wayland']]) {
    const profile = `date-locale/${backend} (${target})`;
    const matches = builds.filter(build => build.target === target && build.backend === backend);
    assert.equal(matches.length, 1, `Candidate verification requires exactly one ${profile} build`);
    const [build] = matches;
    const missing = [];
    if (!build.tzifPresent) missing.push('the complete TZif payload');
    if (!build.cldr.sampleLabel.present) missing.push(`the CLDR sample label ${build.cldr.sampleLabel.text}`);
    assert(!missing.length, `${profile} executable is missing ${missing.join(' and ')}`);
  }
}
const receipt = {
  builds,
  datePackages,
  tzdb: {version, path: tzifPath, bytes: tzif.length, sha256: sha256(tzif),
    notice: {path: 'tools/release-licenses/' + ianaNoticePath, sha256: ianaNoticeSha256,
      upstream: 'https://data.iana.org/time-zones/tzdb-2026f/LICENSE'}},
  menuOverlay: menuNotices(values.overlay, builds[0].archive.sourceRevision),
};
writeFileSync(values.output, JSON.stringify(receipt, null, 2) + '\n', {flag: 'wx'});
