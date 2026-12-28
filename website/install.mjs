// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {assertReleaseReferences, repo} from './publication.mjs';

export const publicSite = 'https://recelilious.github.io/chrovelleaf/';

export function cargoPin(active, fromArchive) {
  const path = fromArchive ? `path = "../${active.directory}", ` : '';
  return `chrovelleaf = { ${path}version = "=${active.version}", default-features = false }`;
}

export function registryAvailability(active) {
  return active.preview
    ? `Chrovelleaf ${active.version} is unavailable from crates.io and GitHub Releases. This is a local candidate preview.`
    : `Chrovelleaf ${active.version} is available from crates.io.`;
}

export function rebaseLesson(text, active) {
  if ((!active.preview && !active.registryUpload) || !active.previous) return text;
  const {releaseLabel: previous, revision, evidence} = active.previous;
  return text.replaceAll(revision, active.revision).replaceAll(evidence, active.evidence)
    .replaceAll(`${previous} verification`, `${active.releaseLabel} verification`)
    .replaceAll(`Keep the ${previous} archive, Slint`, 'Keep the pinned Chrovelleaf dependency, Slint')
    .replaceAll(`lesson uses ${previous}`, `lesson uses ${active.releaseLabel}`)
    .replaceAll(`Explore in ${previous}`, `Explore in ${active.releaseLabel}`)
    .replaceAll(`See all ${previous} imports`, `See all ${active.releaseLabel} imports`)
    .replaceAll(`Find another ${previous} control`, `Find another ${active.releaseLabel} control`)
    .replaceAll(`The ${previous} distribution guide`, `The ${active.releaseLabel} distribution guide`);
}

export function firstWindowLesson(text, active) {
  if (!active.preview && !active.registryUpload) return text;
  const previous = rebaseLesson(text, active);
  const shell = ['cargo new --bin spectrum-example', 'cd spectrum-example', 'mkdir ui'];
  if (active.preview) shell.unshift(`tar -xf ${active.archiveName}`);
  const source = `[Frozen source revision](${repo}/commit/${active.revision})`;
  const setup = active.preview
    ? `> ${registryAvailability(active)}\n\n` +
      `Use the local candidate \`${active.archiveName}\` and matching \`SHA256SUMS\` supplied with the preview. Its SHA-256 is \`${active.digest}\`. Verify it before extracting. ${source}\n\n` +
      `After registry publication, the exact build dependency will be \`${cargoPin(active, false)}\`. For public downloads now, use the [published ${active.previous.version} guide](${publicSite}guides/first-window/).`
    : `${registryAvailability(active)} Use the exact build dependency below.\n\n` +
      `For a local archive, download [\`${active.archiveName}\`](${active.archive}${active.archiveName}) and [SHA256SUMS](${active.archive}SHA256SUMS). The archive SHA-256 is \`${active.digest}\`. Verify it before running \`tar -xf ${active.archiveName}\`. Keep the app beside the extracted \`${active.directory}\` directory. Use \`${cargoPin(active, true)}\` in place of the registry entry. ${source}`;
  const section = /^## 1\. [^\n]+\n[\s\S]*?(?=^## 2\. )/m;
  const dependency = /^chrovelleaf\s*=\s*\{[^}\r\n]+\}/m;
  assert(section.test(previous) && dependency.test(previous), 'Expected the first-window setup and inline Cargo dependency');
  return previous.replace(section, () => `## 1. Create a ${active.version} app\n\n${setup}\n\n\`\`\`sh\n${shell.join('\n')}\n\`\`\`\n\n`)
    .replace(dependency, () => cargoPin(active, active.preview))
    .replace("Registering the archive's library path", 'Registering the package library path');
}

export function assertRegistryLesson(text, active) {
  assertReleaseReferences(text, active, 'Registry setup');
  for (const expected of [registryAvailability(active), active.archiveName, active.digest, active.revision,
    cargoPin(active, false)]) {
    assert(text.includes(expected), 'Missing registry setup value: ' + expected);
  }
  assert(text.includes('\n' + cargoPin(active, active.preview) + '\n'), 'Wrong primary Chrovelleaf dependency');
  if (!active.preview) {
    assert(text.includes(cargoPin(active, true)), 'Missing exact archive fallback');
    assert(text.includes(active.archive + active.archiveName) && text.includes(active.archive + 'SHA256SUMS'), 'Missing linked archive fallback');
  }
}
