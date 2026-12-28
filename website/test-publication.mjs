// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {packageIdentity} from '../tools/distribution/package-identity.mjs';
import {assertRegistryLesson, cargoPin, firstWindowLesson} from './install.mjs';
import {assertFirstWindowRelease, assertReleaseReferences, preserveDownloadAnchors, releaseAnchors, repo,
  selectCandidatePreview, selectPublishedRelease, windowsGuidance} from './publication.mjs';

const schedule = JSON.parse(readFileSync(new URL('../project/schedule.json', import.meta.url), 'utf8'));
const {rc1, beta1, beta2} = schedule;
const historical = {rc1, beta1, beta2};
const addRelease = (version, publishedAt, prerelease, published = true) => {
  const {archive, bundle} = packageIdentity(version);
  return {
    candidate: {version, published, revision: '2'.repeat(40), sha256: {[archive]: 'a'.repeat(64), [bundle]: 'b'.repeat(64)},
      acceptance: {result: 'passed', evidence: 'docs/release.md#frozen-candidate'}},
    publication: {publishedAt, prerelease, status: published ? 'published' : 'draft',
      url: repo + '/releases/tag/v' + version, releaseNotes: 'docs/release-notes.md'},
  };
};
const rc2 = addRelease('0.1.0-rc.2', '2026-12-28T10:00:00Z', true);
const stable = addRelease('0.1.0', '2026-12-29T10:00:00Z', false);

test('Windows instructions switch with the published tag', () => {
  const old = windowsGuidance(selectPublishedRelease({rc2}).version);
  const current = windowsGuidance(selectPublishedRelease({stable, rc2}).version);
  assert.match(old.table, /Both profiles lack/);
  assert.match(old.regression, /^rc2-/);
  assert.match(current.table, /extended TableView exposes realized headers/);
  assert.match(current.focus, /scroller/);
  assert.equal(current.regression, 'reverse-traversal-through-paths-and-scroll-clips');
});

test('Pages follows the dated accepted publication and ignores a developing candidate', () => {
  const local = addRelease('0.1.0-rc.2', '2026-12-28T10:00:00Z', true, false);
  const current = selectPublishedRelease({rc2: local, ...historical});
  assert.equal(current.releaseLabel, 'RC1');
  assert.equal(current.revision, '85367d700b3e9ea3094392738245a1bcdb1060a7');
  assert.equal(current.release, rc1.publication.url);
  assert.equal(current.releaseNotes, repo + '/blob/main/' + rc1.publication.releaseNotes);
  assert.equal(selectPublishedRelease({...historical, rc2}).releaseLabel, 'RC2');
  assert.equal(selectPublishedRelease({stable, rc2, ...historical}).releaseLabel, '0.1.0');

  const wrongPublication = {...rc2, publication: {...rc2.publication, url: rc1.publication.url}};
  assert.throws(() => selectPublishedRelease({...historical, wrongPublication}), /Published release URL/);
  const wrongDigest = {...rc2, candidate: {...rc2.candidate, sha256: stable.candidate.sha256}};
  assert.throws(() => selectPublishedRelease({...historical, wrongDigest}), /Missing published digest/);
});

test('guide validation accepts stable and prerelease asset names and rejects stale pins and links', () => {
  for (const active of [selectPublishedRelease(historical), selectPublishedRelease({rc2, ...historical}),
    selectPublishedRelease({stable, ...historical})]) {
    const setup = [
      `[Stock](${active.archive}${active.archiveName})`, `[Extended](${active.archive}${active.bundleName})`,
      `[SHA256SUMS](${active.archive}SHA256SUMS)`, `[Release](${active.release})`,
      `${active.revision} ${active.digest}`, `tar -xf ${active.archiveName}`,
      `chrovelleaf = { path = "../${active.directory}", version = "=${active.version}" }`,
    ].join('\n');
    assertFirstWindowRelease(setup, active);
    const other = active.version === '0.1.0' ? '0.1.0-rc.1' : '0.1.0';
    assert.throws(() => assertReleaseReferences(`[Drop](${active.archive.replace(active.tag, 'v' + other)}SHA256SUMS)`, active, 'probe'), /release tag/);
    assert.throws(() => assertReleaseReferences(`[Drop](${active.archive}chrovelleaf-${other}.crate)`, active, 'probe'), /release asset/);
    assert.throws(() => assertReleaseReferences(`tar -xf chrovelleaf-extended-${other}-v1.tar.gz`, active, 'probe'), /release filename/);
    assert.throws(() => assertFirstWindowRelease(setup.replace('version = "=' + active.version, 'version = "=' + other), active), /exact Cargo version/);
    assert.throws(() => assertFirstWindowRelease(setup.replace('../' + active.directory, '../chrovelleaf-' + other), active), /Cargo path/);
  }
});

test('future releases retain published anchors and select the new canonical upgrade link', () => {
  const current = releaseAnchors(selectPublishedRelease(historical));
  assert.deepEqual(current.upgradeAliases, ['upgrading-from-preview-8', 'upgrading-to-beta-2']);
  const preview = '<a id="download-preview-8-and-create-an-app"></a>';
  const active = releaseAnchors(selectPublishedRelease({stable, rc2, ...historical}));
  const markup = preserveDownloadAnchors(preview + '<h2>1. Download 0.1.0 and create an app</h2>', active);
  for (const id of ['1-download-preview-8-and-create-an-app', 'download-beta-1-and-create-an-app',
    'download-beta-2-and-create-an-app', 'download-rc1-and-create-an-app', 'download-rc2-and-create-an-app']) {
    assert(markup.includes(`id="${id}"`), id);
  }
  assert.equal(markup.split(preview).length, 2);
  assert(!markup.includes('id="download-0-1-0-and-create-an-app"'), 'heading supplies the current anchor');
  assert.equal(active.upgrade, 'upgrading-to-0-1-0');
  assert(active.upgradeAliases.includes('upgrading-to-rc1'));
  assert(active.upgradeAliases.includes('upgrading-to-rc2'));
});

test('0.1.1 registry guidance stays private until publication and retains the local archive fallback', () => {
  const local = addRelease('0.1.1', '2026-12-30T10:00:00Z', false, false);
  const inputs = {stable, release011: local};
  const archive = selectPublishedRelease(inputs);
  assert.equal(archive.version, '0.1.0');
  assert.equal(archive.registryUpload, false);

  const template = `# Build your first window

Linux is Beta, with 0.1.0 checks on WSLg Wayland and XWayland.

## 1. Download 0.1.0 and create an app

[Stock](${archive.archive}${archive.archiveName})

## 2. Pin Slint

\`\`\`toml
[build-dependencies]
${cargoPin(archive, true)}
slint-build = "=1.19.1"
\`\`\`

## 3. Build the UI
Register chrovelleaf::library_paths().
`;
  assert.equal(firstWindowLesson(template, archive), template);
  const staged = selectCandidatePreview(inputs);
  const preview = firstWindowLesson(template, staged);
  assertRegistryLesson(preview, staged);
  assert.match(preview, /0\.1\.0 checks on WSLg/);
  assert.equal(staged.evidence, repo + '/blob/main/docs/release-011.md#frozen-candidate');
  assert.match(preview, /unavailable from crates\.io and GitHub Releases/);
  assert.match(preview, /tar -xf chrovelleaf-0\.1\.1\.crate/);
  assert.match(preview, /published 0\.1\.0 guide/);
  assert(!preview.includes(repo + '/releases/'));
  assert.throws(() => assertReleaseReferences(repo + '/releases/download/v0.1.1/chrovelleaf-0.1.1.crate', staged, 'candidate'),
    /unpublished candidate release/);

  const release011 = {...local, candidate: {...local.candidate, published: true},
    publication: {...local.publication, status: 'published', registryUpload: true}};
  const registry = selectPublishedRelease({stable, release011});
  assert.equal(registry.version, '0.1.1');
  assert.equal(registry.registryUpload, true);
  const guide = firstWindowLesson(template, registry);
  assertRegistryLesson(guide, registry);
  assert.match(guide, /available from crates\.io/);
  assert(guide.includes('slint-build = "=1.19.1"'));
  assert.throws(() => assertRegistryLesson(guide.replace(cargoPin(registry, false),
    cargoPin(registry, false).replace('default-features = false', 'default-features = true')), registry), /registry setup value/);
  assert.throws(() => selectCandidatePreview({stable, release011}), /unpublished 0\.1\.1 candidate/);
});
