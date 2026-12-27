// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';
import {prepareSources} from './sources.mjs';
import {bundledInterFontLicense, digest, treeDigest} from './workspace.mjs';

const archive = process.env.CHROVELLEAF_TEST_EXTENDED_BUNDLE;
const inputs = process.env.CHROVELLEAF_TEST_EXTENDED_INPUTS;
const license = readFileSync(new URL('licenses/OFL-1.1-RFN.txt', import.meta.url));
const fullLicenseSha256 = '8eea8287e5876b539670cadb82e99f9a7afddec6f6730811be1daf25d2e9bcfd';
const font = 'sharedfontique/Inter-VariableFont.ttf';
const sidecar = font + '.license';
const vendorLicense = 'LICENSES/OFL-1.1-RFN.txt';

test('the tracked Inter license matches the pinned Slint OFL text', () => {
  assert.equal(digest(license), fullLicenseSha256);
});

test('stock and extended archive preparation keep the Inter asset scoped to Slint vendor source', {
  skip: !archive || !inputs ? 'Supply an independently assembled bundle and fetched overlay archives' : false,
}, t => {
  const scratch = mkdtempSync(join(tmpdir(), 'inter-preparation-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const release = join(scratch, 'unpacked kit');
  const direct = join(scratch, 'local direct');
  const stock = join(scratch, 'stock source');
  const destination = join(scratch, 'prepared');
  for (const path of [release, direct, stock]) mkdirSync(path);
  execFileSync('tar', ['-xzf', '-'], {cwd: release, input: readFileSync(archive)});
  const audit = JSON.parse(readFileSync(join(release, 'source-audit.json'), 'utf8'));
  const crate = join(release, audit.archive);
  const bundleLicense = join(release, bundledInterFontLicense);
  const manifestPath = join(release, 'bundle.json');
  const reviewedManifest = readFileSync(manifestPath);
  const manifest = JSON.parse(reviewedManifest);
  assert.equal(manifest.files[bundledInterFontLicense], fullLicenseSha256);
  assert.deepEqual(readFileSync(bundleLicense), license);
  assert(!existsSync(join(release, 'vendor')));
  const registry = manifest.sources.map(input => ({...input, archive: join(resolve(inputs), input.file)}));
  const args = {archive: crate, registry, requirePointer: true,
    dividerPlacement: manifest.dividerPlacement, windowsUnicodePackets: manifest.windowsUnicodePackets,
    fastRendering: manifest.fastRendering, incrementalText: manifest.incrementalText};
  const common = registry.find(input => input.name === 'i-slint-common').stem;
  function checkTree(root) {
    const packageRoot = join(root, 'vendor', common);
    assert.equal(digest(readFileSync(join(packageRoot, font))),
      'c333e1de6d6241530a473f480cd1f59a2578cd509825828b89a751c09fb9b61c');
    assert.equal(digest(readFileSync(join(packageRoot, sidecar))),
      'ca9503edfbd471111ee0beffef07104aa45c5ded6764ba3e8c1f381bcaa641c1');
    assert.deepEqual(readFileSync(join(packageRoot, vendorLicense)), license);
    assert.equal(treeDigest(root), manifest.preparedSha256);
  }

  prepareSources({archive: crate, destination: stock});
  assert(!existsSync(join(stock, 'vendor')));
  assert(readdirSync(stock, {recursive: true}).every(file =>
    !/\.(?:tt[cf]|ot[cf]|woff2?|pfa|pfb)$|Inter-VariableFont|OFL-1\.1-RFN\.txt/i.test(file)));
  prepareSources({...args, destination: direct});
  checkTree(direct);

  const rejection = join(scratch, 'rejected');
  const wrongText = Buffer.concat([license, Buffer.from('tampered\n')]);
  const wrongPath = join(scratch, 'incorrect-ofl.txt');
  writeFileSync(wrongPath, wrongText);
  mkdirSync(rejection);
  assert.throws(() => prepareSources({...args, destination: rejection, interLicensePath: wrongPath}), /Pinned Inter OFL text differs/);
  assert.throws(() => prepareSources({...args, destination: rejection,
    interLicensePath: join(scratch, 'missing-ofl.txt')}), /ENOENT.*missing-ofl/);
  assert.deepEqual(readdirSync(rejection), []);

  const offline = join(scratch, 'offline.mjs');
  writeFileSync(offline, 'globalThis.fetch = () => { throw new Error("Network forbidden during preparation"); };\n');
  const cli = join(release, 'tools', 'native-semantics', 'workspace.mjs');
  function run(output) {
    return spawnSync(process.execPath, ['--import', pathToFileURL(offline).href, cli, 'prepare', output, resolve(inputs)], {
      cwd: scratch, encoding: 'utf8', env: {...process.env, CARGO_NET_OFFLINE: 'true'},
    });
  }
  let result = run(destination);
  assert.equal(result.status, 0, result.stderr);
  checkTree(destination);

  const unavailable = join(scratch, 'unavailable');
  const detachedLicense = join(scratch, 'original-ofl.txt');
  renameSync(bundleLicense, detachedLicense);
  result = run(unavailable);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Changed extended bundle files/);
  assert(!existsSync(unavailable));
  renameSync(detachedLicense, bundleLicense);

  writeFileSync(bundleLicense, wrongText);
  manifest.files[bundledInterFontLicense] = digest(wrongText);
  writeFileSync(manifestPath, JSON.stringify(manifest));
  result = run(unavailable);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Bundled Inter OFL text differs/);
  assert(!existsSync(unavailable));
  writeFileSync(bundleLicense, license);
  writeFileSync(manifestPath, reviewedManifest);

  const preparedLicense = join(destination, 'vendor', common, vendorLicense);
  writeFileSync(preparedLicense, wrongText);
  result = run(destination);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Prepared extended sources differ from the bundle/);
  writeFileSync(preparedLicense, license);
  assert.equal(run(destination).status, 0, 'Retry accepts the restored prepared source');
});
