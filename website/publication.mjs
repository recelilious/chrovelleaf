// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {packageIdentity} from '../tools/distribution/package-identity.mjs';

export const repo = 'https://github.com/recelilious/chrovelleaf';

// Keep the public RC2 guidance accurate while stable downloads are staged.
export function windowsGuidance(version) {
  if (/^0\.(?:0\.|1\.0-)/.test(version)) return {
    focus: 'a decorative image',
    fallback: 'Unknown custom items and fields wholly outside a Flickable can still fall back to ordinary Tab traversal.',
    regression: 'rc2-regression-with-a-decorative-image',
    table: 'Both profiles lack UI Automation Table and TableItem patterns and the AT-SPI Table interface.',
  };
  return {
    focus: 'a decorative image or path and reach a field that a scroller can reveal',
    fallback: 'Unknown custom items may still fall back to ordinary Tab traversal.',
    regression: 'reverse-traversal-through-paths-and-scroll-clips',
    table: 'On Windows, the extended TableView exposes realized headers through UI Automation Table and TableItem. Query the current cells again after scrolling. Stock uses visible labels. Neither TableView profile exposes the AT-SPI Table interface.',
  };
}

function label(version) {
  const match = /^\d+\.\d+\.\d+-(rc|beta|preview)\.(\d+)$/.exec(version);
  if (!match) return version;
  const [, stage, number] = match;
  return {rc: 'RC', beta: 'Beta ', preview: 'Preview '}[stage] + number;
}

export function selectPublishedRelease(schedule) {
  const published = Object.values(schedule).flatMap(record => {
    const candidate = record?.candidate;
    const publication = record?.publication ?? record?.release;
    if (candidate?.published !== true || publication?.status !== 'published') return [];
    const publishedAt = Date.parse(publication.publishedAt);
    assert(Number.isFinite(publishedAt), 'Missing publication date for ' + candidate.version);
    return [{candidate, publication, publishedAt, legacy: !record.publication}];
  }).sort((a, b) => b.publishedAt - a.publishedAt);
  assert(published.length, 'No published site release in project/schedule.json');
  const [{candidate, publication, publishedAt}, next] = published;
  assert(next?.publishedAt !== publishedAt, 'Ambiguous site release publication date');
  const {version, directory, archive: archiveName, bundle: bundleName} = packageIdentity(candidate.version);
  assert.equal(candidate.acceptance?.result, 'passed', 'Published release acceptance');
  const tag = 'v' + version;
  const release = repo + '/releases/tag/' + tag;
  assert.equal(publication.url, release, 'Published release URL must match ' + tag);
  if (publication.tagName !== undefined) assert.equal(publication.tagName, tag, 'Published release tag');
  assert.equal(publication.prerelease, version.split('+')[0].includes('-'), 'Published prerelease flag');
  const {revision, sha256} = candidate;
  assert.match(revision ?? '', /^[a-f0-9]{40}$/, 'Published source revision');
  const digest = sha256?.[archiveName], bundleDigest = sha256?.[bundleName];
  assert.match(digest ?? '', /^[a-f0-9]{64}$/, 'Missing published digest for ' + archiveName);
  assert.match(bundleDigest ?? '', /^[a-f0-9]{64}$/, 'Missing published digest for ' + bundleName);
  assert.match(publication.releaseNotes ?? '', /^docs\/[\w/-]+\.md$/, 'Published release notes path');
  const notesRoot = repo + '/blob/main/';
  const evidence = candidate.acceptance.evidence;
  assert(evidence, 'Published acceptance evidence');
  return {version, directory, archiveName, bundleName, tag, release, revision, digest, bundleDigest,
    releaseLabel: label(version), archive: repo + '/releases/download/' + tag + '/',
    evidence: new URL(evidence, notesRoot).href, releaseNotes: notesRoot + publication.releaseNotes,
    source: repo + '/blob/' + revision + '/',
    history: published.map(({candidate, legacy}) => ({label: label(candidate.version), legacy}))};
}

export function assertReleaseReferences(text, active, location) {
  const assets = [active.archiveName, active.bundleName, 'SHA256SUMS', 'source-audit.json'];
  for (const [link] of text.matchAll(/https?:\/\/github\.com\/recelilious\/chrovelleaf\/releases\/(?:tag|download)\/[^\s`"'<>()[\]]+/g)) {
    const [kind, tag, asset, ...rest] = new URL(link).pathname.split('/').slice(4).map(decodeURIComponent);
    assert.equal(tag, active.tag, location + ' release tag in ' + link);
    if (kind === 'download') assert(assets.includes(asset) && !rest.length, location + ' release asset in ' + link);
  }
  for (const [filename] of text.matchAll(/\bchrovelleaf-[\da-z+.-]+\.(?:crate|tar\.gz)\b/gi)) {
    assert(assets.includes(filename), location + ' release filename ' + filename);
  }
}

export function assertFirstWindowRelease(lesson, active) {
  const name = 'First-Window.md';
  assertReleaseReferences(lesson, active, name);
  for (const required of [active.archive + active.archiveName, active.archive + 'SHA256SUMS', active.digest, active.revision]) {
    assert(lesson.includes(required), name + ' must link to the published release: ' + required);
  }
  const dependencies = [...lesson.matchAll(/^chrovelleaf\s*=\s*\{([^}\r\n]*)\}/gm)];
  assert(dependencies.length, name + ' must pin the Chrovelleaf Cargo dependency');
  for (const [, options] of dependencies) {
    assert.equal(/(?:^|,)\s*path\s*=\s*"([^"]+)"/.exec(options)?.[1], '../' + active.directory, name + ' Cargo path');
    assert.equal(/(?:^|,)\s*version\s*=\s*"([^"]+)"/.exec(options)?.[1], '=' + active.version, name + ' exact Cargo version');
  }
}

export const sectionId = title => title.toLowerCase().replace(/^\d+\. /, '').replace(/[^a-z0-9]+/g, '-').replace(/-$/, '');
const downloadId = label => sectionId('Download ' + label + ' and create an app');
const upgradeId = label => sectionId('Upgrading to ' + label);

export function releaseAnchors(active) {
  const legacy = ['Preview 8', 'Beta 1', 'Beta 2'].flatMap(label => [downloadId(label), '1-' + downloadId(label)]);
  return {
    downloadAliases: [...new Set([...legacy, ...active.history.map(entry => downloadId(entry.label))])],
    upgrade: upgradeId(active.releaseLabel),
    upgradeAliases: [...new Set(['upgrading-from-preview-8', 'upgrading-to-beta-2',
      ...active.history.filter(entry => !entry.legacy).map(entry => upgradeId(entry.label))])]
      .filter(id => id !== upgradeId(active.releaseLabel)),
  };
}

export function preserveDownloadAnchors(html, {downloadAliases}) {
  const first = /<h2>(.*?)<\/h2>/.exec(html);
  assert(first, 'Expected the first window download heading');
  const current = sectionId(first[1]);
  const missing = downloadAliases.filter(id => id !== current && !html.includes('id="' + id + '"'));
  return html.replace(first[0], heading => missing.map(id => `<a id="${id}"></a>`).join('') + heading);
}
