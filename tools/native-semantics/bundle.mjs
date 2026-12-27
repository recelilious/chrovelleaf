// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {constants, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {archiveIdentity} from '../distribution/package-identity.mjs';
import {bundleGuide} from './bundle-guide.mjs';
import {cachedRegistryArchives, prepareSources, registrySources, windowsPacketWinit} from './sources.mjs';
import {bundledInterFontLicense, bundleFiles, digest, format, treeDigest} from './workspace.mjs';

const {values: {'divider-placement': dividerPlacement, 'windows-unicode-packets': windowsUnicodePackets, 'fast-rendering': fastRendering,
  'incremental-text': incrementalText},
  positionals: [archiveArg, outputArg, candidateArg, ...extra]} = parseArgs({allowPositionals: true,
  options: {'divider-placement': {type: 'boolean'}, 'windows-unicode-packets': {type: 'boolean'}, 'fast-rendering': {type: 'boolean'},
    'incremental-text': {type: 'boolean'}}});
assert(archiveArg && outputArg && !extra.length,
  'Usage: node tools/native-semantics/bundle.mjs ARCHIVED_CRATE chrovelleaf-extended-VERSION-v1.tar.gz [CANDIDATE_CHECKOUT] [--divider-placement] [--windows-unicode-packets] [--fast-rendering] [--incremental-text]');
const root = fileURLToPath(new URL('../../', import.meta.url));
const archive = resolve(archiveArg);
const output = resolve(outputArg);
const {version, archive: bundledCrate, bundle: bundleName} = archiveIdentity(archive);
assert.equal(basename(output), bundleName, 'The extended bundle filename must use the Cargo archive version');
const checkout = resolve(candidateArg ?? root);
const git = (cwd, args) => execFileSync('git', args, {cwd});
assert.equal(git(root, ['status', '--porcelain', '--untracked-files=no']).toString(), '', 'Commit the bundle tooling before assembling a release');
assert.equal(git(checkout, ['status', '--porcelain', '--untracked-files=no']).toString(), '', 'Use a clean source checkout');
const toolRevision = git(root, ['rev-parse', 'HEAD']).toString().trim();
const sourceRevision = git(checkout, ['rev-parse', 'HEAD']).toString().trim();
const audit = execFileSync(process.execPath, ['tools/check-consumer-package.mjs', '--audit', '--archive', archive],
  {cwd: checkout, maxBuffer: 16 * 1024 * 1024});
const report = JSON.parse(audit);
assert.equal(report.archive, bundledCrate, 'Unexpected Chrovelleaf package');
assert.equal(report.sourceRevision, sourceRevision, 'The archive and source checkout revisions differ');
const sourceBytes = readFileSync(archive);
assert.equal(report.sha256, digest(sourceBytes), 'The source archive changed during the audit');
const registry = cachedRegistryArchives(join(checkout, 'examples', 'consumer', 'Cargo.lock'), dividerPlacement || fastRendering, windowsUnicodePackets, incrementalText);

const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-bundle-'));
try {
  const bundle = join(scratch, 'bundle');
  const prepared = join(scratch, 'prepared');
  mkdirSync(bundle);
  mkdirSync(prepared);
  const packaged = join(bundle, bundledCrate);
  writeFileSync(packaged, sourceBytes);
  prepareSources({archive: packaged, destination: prepared, registry, requirePointer: true, dividerPlacement, windowsUnicodePackets, fastRendering, incrementalText});
  const sources = registrySources(dividerPlacement || fastRendering, windowsUnicodePackets, incrementalText);
  const compiler = sources.find(source => source.name === 'i-slint-compiler').stem;
  const common = sources.find(source => source.name === 'i-slint-common').stem;
  const bundledFiles = bundleFiles(version, windowsUnicodePackets);
  const files = Object.fromEntries(bundledFiles.map(file => {
    const path = join(bundle, file);
    let source;
    if (file === bundledCrate) source = sourceBytes;
    else if (file === 'source-audit.json') source = audit;
    else if (file === 'README.md') {
      source = Buffer.from(bundleGuide(toolRevision, version, path => git(root, ['show', toolRevision + ':' + path]).toString('utf8')));
    } else if (file === bundledInterFontLicense) {
      source = readFileSync(join(prepared, 'vendor', common, 'LICENSES', basename(file)));
    } else if (file.startsWith('licenses/slint/')) {
      source = readFileSync(join(prepared, 'vendor', compiler, 'LICENSES', basename(file)));
    } else if (file === 'licenses/winit/LICENSE') {
      source = readFileSync(join(prepared, 'vendor', windowsPacketWinit.stem, 'LICENSE'));
    } else {
      source = git(root, ['show', toolRevision + ':' + file]);
    }
    mkdirSync(dirname(path), {recursive: true});
    writeFileSync(path, source);
    return [file, digest(source)];
  }));
  // Resolve the module graph from the staged kit before emitting a distributable.
  // Preparation in the checkout can hide missing modules in the file inventory.
  await import(pathToFileURL(join(bundle, 'tools', 'native-semantics', 'sources.mjs')));
  await import(pathToFileURL(join(bundle, 'tools', 'native-semantics', 'workspace.mjs')));
  const manifest = {format, crateVersion: version, sourceRevision, toolRevision, preparedSha256: treeDigest(prepared), sources, files,
    ...(fastRendering ? {fastRendering: true} : {}),
    ...(incrementalText ? {incrementalText: true} : {}),
    ...(dividerPlacement ? {dividerPlacement: true} : {}), ...(windowsUnicodePackets ? {windowsUnicodePackets: true} : {})};
  writeFileSync(join(bundle, 'bundle.json'), JSON.stringify(manifest, null, 2) + '\n');
  const packed = join(scratch, bundleName);
  const manifestPath = join(root, 'tools', 'native-semantics', 'bundle-archive', 'Cargo.toml');
  execFileSync('cargo', ['run', '--locked', '--manifest-path', manifestPath, '--',
    bundle, packed, ...bundledFiles, 'bundle.json'], {
    cwd: root, stdio: 'inherit',
    env: {...process.env, CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR ?? join(scratch, 'packer-target')},
  });
  copyFileSync(packed, output, constants.COPYFILE_EXCL);
  console.log(`${digest(readFileSync(packed))}  ${basename(output)}`);
} finally {
  rmSync(scratch, {recursive: true, force: true});
}
