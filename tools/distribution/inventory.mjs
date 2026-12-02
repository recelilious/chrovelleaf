import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const inventoryFile = 'distribution-inventory.json';
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// Latin-1 maps each byte directly. The digest ignores CRLF and LF differences only.
export const normalizedTextSha256 = bytes =>
  sha256(Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1'));

export function checkMembers(expected, members) {
  const names = new Set();
  for (const name of members) {
    if (!Object.hasOwn(expected, name) || names.has(name)) throw new Error(`Unexpected or duplicate crate member: ${name}`);
    names.add(name);
  }
  for (const [name, entry] of Object.entries(expected)) {
    if (!entry.optional && !names.has(name)) throw new Error(`Missing from crate archive: ${name}`);
  }
}

function expectedArtwork(artwork) {
  return [
    ...Object.entries(artwork.workflow.files).map(([name, blob]) => ({
      origin: 'workflow-icons', source: `icons/assets/svg/S2_Icon_${name}_20_N.svg`, blob,
    })),
    ...Object.entries(artwork.ui.files).map(([name, blob]) => ({
      origin: 'react-spectrum-s2', source: `packages/@react-spectrum/s2/ui-icons/${name}`, blob,
    })),
  ];
}

function checkProvenance(inventory, root) {
  const locks = readJson(join(root, 'research/upstreams.json'));
  const preferences = readJson(join(root, 'research/preferences-system-colors.json'));
  const chromium = inventory.referenceInputs['chromium-system-colors'];
  if (chromium.version !== preferences.chromium || !isDeepStrictEqual(chromium.sources, preferences.sources)) {
    throw new Error('Preference color sources disagree with the pinned browser mapping.');
  }
  for (const [origin, lock] of [['react-spectrum-s2', locks.s2], ['spectrum-tokens', locks.tokens]]) {
    const source = inventory.origins[origin];
    if (source.repository !== lock.repository || source.commit !== lock.commit || source.version !== lock.version) {
      throw new Error(`Inventory source disagrees with research/upstreams.json for ${origin}`);
    }
  }
  const artwork = readJson(join(root, 'research/artwork-sources.json'));
  const {workflow} = artwork;
  const icons = inventory.origins['workflow-icons'];
  if (icons.repository !== `https://github.com/${workflow.repository}` || icons.commit !== workflow.commit ||
      !isDeepStrictEqual(inventory.embeddedArtwork['ui/generated/artwork.slint'], expectedArtwork(artwork))) {
    throw new Error('Inventory artwork disagrees with research/artwork-sources.json');
  }
  for (const [path, entry] of Object.entries(inventory.files)) {
    const derived = entry.kind.startsWith('derived-') || /^ui\/generated\/.+\.slint$/.test(path);
    if ((derived || entry.textSha256 !== undefined) && !/^[0-9a-f]{64}$/.test(entry.textSha256 ?? '')) {
      throw new Error(`Missing or invalid reviewed text digest: ${path}`);
    }
    for (const reference of entry.references ?? []) {
      if (!Object.hasOwn(inventory.referenceInputs, reference)) throw new Error(`Unknown reference for ${path}: ${reference}`);
    }
    for (const origin of entry.origins) {
      const licenseFiles = inventory.origins[origin]?.licenseFiles;
      if (!licenseFiles?.length ||
          licenseFiles.some(file => !inventory.files[file]?.textSha256 || inventory.files[file].optional)) {
        throw new Error(`Missing mandatory license files for ${path} (${origin})`);
      }
    }
  }
}

function checkReferences(path, contents, files) {
  if (path.endsWith('.md')) {
    for (const [, link] of contents.matchAll(/\]\(([^\s)]+)\)/g)) {
      if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(link)) continue;
      const destination = posix.join(posix.dirname(path), decodeURIComponent(link.split('#')[0]));
      const directory = destination.replace(/\/$/, '') + '/';
      if (!files.has(destination) && ![...files].some(entry => entry.startsWith(directory))) {
        throw new Error(`Missing packaged link from ${path}: ${link}`);
      }
    }
  }
  if (path.endsWith('.slint')) {
    for (const [, image, font] of contents.matchAll(/@image-url\(\s*"([^"]+)"|\bimport\s+"([^"]+)"\s*;/g)) {
      const source = image ?? font;
      const destination = posix.join(posix.dirname(path), source);
      if (!files.has(destination)) throw new Error(`Missing packaged resource from ${path}: ${source}`);
    }
  }
}

export function inspectArchive(archive, archiveRoot, root, scratch, command) {
  const inventory = readJson(join(root, inventoryFile));
  checkProvenance(inventory, root);
  const listing = flag => command('tar', [flag, archive], root, {capture: true}).trim().split(/\r?\n/);
  const names = listing('-tf').map(member => {
    if (!member.startsWith(archiveRoot + '/')) {
      throw new Error(`Unexpected archive root in ${member}. Expected ${archiveRoot}; use the matching checkout.`);
    }
    return member.slice(archiveRoot.length + 1);
  });
  checkMembers(inventory.files, names);
  if (listing('-tvf').some(entry => !entry.startsWith('-'))) throw new Error('The crate must contain only regular files.');
  command('tar', ['-xf', archive, '-C', scratch], root);

  const files = new Set(names);
  const entries = names.sort().map(path => {
    const {kind, origins, textSha256, references} = inventory.files[path];
    const bytes = readFileSync(join(scratch, archiveRoot, path));
    if (textSha256 && normalizedTextSha256(bytes) !== textSha256) {
      throw new Error(`Reviewed content digest mismatch: ${path}`);
    }
    const text = bytes.toString('utf8');
    if (path === inventoryFile && !isDeepStrictEqual(JSON.parse(text), inventory)) {
      throw new Error('Archive and checkout distribution inventories differ. Use the checkout for the archive source revision.');
    }
    checkReferences(path, text, files);
    return {path, kind, origins, ...(references ? {references} : {}), bytes: bytes.length, sha256: sha256(bytes)};
  });
  const vcs = files.has('.cargo_vcs_info.json')
    ? readJson(join(scratch, archiveRoot, '.cargo_vcs_info.json')).git : null;
  return {
    archive: archiveRoot + '.crate',
    sourceRevision: vcs?.sha1 ?? null,
    sha256: sha256(readFileSync(archive)),
    files: entries,
    origins: inventory.origins,
    referenceInputs: inventory.referenceInputs,
    runtimeFeatures: inventory.runtimeFeatures,
    embeddedArtwork: inventory.embeddedArtwork,
  };
}
