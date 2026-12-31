import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readPackageIdentity } from './package-identity.mjs';

const inventoryFile = 'distribution-inventory.json';
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
export function inventoryPaths(root) {
  return Object.keys(readJson(join(root, inventoryFile)).files).map(path => ({path}));
}

export function verifySourceEndings(files, listing) {
  // Cargo packages the tracked manifest as Cargo.toml.orig alongside its normalized manifest.
  const sources = new Set(files.map(({path}) => path === 'Cargo.toml.orig' ? 'Cargo.toml' : path));
  const stale = [];
  for (const record of listing.split('\0')) {
    const tab = record.indexOf('\t');
    const path = record.slice(tab + 1);
    if (sources.has(path) && /\bw\/(?:crlf|mixed)\s+attr\/.*\beol=lf\s*$/.test(record.slice(0, tab))) {
      stale.push(path);
    }
  }
  if (stale.length) throw Error('Use a fresh checkout. Expected LF in packaged sources:\n' + stale.join('\n'));
}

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

export function checkProvenance(inventory, root) {
  const locks = readJson(join(root, 'research/upstreams.json'));
  const currencyOrigin = 'unicode-icu-numeric-currency';
  const currency = inventory.origins[currencyOrigin];
  const noticePath = 'ui/generated/licenses/numeric-currency.LICENSE';
  if (currency?.license !== 'Unicode-3.0' || !currency.licenseFiles?.includes(noticePath)) {
    throw new Error(`Missing required license declaration for ${currencyOrigin}`);
  }
  const numericTable = inventory.files['ui/generated/numeric-currency.slint'];
  const numericLocales = inventory.files['ui/generated/numeric-locales.slint'];
  const notice = inventory.files[noticePath];
  if (['repository', 'version', 'commit'].some(key => currency[key] !== locks.numericCurrency[key]) ||
      inventory.referenceInputs['numeric-intl-currency']?.version !== locks.numericCurrency.chromiumVersion ||
      numericTable?.kind !== 'slint' || numericTable.optional || !numericTable.origins.includes(currencyOrigin) ||
      !numericTable.references?.includes('numeric-intl-currency') || notice?.kind !== 'license' ||
      !notice.origins.includes(currencyOrigin) || notice.textSha256 !== locks.numericCurrency.licenseTextSha256) {
    throw new Error('Missing reviewed numeric currency data, source or notice.');
  }
  const numericLocaleReference = inventory.referenceInputs['numeric-intl-locales'];
  if (numericLocaleReference?.version !== locks.numericCurrency.chromiumVersion ||
      numericLocaleReference.ambientLocale !== locks.numericCurrency.chromiumLocale ||
      numericLocales?.kind !== 'slint' || numericLocales.optional || !numericLocales.origins.includes(currencyOrigin) ||
      !numericLocales.references?.includes('numeric-intl-locales')) {
    throw new Error('Missing reviewed numeric locale data or source.');
  }
  const preferences = readJson(join(root, 'research/preferences-system-colors.json'));
  const chromium = inventory.referenceInputs['chromium-system-colors'];
  if (chromium.version !== preferences.chromium || !isDeepStrictEqual(chromium.sources, preferences.sources)) {
    throw new Error('Preference color sources disagree with the pinned browser mapping.');
  }
  for (const [origin, lock] of [
    ['react-spectrum-s2', locks.s2], ['spectrum-tokens', locks.tokens], ['unicode-cldr', locks.cldr],
  ]) {
    const source = inventory.origins[origin];
    if (source.repository !== lock.repository || source.commit !== lock.commit || source.version !== lock.version) {
      throw new Error(`Inventory source disagrees with research/upstreams.json for ${origin}`);
    }
  }
  for (const [reference, lock] of [['spectrum-2-list-view', locks.s2],
    ['notification-spectrum-2-styles', locks.s2], ['notification-spectrum-design-data', locks.tokens],
    ['react-spectrum-navigation', locks.s2], ['spectrum-navigation-tokens', locks.tokens],
    ['colors-spectrum-styles', locks.s2], ['colors-spectrum-tokens', locks.tokens],
    ['spectrum-s2-table-tree', locks.s2]]) {
    const source = inventory.referenceInputs[reference];
    if (source && ['repository', 'commit', 'version'].some(key => source[key] !== lock[key])) {
      throw new Error(`Reference source disagrees with research/upstreams.json: ${reference}`);
    }
  }
  const artwork = readJson(join(root, 'research/artwork-sources.json'));
  const {workflow} = artwork;
  const icons = inventory.origins['workflow-icons'];
  if (icons.repository !== `https://github.com/${workflow.repository}` || icons.commit !== workflow.commit) {
    throw new Error('Inventory artwork disagrees with research/artwork-sources.json');
  }
  const componentArtwork = readJson(join(root, 'research/component-artwork.json'));
  if (['repository', 'commit', 'version', 'integrity'].some(key => componentArtwork[key] !== locks.s2[key])) {
    throw new Error('Component artwork sources disagree with research/upstreams.json');
  }
  const embedded = {'ui/generated/artwork.slint': expectedArtwork(artwork)};
  for (const [path, records] of Object.entries(componentArtwork.modules)) {
    if (Object.hasOwn(inventory.files, path)) embedded[path] = records;
  }
  const notifications = 'ui/generated/notification-tokens.slint';
  if (Object.hasOwn(inventory.files, notifications)) {
    embedded[notifications] = Object.entries(readJson(join(root, 'research/notifications-artwork.json')))
      .map(([name, blob]) => ({origin: 'workflow-icons', source: `icons/assets/svg/S2_Icon_${name}_20_N.svg`, blob}));
  }
  if (!isDeepStrictEqual(inventory.embeddedArtwork, embedded)) {
    throw new Error('Embedded artwork inventory disagrees with the reviewed source pins.');
  }
  for (const [path, records] of Object.entries(embedded)) {
    const entry = inventory.files[path];
    if (!entry || !records.length || records.some(record => !entry.origins.includes(record.origin) ||
        !inventory.origins[record.origin]?.commit || !/^[0-9a-f]{40}$/.test(record.blob))) {
      throw new Error(`Missing artwork origin or source revision: ${path}`);
    }
  }
  const mandatoryLicenses = {
    chrovelleaf: ['LICENSE'],
    'react-spectrum-s2': ['ui/generated/licenses/react-spectrum-s2.LICENSE',
      'ui/generated/licenses/spectrum-artwork.NOTICE',
      ...(Object.hasOwn(embedded, 'ui/generated/number-tokens.slint')
        ? ['ui/generated/licenses/spectrum-number-artwork.NOTICE'] : [])],
    'spectrum-tokens': ['ui/generated/licenses/spectrum-tokens.LICENSE',
      'ui/generated/licenses/spectrum-tokens.COPYRIGHT'],
    'workflow-icons': ['ui/generated/licenses/spectrum-workflow-icons.LICENSE',
      'ui/generated/licenses/spectrum-artwork.NOTICE'],
    'react-aria-swatch-names': ['ui/generated/licenses/react-spectrum-s2.LICENSE'],
    'react-aria-components-swatch-names': ['ui/generated/licenses/react-spectrum-s2.LICENSE'],
    'react-stately-swatch-names': ['ui/generated/licenses/react-spectrum-s2.LICENSE'],
    'react-stately-datepicker-validation': ['ui/generated/licenses/react-spectrum-s2.LICENSE'],
  };
  for (const [origin, files] of Object.entries(mandatoryLicenses)) {
    const source = inventory.origins[origin];
    if (source?.license !== 'Apache-2.0' || files.some(file => !source.licenseFiles?.includes(file))) {
      throw new Error(`Missing required license declaration for ${origin}`);
    }
  }
  for (const path of ['src/date_locale/clock_validation.rs', 'ui/dates/pickers.slint']) {
    const entry = inventory.files[path];
    if (entry?.optional || !entry?.origins?.includes('react-stately-datepicker-validation') ||
        !entry.references?.includes('react-stately-datepicker-validation-messages')) {
      throw new Error(`Missing date picker validation message provenance for ${path}`);
    }
  }
  for (const origin of ['unicode-cldr', 'unicode-cldr-swatch-percent']) {
    const cldr = inventory.origins[origin];
    if (cldr?.license !== 'Unicode-3.0' ||
        !cldr.licenseFiles?.includes('ui/generated/licenses/unicode-cldr.LICENSE')) {
      throw new Error(`Missing required license declaration for ${origin}`);
    }
  }
  if (!inventory.files['src/date_locale/data.rs']?.origins.includes('unicode-cldr')) {
    throw new Error('Missing CLDR origin for the generated date locale subset.');
  }
  const menuSearch = inventory.files['data/menu-search-collation.postcard'];
  for (const [origin, lock] of [['unicode-cldr-menu-search', locks.menuCollation.cldr],
    ['unicode-icu-menu-search', locks.menuCollation.icu]]) {
    const source = inventory.origins[origin];
    if (source?.license !== 'Unicode-3.0' || !source.licenseFiles?.includes('data/menu-search-collation.LICENSE')) {
      throw new Error(`Missing required license declaration for ${origin}`);
    }
    if (menuSearch?.kind !== 'binary-data' || menuSearch.optional || !menuSearch.origins?.includes(origin) ||
        ['repository', 'version', 'archive'].some(key => !isDeepStrictEqual(source[key], lock[key]))) {
      throw new Error(`Missing reviewed menu search data or source: ${origin}`);
    }
  }
  for (const [path, entry] of Object.entries(inventory.files)) {
    const derived = entry.kind.startsWith('derived-') || /^ui\/generated\/.+\.slint$/.test(path);
    if ((derived || entry.textSha256 !== undefined) && !/^[0-9a-f]{64}$/.test(entry.textSha256 ?? '')) {
      throw new Error(`Missing or invalid reviewed text digest: ${path}`);
    }
    if (entry.kind === 'binary-data' && !/^[0-9a-f]{64}$/.test(entry.binarySha256 ?? '')) {
      throw new Error(`Missing or invalid reviewed binary digest: ${path}`);
    }
    if (entry.kind === 'derived-artwork' && !Object.hasOwn(embedded, path)) {
      throw new Error(`Missing reviewed artwork sources: ${path}`);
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

// Check the working copy against the shipping inventory before Cargo runs.
// The archive audit still checks the actual files extracted from the crate.
export function checkPackagedGuides(root) {
  const inventory = readJson(join(root, inventoryFile));
  const files = new Set(Object.keys(inventory.files).filter(path => !inventory.files[path].optional));
  const identity = files.has('docs/build.md') ? readPackageIdentity(root) : null;
  for (const path of files) {
    if (path.endsWith('.md')) checkReferences(path, readFileSync(join(root, path), 'utf8'), files, identity);
  }
  if (identity) checkLocalSetup(root, identity);
}

export function checkLocalSetup(root, {archive, bundle, directory, version}) {
  const read = path => readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n')
    .split(/(?=^## )/m).filter(section => !section.startsWith('## Published release documentation\n')).join('');
  const readme = read('README.md');
  const build = read('docs/build.md');
  const host = read('docs/windows-host.md');
  const section = title => build.split(/^## /m).find(part => part.startsWith(title + '\n')) ?? '';
  const firstWindow = section('Build the first window');
  const archiveSetup = section('Use the release archive');
  // A GitHub-only release shows the local pin in both guides. Frozen
  // registry-preparation packages also carry a separate registry example.
  const registry = section('Use a registry dependency');
  const registryLine = `chrovelleaf = { version = "=${version}", default-features = false }`;
  const localLine = `chrovelleaf = { path = "../${directory}", version = "=${version}", default-features = false }`;
  if (/^chrovelleaf\s*=/m.test(registry)) {
    for (const [path, text] of [['docs/build.md', registry], ['README.md', readme]]) {
      const lines = text.match(/^chrovelleaf\s*=.+$/gm);
      if (lines?.length !== 1 || lines[0].trim() !== registryLine) {
        throw Error(`Registry setup in ${path} must use the exact Cargo version and no path.`);
      }
    }
  } else if (registry || /^chrovelleaf\s*=/m.test(readme)) {
    const lines = readme.match(/^chrovelleaf\s*=.+$/gm);
    if (lines?.length !== 1 || lines[0].trim() !== localLine) {
      throw Error('Archive setup in README.md must match the local dependency and exact version.');
    }
  }
  const windowsHost = host.match(/^chrovelleaf\s*=.+$/gm);
  if (windowsHost?.length !== 1 || windowsHost[0].trim() !==
      `chrovelleaf = { path = "../${directory}", version = "=${version}", default-features = false, features = ["windows-host"] }`) {
    throw Error('The Windows runtime and build script must use the same versioned local package.');
  }
  const dependency = firstWindow.match(/^chrovelleaf\s*=.+$/gm);
  if (dependency?.length !== 1 || dependency[0].trim() !== localLine) {
    throw Error(`First-window setup must use the local ${directory} dependency and exact Cargo version.`);
  }
  if (!readme.includes('](docs/build.md#build-the-first-window)') || !readme.includes(`\`${archive}\``)) {
    throw Error(`README must link to the local first-window setup and name ${archive}.`);
  }
  if (!archiveSetup.includes(`$archive = '${archive}'\n`) || !archiveSetup.includes(`tar -xf ${archive}\n`) ||
      !archiveSetup.includes(`\`${bundle}\``)) {
    throw Error(`Archive setup must name ${archive} and ${bundle}.`);
  }
  if (!archiveSetup.includes('SHA256SUMS') || /\b[0-9a-f]{64}\b/i.test(archiveSetup)) {
    throw Error('Archive setup must use a separate SHA256SUMS without embedding a release checksum.');
  }

  for (const [path, localSetup] of [['README.md', readme], ['docs/build.md', build], ['docs/windows-host.md', host]]) {
    const files = localSetup.match(/chrovelleaf-(?:extended-)?\d[\w.+-]*\.(?:crate|tar\.gz)\b/g) ?? [];
    const stale = files.find(name => name !== archive && name !== bundle);
    if (stale) throw Error(`Stale archive in local setup in ${path}: ${stale}`);

    const releases = localSetup.matchAll(/https:\/\/github\.com\/recelilious\/chrovelleaf\/releases\/(?:download|tag)\/v([\w.+-]+)/g);
    for (const [, release] of releases) {
      if (release !== version) throw Error(`Stale release link in local setup in ${path}: v${release}`);
    }
    if (/https:\/\/github\.com\/recelilious\/chrovelleaf\/releases\/latest\b/.test(localSetup)) {
      throw Error(`Unversioned release link in local setup in ${path}. Use the matching version or a local archive.`);
    }
    if (/https:\/\/recelilious\.github\.io\/chrovelleaf\//.test(localSetup)) {
      throw Error(`Published website link in local setup in ${path}. Use a separate published release documentation section.`);
    }
    if (/https:\/\/github\.com\/recelilious\/chrovelleaf\/tree\/[^/]+\/examples\/(?:consumer|windows-host)\b/.test(localSetup)) {
      throw Error(`External checkout example in local setup in ${path}. Use the matching source checkout.`);
    }
  }
}

function checkReferences(path, contents, files, identity) {
  if (identity && path.endsWith('.md')) {
    for (const line of contents.split('\n')) {
      if (!/\bnode tools\/[\w/-]+\.mjs\b|\btar -xf\b/.test(line)) continue;
      for (const name of line.match(/chrovelleaf-\d[\w.+-]*\.crate\b/g) ?? []) {
        if (name !== identity.archive) throw Error(`Stale archive in ${path}: ${name}, expected ${identity.archive}`);
      }
    }
  }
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
  if (readPackageIdentity(root).directory !== archiveRoot) {
    throw Error('The archive root and checkout Cargo version differ. Use the matching checkout.');
  }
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

  const packageDirectory = join(scratch, archiveRoot);
  const identity = readPackageIdentity(packageDirectory);
  if (identity.directory !== archiveRoot) throw Error('The archive root and Cargo version differ.');
  if (readPackageIdentity(packageDirectory, 'Cargo.toml.orig').version !== identity.version) {
    throw Error('The packaged Cargo manifests disagree about the version.');
  }
  checkLocalSetup(packageDirectory, identity);
  const lock = readFileSync(join(packageDirectory, 'Cargo.lock'), 'utf8');
  const versions = [...lock.matchAll(/^name = "chrovelleaf"\r?\nversion = "([^"]+)"$/gm)].map(match => match[1]);
  if (versions.length !== 1 || versions[0] !== identity.version) throw Error('The archive and lockfile Cargo versions differ.');

  const files = new Set(names);
  const entries = names.sort().map(path => {
    const {kind, origins, textSha256, binarySha256, references} = inventory.files[path];
    const bytes = readFileSync(join(scratch, archiveRoot, path));
    const digest = sha256(bytes);
    if (textSha256 && normalizedTextSha256(bytes) !== textSha256) {
      throw new Error(`Reviewed content digest mismatch: ${path}`);
    }
    if (binarySha256 && digest !== binarySha256) {
      throw new Error(`Reviewed content digest mismatch: ${path}`);
    }
    const text = bytes.toString('utf8');
    if (path === inventoryFile && !isDeepStrictEqual(JSON.parse(text), inventory)) {
      throw new Error('Archive and checkout distribution inventories differ. Use the checkout for the archive source revision.');
    }
    checkReferences(path, text, files, identity);
    return {path, kind, origins, ...(references ? {references} : {}), bytes: bytes.length, sha256: digest};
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
    defaultRuntimeFeatures: inventory.defaultRuntimeFeatures,
    runtimeFeatureGroups: inventory.runtimeFeatureGroups,
    runtimeFeatures: inventory.runtimeFeatures,
    embeddedArtwork: inventory.embeddedArtwork,
  };
}
