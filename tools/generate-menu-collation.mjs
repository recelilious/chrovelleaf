// SPDX-License-Identifier: Apache-2.0
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {normalizedTextSha256, sha256} from './distribution/inventory.mjs';

const [mode, executable, inputs, ...extra] = process.argv.slice(2);
if (!['--check', '--write'].includes(mode) || !executable || !inputs || extra.length) {
  throw new Error('Usage: node tools/generate-menu-collation.mjs --check|--write <icu4x-datagen> <input directory>');
}

const root = fileURLToPath(new URL('..', import.meta.url));
const read = path => JSON.parse(readFileSync(join(root, path)));
const {menuCollation: {datagenVersion, cldr, icu}} = read('research/upstreams.json');
const {files} = read('distribution-inventory.json');
const blobPath = 'data/menu-search-collation.postcard';
const licensePath = 'data/menu-search-collation.LICENSE';

function verifyInput({url, file = basename(new URL(url).pathname), sha256: expected}) {
  const path = resolve(inputs, file);
  if (sha256(readFileSync(path)) !== expected) throw new Error(`Incorrect menu collation input digest: ${path}`);
  return path;
}

const datagen = resolve(executable);
const version = execFileSync(datagen, ['--version'], {encoding: 'utf8'}).trim();
if (version !== `icu4x-datagen ${datagenVersion}`) throw new Error(`Unexpected datagen version: ${version}`);
const cldrArchive = verifyInput(cldr.archive);
const icuArchive = verifyInput(icu.archive);
const icuLicense = verifyInput(icu.license);
const license = Buffer.concat([
  Buffer.from(`CLDR ${cldr.version} license\n\n`),
  execFileSync('tar', ['-xOf', cldrArchive, 'LICENSE']),
  Buffer.from(`\n\nICU ${icu.version} license\n\n`),
  readFileSync(icuLicense),
]);

const scratch = mkdtempSync(join(tmpdir(), 'menu-collation-'));
const generated = join(scratch, 'search.postcard');
try {
  execFileSync(datagen, [
    '--format', 'blob', '--out', generated, '--cldr-root', cldrArchive, '--icuexport-root', icuArchive,
    '--locales', 'full', '--include-collations', 'search-all', '--attribute-filter', 'collator=/^(|search.*)$/',
    '--deduplication', 'maximal', '--markers',
    'CollationRootV1', 'CollationTailoringV1', 'CollationDiacriticsV1', 'CollationJamoV1',
    'CollationMetadataV1', 'CollationReorderingV1', 'CollationSpecialPrimariesV1',
    'NormalizerNfdDataV1', 'NormalizerNfdTablesV1',
  ], {stdio: 'inherit'});
  const blob = readFileSync(generated);
  for (const [path, data, digest, expected] of [
    [blobPath, blob, sha256, files[blobPath].binarySha256],
    [licensePath, license, normalizedTextSha256, files[licensePath].textSha256],
  ]) {
    if (digest(data) !== expected) throw new Error(`Generated ${path} differs from the reviewed digest`);
    if (mode === '--write') writeFileSync(join(root, path), data);
    else if (digest(readFileSync(join(root, path))) !== expected) throw new Error(`Stale ${path}`);
  }
  console.log(`Verified ${blob.length} bytes of menu search data and the license notices.`);
} finally {
  rmSync(generated, {force: true});
  rmdirSync(scratch);
}
