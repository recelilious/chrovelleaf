import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const inventoryFile = 'distribution-inventory.json';
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const normalized = bytes => bytes.toString('utf8').replaceAll('\r\n', '\n');
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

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

function expectedArtwork(root) {
  const artwork = readJson(join(root, 'research/artwork-sources.json'));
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
  for (const [origin, lock] of [['react-spectrum-s2', locks.s2], ['spectrum-tokens', locks.tokens]]) {
    const source = inventory.origins[origin];
    if (source.repository !== lock.repository || source.commit !== lock.commit || source.version !== lock.version) {
      throw new Error(`Inventory source disagrees with research/upstreams.json for ${origin}`);
    }
  }
  const {workflow} = readJson(join(root, 'research/artwork-sources.json'));
  const icons = inventory.origins['workflow-icons'];
  if (icons.repository !== `https://github.com/${workflow.repository}` || icons.commit !== workflow.commit ||
      !isDeepStrictEqual(inventory.embeddedArtwork['ui/generated/artwork.slint'], expectedArtwork(root))) {
    throw new Error('Inventory artwork disagrees with research/artwork-sources.json');
  }
  for (const [path, entry] of Object.entries(inventory.files)) {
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
    if (!member.startsWith(archiveRoot + '/')) throw new Error(`Unexpected archive root: ${member}`);
    return member.slice(archiveRoot.length + 1);
  });
  checkMembers(inventory.files, names);
  if (listing('-tvf').some(entry => !entry.startsWith('-'))) throw new Error('The crate must contain only regular files.');
  command('tar', ['-xf', archive, '-C', scratch], root);

  const files = new Set(names);
  const entries = names.sort().map(path => {
    const {kind, origins, textSha256} = inventory.files[path];
    const bytes = readFileSync(join(scratch, archiveRoot, path));
    const text = normalized(bytes);
    if (textSha256 && sha256(text) !== textSha256) throw new Error(`Licensed text changed: ${path}`);
    if (path === inventoryFile && !isDeepStrictEqual(JSON.parse(text), inventory)) {
      throw new Error('Archive and checkout distribution inventories differ.');
    }
    checkReferences(path, text, files);
    return {path, kind, origins, bytes: bytes.length, sha256: sha256(bytes)};
  });
  return {
    archive: archiveRoot + '.crate',
    sha256: sha256(readFileSync(archive)),
    files: entries,
    origins: inventory.origins,
    embeddedArtwork: inventory.embeddedArtwork,
  };
}
