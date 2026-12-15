// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join, relative, resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {sha256} from '../distribution/inventory.mjs';

const common = 'i-slint-common-1.19.1';
const slintRevision = '5d235f5fbf237c74d18c1c6af4dd1821fe46acd0';
const asset = 'sharedfontique/Inter-VariableFont.ttf';
const notice = asset + '.license';
const crate = 'chrovelleaf-0.1.0.crate';
const crateRoot = 'chrovelleaf-0.1.0';
const kit = 'chrovelleaf-extended-0.1.0-v1.tar.gz';
const fontSha = 'c333e1de6d6241530a473f480cd1f59a2578cd509825828b89a751c09fb9b61c';
const noticeSha = 'ca9503edfbd471111ee0beffef07104aa45c5ded6764ba3e8c1f381bcaa641c1';
const oflPath = 'LICENSES/OFL-1.1-RFN.txt';
const oflSha = '8eea8287e5876b539670cadb82e99f9a7afddec6f6730811be1daf25d2e9bcfd';
const registryPins = {
  [common]: '676891b286d16a92564780d48b8890f2eca3a49f02b5ecdaa0201e84cb9c10b0',
  'i-slint-core-1.19.1': '8764dedbc051cd5813c320dfe91e0c5be99169f171e1385c6fc183ae7e1b90ba',
  'i-slint-compiler-1.19.1': '1667da24d1930e9f28e41a987e74611c6c923598d7c67a338ed585ad8b43a900',
};
const previewPins = {
  [crate]: 'd57d3dbb4520e15d6d9bfbecf24e449068bee079ba668a46f92c4075fc240ee7',
  [kit]: '034eec86c3afe87cfbb77808630c47e1bf802d89879562f80fb7ccb627fec34e',
  'source-audit.json': 'c63430d084c01537141b56e0a0fbd06decef6fb543821b9adbddcabb0107485e',
  SHA256SUMS: 'd615d9524c39bc0e1e4b328c6a95dbf85b03f10091c41d167bfb15b769380916',
};
const latestRevision = 'abcbb4394d72be1f6e845fa1207dadeccdee3fe6';
const latestSha = '5fab572bfc9b2ec9df8fa78c1989c77d65ff8345479899c89e38d817151dafff';
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const publishedRecord = name => json(new URL('../../research/' + name + '.json', import.meta.url));
const fileBytes = (file, expected) => {
  const bytes = readFileSync(file);
  assert.equal(sha256(bytes), expected, 'SHA-256 mismatch: ' + file);
  return bytes;
};

export function fontProbes(font) {
  assert(font.length >= 12 && font.readUInt32BE(0) === 0x00010000, 'Expected a TrueType sfnt');
  const count = font.readUInt16BE(4);
  const directoryEnd = 12 + 16 * count;
  assert(directoryEnd <= font.length, 'Truncated sfnt directory');
  const tables = new Map();
  for (let index = 0; index < count; index++) {
    const at = 12 + 16 * index;
    const tag = font.toString('ascii', at, at + 4);
    const offset = font.readUInt32BE(at + 8);
    const size = font.readUInt32BE(at + 12);
    assert(!tables.has(tag), 'Duplicate sfnt table: ' + tag);
    assert(offset >= directoryEnd && offset + size <= font.length, 'Invalid sfnt table range: ' + tag);
    tables.set(tag, font.subarray(offset, offset + size));
  }
  return Object.fromEntries([['font', font], ...['glyf', 'gvar', 'name'].map(tag => {
    const bytes = tables.get(tag);
    assert(bytes?.length, 'Missing or empty sfnt table: ' + tag);
    return [tag, bytes];
  })]);
}

export function scanPayload(bytes, probes) {
  return Object.fromEntries(Object.entries(probes).map(([name, needle]) => [name, bytes.indexOf(needle)]));
}

const hasHit = offsets => Object.values(offsets).some(offset => offset !== -1);
const auditBytes = (file, expected, probes) => {
  const bytes = fileBytes(file, expected);
  return {bytes: bytes.length, sha256: expected, offsets: scanPayload(bytes, probes)};
};

export function extractPinnedGzip(archive, expected, directory) {
  fileBytes(archive, expected);
  mkdirSync(directory, {recursive: true});
  const fd = openSync(archive, 'r');
  try {
    // GNU tar does not reliably autodetect gzip when reading archive bytes from stdin.
    execFileSync('tar', ['-xzf', '-'], {cwd: directory, stdio: [fd, 'inherit', 'inherit']});
  } finally {
    closeSync(fd);
  }
}

function allFiles(root) {
  return readdirSync(root, {recursive: true, withFileTypes: true})
    .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)).sort();
}

function treeScan(root, probes) {
  const files = allFiles(root);
  const member = file => relative(root, file).split(sep).join('/');
  const fontMembers = files.filter(file => /\.(?:tt[cf]|ot[cf]|woff2?|pfa|pfb)$/i.test(file)).map(member);
  const hits = files.flatMap(file => {
    const offsets = scanPayload(readFileSync(file), probes);
    return hasHit(offsets) ? [{path: member(file), offsets}] : [];
  });
  const interNamedMembers = files.filter(file => /^(?:Inter-VariableFont\.ttf(?:\.license)?|OFL-1\.1-RFN\.txt)$/.test(basename(file)))
    .map(member);
  return {members: files.length, fontMembers, interNamedMembers, hits};
}

const embeddingFiles = [
  [common + '/sharedfontique.rs', 'shared-fontique feature: production wasm or QNX fallback and a unit-test include'],
  ['i-slint-compiler-1.19.1/typeloader.rs', 'unit-test Slint font import and filename check'],
  ['i-slint-core-1.19.1/textlayout/shaping.rs', 'test-only runtime file read'],
  ['i-slint-core-1.19.1/textlayout/sharedparley/tests.rs', 'test-only embedded font'],
];

function references(root, packages) {
  return packages.flatMap(pkg => allFiles(join(root, pkg))).filter(file => file.endsWith('.rs')).flatMap(file => {
    const lines = readFileSync(file, 'utf8').split('\n').flatMap((line, index) =>
      line.includes('Inter-VariableFont.ttf') && !line.trimStart().startsWith('//') ? [index + 1] : []);
    return lines.length ? [{path: relative(root, file).split(sep).join('/'), lines}] : [];
  });
}

function sourceAudit(input, scratch, integrated) {
  const registry = join(scratch, 'registry');
  mkdirSync(registry);
  for (const [pkg, digest] of Object.entries(registryPins)) {
    extractPinnedGzip(join(input.registry, pkg + '.crate'), digest, registry);
    const revision = json(join(registry, pkg, '.cargo_vcs_info.json')).git.sha1;
    assert.equal(revision, slintRevision, pkg + ' source revision');
  }
  const font = fileBytes(join(registry, common, asset), fontSha);
  const attribution = fileBytes(join(registry, common, notice), noticeSha);
  assert.match(attribution.toString('utf8'), /Copyright 2020 The Inter Project Authors/);
  const license = fileBytes(input.license, oflSha);
  const commonSource = readFileSync(join(registry, common, 'sharedfontique.rs'), 'utf8');
  assert.match(commonSource, /#\[cfg\(any\(target_family = "wasm", target_os = "nto"\)\)\]\s*\{\s*let data = include_bytes!/);
  assert.match(commonSource, /#\[cfg\(test\)\]\s*mod tests \{[\s\S]*fn embedded_fallback_font_is_minimal\(\) \{\s*let data = include_bytes!/);
  assert.match(readFileSync(join(registry, common, 'lib.rs'), 'utf8'), /#\[cfg\(feature = "shared-fontique"\)\]\s*pub mod sharedfontique;/);
  const expected = references(registry, Object.keys(registryPins)).sort((a, b) => a.path.localeCompare(b.path, 'en'));
  assert.deepEqual(expected.map(site => site.path), embeddingFiles.map(([path]) => path), 'Inter reference set changed');
  const sites = expected.map(({path, lines}, i) => ({
    path, lines, use: embeddingFiles[i][1], sha256: sha256(readFileSync(join(registry, path))),
  }));

  const trees = {
    integratedWindowsOverlay: join(input.integrated, 'windows-overlay', 'sources', 'vendor'),
    integratedFedoraOverlay: join(input.integrated, 'fedora-overlay', 'sources', 'vendor'),
    preview7Prepared: join(input.prepared, 'vendor'),
  };
  for (const [label, root] of Object.entries(trees)) {
    assert.equal(json(join(root, common, '.cargo_vcs_info.json')).git.sha1, slintRevision, label);
    fileBytes(join(root, common, asset), fontSha);
    fileBytes(join(root, common, notice), noticeSha);
    for (const {path, sha256: digest} of sites) fileBytes(join(root, path), digest);
    const packages = readdirSync(root, {withFileTypes: true}).filter(entry => entry.isDirectory()).map(entry => entry.name);
    assert.deepEqual(references(root, packages).sort((a, b) => a.path.localeCompare(b.path, 'en')), expected, label);
  }
  // Record copies under the upstream license filename in the verified source trees.
  const sourceTrees = {registry, ...trees};
  const sourceLicenseCopies = Object.fromEntries(Object.entries(sourceTrees).map(([label, root]) => [
    label, allFiles(root).filter(file => basename(file) === basename(oflPath))
      .map(file => ({path: relative(root, file).split(sep).join('/'), sha256: sha256(readFileSync(file))})),
  ]));
  const rows = integrated.packages.filter(row => row.name === 'i-slint-common');
  assert.equal(rows.length, 2, 'Expected both registry and overlay records');
  for (const row of rows) {
    assert.equal(row.revision, slintRevision);
    assert.equal(row.archiveSha256, registryPins[common]);
    assert.equal(row.files.find(file => file.sourcePath === notice)?.sha256, noticeSha);
  }
  return {font, report: {
    slintRevision, registryArchives: registryPins,
    asset: {path: asset, bytes: font.length, sha256: fontSha},
    notice: {path: notice, sha256: noticeSha, copyright: 'Copyright 2020 The Inter Project Authors', identifier: 'OFL-1.1-RFN'},
    license: {path: oflPath, bytes: license.length, sha256: oflSha, sourceLicenseCopies},
    embeddingSites: sites, matchingPreparedTrees: Object.keys(trees),
  }};
}

function packageAudit(input, scratch, source, probes) {
  for (const [name, digest] of Object.entries(previewPins)) fileBytes(join(input.preview, name), digest);
  const standalone = join(scratch, 'preview-stock');
  const kitTree = join(scratch, 'preview-kit');
  const embedded = join(scratch, 'preview-kit-crate');
  extractPinnedGzip(join(input.preview, crate), previewPins[crate], standalone);
  extractPinnedGzip(join(input.preview, kit), previewPins[kit], kitTree);
  fileBytes(join(kitTree, 'source-audit.json'), previewPins['source-audit.json']);
  const manifest = json(join(kitTree, 'bundle.json'));
  assert.equal(manifest.sourceRevision, source.archive.sourceRevision);
  for (const [stem, digest] of Object.entries(registryPins)) {
    assert.equal(manifest.sources.find(entry => entry.stem === stem)?.sha256, digest);
  }
  const assetReport = {
    publicAssetSha256: previewPins,
    sourceRevision: manifest.sourceRevision,
    preparedSha256: manifest.preparedSha256,
    externalRegistryInputs: manifest.sources.map(({file, sha256}) => ({file, sha256})),
    stockCrate: treeScan(join(standalone, crateRoot), probes),
    extendedKit: treeScan(kitTree, probes),
    embeddedStockCrateSha256: previewPins[crate],
  };
  extractPinnedGzip(join(kitTree, crate), previewPins[crate], embedded);
  assetReport.embeddedStockCrate = treeScan(join(embedded, crateRoot), probes);
  assert.deepEqual(assetReport.stockCrate, assetReport.embeddedStockCrate);
  return assetReport;
}

function integratedBinaries(input, integrated, probes) {
  return integrated.builds.map(record => {
    const {target, profile, archive, application} = record;
    const host = target.includes('windows') ? 'windows' : 'fedora';
    const dir = join(input.integrated, host + '-' + profile);
    const local = json(join(dir, 'build-evidence.json'));
    assert.equal(local.target, target);
    assert.equal(local.profile, profile);
    assert.deepEqual(local.archive, archive);
    assert.deepEqual(local.application, application);
    return {target, profile, archive, ...auditBytes(join(dir, application.binary), application.sha256, probes)};
  });
}

function menuBinaries(input, menu, probes) {
  return menu.targets.flatMap(({target, profiles}) => profiles.map(({profile, executable, effectiveLock}) => {
    const dir = join(input.menu[target], profile);
    const local = json(join(dir, 'build-evidence.json'));
    assert.equal(local.target, target);
    assert.equal(local.profile, profile);
    assert.deepEqual(local.archive, menu.source.archive);
    assert.equal(local.application.sha256, executable);
    assert.equal(local.lock.effective, effectiveLock);
    return {target, profile, archive: local.archive, ...auditBytes(join(dir, local.application.binary), executable, probes)};
  }));
}

function latestAudit(input, scratch, probes) {
  const {archive, binary, buildReceipt, windowReceipt} = input.latest;
  const build = json(buildReceipt);
  const window = json(windowReceipt);
  assert.equal(build.archiveSha256, latestSha);
  assert.equal(build.binarySha256, window.executableSha256);
  assert.equal(window.visible, true);
  assert.equal(window.exitCode, 0);
  const tree = join(scratch, 'latest');
  extractPinnedGzip(archive, latestSha, tree);
  assert.equal(json(join(tree, crateRoot, '.cargo_vcs_info.json')).git.sha1, latestRevision);
  return {
    archive: {sourceRevision: latestRevision, sha256: latestSha, ...treeScan(join(tree, crateRoot), probes)},
    executable: {target: build.graph.target, lockSha256: build.lockSha256,
      ...auditBytes(binary, build.binarySha256, probes)},
  };
}

function run(input, scratch) {
  const integrated = publishedRecord('release-licenses-8fb8fb9');
  const menu = publishedRecord('release-licenses-menu-release-4afdc7c');
  const {font, report} = sourceAudit(input, scratch, integrated);
  const probes = fontProbes(font);
  const prefix = Buffer.from('Inter audit control\0');
  const raw = scanPayload(Buffer.concat([prefix, font]), probes);
  assert.equal(raw.font, prefix.length);
  for (const offset of Object.values(raw)) assert(offset >= prefix.length);
  const splitTables = scanPayload(Buffer.concat([prefix, probes.name, prefix, probes.gvar, prefix, probes.glyf]), probes);
  assert.equal(splitTables.font, -1);
  assert.equal(splitTables.name, prefix.length);
  assert.equal(splitTables.gvar, 2 * prefix.length + probes.name.length);
  assert.equal(splitTables.glyf, 3 * prefix.length + probes.name.length + probes.gvar.length);
  const nativeBinary = readFileSync(input.nativePositive);
  const magic = nativeBinary.subarray(0, 4);
  const format = magic.toString('ascii', 0, 2) === 'MZ' ? 'PE' : 'ELF';
  if (format === 'PE') {
    const offset = nativeBinary.readUInt32LE(0x3c);
    assert.deepEqual(nativeBinary.subarray(offset, offset + 4), Buffer.from('PE\0\0'));
  } else {
    assert.deepEqual(magic, Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
  }
  const nativeOffsets = scanPayload(nativeBinary, probes);
  assert(nativeOffsets.font >= 0, 'Positive executable did not embed the exact font');
  assert(Object.values(nativeOffsets).every(offset => offset >= 0), 'Positive executable is missing full tables');
  const executable = {format, sha256: sha256(nativeBinary), bytes: nativeBinary.length, offsets: nativeOffsets};
  return {
    inventories: {
      integrated: 'research/release-licenses-8fb8fb9.json',
      preview7Menu: 'research/release-licenses-menu-release-4afdc7c.json',
    },
    source: report,
    probes: Object.fromEntries(Object.entries(probes).map(([key, bytes]) => [key, {bytes: bytes.length, sha256: sha256(bytes)}])),
    positiveControls: {relocatedWholeFont: raw, isolatedReorderedTablePayloads: splitTables, executable},
    preview7: packageAudit(input, scratch, menu.source, probes),
    integratedBinaries: integratedBinaries(input, integrated, probes),
    preview7MenuBinaries: menuBinaries(input, menu, probes),
    downstreamWindows: latestAudit(input, scratch, probes),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [input, output, ...extra] = process.argv.slice(2);
  assert(input && output && !extra.length, 'Usage: node inter-fallback.mjs LOCAL_INPUTS.json OUTPUT.json');
  const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-inter-'));
  try {
    const report = run(json(input), scratch);
    writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  } finally {
    rmSync(scratch, {recursive: true, force: true});
  }
}
