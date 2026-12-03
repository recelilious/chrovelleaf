// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync,
  utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {cachedRegistryArchives, prepareSources, sources} from './sources.mjs';
import {bundledCrate, bundledFiles, bundleName, digest, format, treeDigest} from './workspace.mjs';

const [archiveArg, outputArg, candidateArg, ...extra] = process.argv.slice(2);
assert(archiveArg && outputArg && !extra.length,
  `Usage: node tools/native-semantics/bundle.mjs ARCHIVED_CRATE ${bundleName} [CANDIDATE_CHECKOUT]`);
const root = fileURLToPath(new URL('../../', import.meta.url));
const archive = resolve(archiveArg);
const output = resolve(outputArg);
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
const registry = cachedRegistryArchives(join(checkout, 'examples', 'consumer', 'Cargo.lock'));

const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-bundle-'));
try {
  const bundle = join(scratch, 'bundle');
  const prepared = join(scratch, 'prepared');
  mkdirSync(bundle);
  mkdirSync(prepared);
  const packaged = join(bundle, bundledCrate);
  writeFileSync(packaged, sourceBytes);
  prepareSources({archive: packaged, destination: prepared, registry, requirePointer: true});
  const compiler = sources.find(source => source.name === 'i-slint-compiler').stem;
  const files = Object.fromEntries(bundledFiles.map(file => {
    const path = join(bundle, file);
    let source;
    if (file === bundledCrate) source = sourceBytes;
    else if (file === 'source-audit.json') source = audit;
    else if (file.startsWith('licenses/slint/')) {
      source = readFileSync(join(prepared, 'vendor', compiler, 'LICENSES', basename(file)));
    } else {
      source = git(root, ['show', `${toolRevision}:${file === 'README.md' ? 'docs/extended-workspace.md' : file}`]);
    }
    mkdirSync(dirname(path), {recursive: true});
    writeFileSync(path, source);
    return [file, digest(source)];
  }));
  const manifest = {format, toolRevision, sourceRevision, preparedSha256: treeDigest(prepared), sources, files};
  writeFileSync(join(bundle, 'bundle.json'), JSON.stringify(manifest, null, 2) + '\n');
  const members = [...bundledFiles, 'bundle.json'].sort();
  for (const file of members) {
    const path = join(bundle, file);
    chmodSync(path, 0o644);
    utimesSync(path, 0, 0);
  }
  const packed = join(scratch, 'bundle.tar');
  execFileSync('tar', ['--format=ustar', '-cf', packed, '-C', bundle, ...members], {stdio: 'inherit'});
  const compressed = gzipSync(readFileSync(packed), {level: 9});
  writeFileSync(output, compressed, {flag: 'wx'});
  console.log(`${digest(compressed)}  ${basename(output)}`);
} finally {
  rmSync(scratch, {recursive: true, force: true});
}
