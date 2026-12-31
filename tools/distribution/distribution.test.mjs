import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cargoExecutable, checkPublicPages, hasReviewedDependencies, parseConsumerOptions, runFixture, selectExecutable, verifyConsumer } from './consumer.mjs';
import { checkLocalSetup, checkMembers, checkPackagedGuides, checkProvenance } from './inventory.mjs';
import { auditedArchivePath, packageIdentity, readPackageIdentity } from './package-identity.mjs';
import { relocateManifest } from './manifest.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const inventory = () => JSON.parse(readFileSync(join(root, 'distribution-inventory.json'), 'utf8'));

test('native evidence uses the retained basename for both legacy and current archives', () => {
  const archives = new Set(['chrovelleaf-0.1.0.crate', 'chrovelleaf-0.1.0-rc.1.crate', readPackageIdentity(root).archive]);
  for (const archive of archives) {
    assert.equal(auditedArchivePath(root, {archive}), join(root, archive));
    assert.throws(() => auditedArchivePath(root, {archive: '../' + archive}));
  }
});

test('validates forwarded dependency features only on the reviewed opt-in feature', () => {
  const base = {name: 'example', version: '1.0.0', target: null, license: 'MIT'};
  const policy = {
    overlay: [base],
    capture: [{...base, dependencyFeatures: ['native-handle']}],
  };
  const pkg = {
    dependencies: [{
      name: 'example', req: '=1.0.0', target: null, optional: true,
      source: 'registry+https://github.com/rust-lang/crates.io-index',
    }],
    features: {overlay: ['dep:example'], capture: ['dep:example', 'example/native-handle']},
  };
  assert.equal(hasReviewedDependencies(pkg, policy), true);
  base.minimumVersion = '0.9.9';
  policy.capture[0].minimumVersion = base.minimumVersion;
  assert.equal(hasReviewedDependencies(pkg, policy), false);
  pkg.dependencies[0].req = '>=0.9.9, <=1.0.0';
  assert.equal(hasReviewedDependencies(pkg, policy), true);
  pkg.dependencies[0].req = '>=0.9.9';
  assert.equal(hasReviewedDependencies(pkg, policy), false);
  pkg.dependencies[0].req = '=1.0.0';
  delete base.minimumVersion;
  delete policy.capture[0].minimumVersion;
  pkg.features.host = ['overlay', 'capture'];
  const groups = {host: ['capture', 'overlay']};
  assert.equal(hasReviewedDependencies(pkg, policy, [], groups), true);
  pkg.features.host.push('example/extra');
  assert.equal(hasReviewedDependencies(pkg, policy, [], groups), false);
  delete pkg.features.host;
  pkg.features.capture[1] = 'example/unreviewed';
  assert.equal(hasReviewedDependencies(pkg, policy), false);
  pkg.features.capture[1] = 'example/native-handle';
  pkg.features.overlay.push('example/native-handle');
  assert.equal(hasReviewedDependencies(pkg, policy), false);
});

test('readers can trace each Adobe source to its repository, pinned files and packaged license', () => {
  const read = file => readFileSync(join(root, file), 'utf8');
  const {s2, tokens} = JSON.parse(read('research/upstreams.json'));
  const {workflow} = JSON.parse(read('research/artwork-sources.json'));
  const icons = {...workflow, repository: 'https://github.com/' + workflow.repository};
  const links = text => Array.from(text.matchAll(/\[([^\]\n]+)\]\(([^)\s]+)\)/g),
    ([, label, href]) => ({label, href: href.replace(/%40/gi, '@')}));
  const readme = links(read('README.md'));
  const credits = read('docs/distribution.md').split(/\r?\n/).map(links);
  const {files, origins} = inventory();
  for (const [source, path, license] of [
    [s2, 'packages/@react-spectrum/s2', 'react-spectrum-s2'],
    [tokens, 'packages/tokens', 'spectrum-tokens'],
    [icons, 'icons/assets/svg', 'spectrum-workflow-icons'],
  ]) {
    const {repository, commit, version} = source;
    const pinned = repository + '/tree/' + commit + '/' + path;
    const notice = 'ui/generated/licenses/' + license + '.LICENSE';
    assert.ok(readme.some(link => link.href === repository), 'Missing official repository ' + repository);
    const pointsToSource = link => link.href === pinned && (!version || link.label.split(/\s+/).includes(version));
    assert.ok(readme.some(pointsToSource), 'Missing pinned README link ' + pinned);
    assert.ok(credits.some(row => row.some(pointsToSource) && row.some(link => link.href === '../' + notice)),
      'Expected a matching source and license in the distribution guide for ' + repository);
    const entry = files[notice];
    assert.ok(entry?.kind === 'license' && !entry.optional, 'Missing packaged license ' + notice);
    assert.ok(entry.origins.some(id => {
      const origin = origins[id];
      return origin?.repository === repository && origin.commit === commit && origin.licenseFiles.includes(notice);
    }), 'License inventory does not credit ' + repository);
  }
});

test('saving an archive rejects stale LF sources before invoking Cargo even with a clean index', t => {
  const dir = mkdtempSync(join(tmpdir(), 'chrovelleaf-source-endings-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const git = (...args) => execFileSync('git', args, {cwd: dir, encoding: 'utf8'});
  git('init', '-q');
  git('config', 'core.safecrlf', 'false');
  writeFileSync(join(dir, '.gitattributes'), '*.rs text eol=lf\n');
  writeFileSync(join(dir, 'distribution-inventory.json'), '{"files":{"tracked.rs":{}}}\n');
  writeFileSync(join(dir, 'tracked.rs'), 'fn main() {}\n');
  git('add', '.');
  writeFileSync(join(dir, 'tracked.rs'), 'fn main() {}\r\n');
  assert.equal(git('diff', '--name-only'), '');
  const options = parseConsumerOptions(['--audit', '--save-archive', join(dir, 'out')]);
  assert.throws(() => verifyConsumer(dir, options), /Expected LF in packaged sources:\ntracked\.rs/);
});

test('shipping guides cannot depend on files available only in the checkout', t => {
  const dir = mkdtempSync(join(tmpdir(), 'chrovelleaf-guide-links-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  mkdirSync(join(dir, 'docs'));
  const guide = join(dir, 'docs/guide.md');
  const files = {'README.md': {}, 'docs/guide.md': {}, 'extra.md': {optional: true}};
  writeFileSync(join(dir, 'distribution-inventory.json'), JSON.stringify({files}));
  writeFileSync(join(dir, 'README.md'), '[Guide](docs/guide.md#usage)');
  writeFileSync(join(dir, 'extra.md'), 'Optional material');
  writeFileSync(join(dir, 'docs/verification.md'), 'Development material');
  for (const target of ['verification.md#results', '../extra.md']) {
    writeFileSync(guide, `[Results](${target})`);
    assert.throws(() => checkPackagedGuides(dir), /Missing packaged link from docs\/guide\.md/);
  }
  writeFileSync(guide, '[Home](../README.md) [Usage](#usage) [Reference](https://example.org/ref)');
  assert.doesNotThrow(() => checkPackagedGuides(dir));
});

test('every embedded artwork module is bound to reviewed source records and its file origins', () => {
  assert.doesNotThrow(() => checkProvenance(inventory(), root));
  for (const path of Object.keys(inventory().embeddedArtwork)) {
    for (const field of ['blob', 'source', 'origin']) {
      const changed = inventory();
      changed.embeddedArtwork[path][0][field] = field === 'blob' ? '0'.repeat(40) : 'unreviewed';
      assert.throws(() => checkProvenance(changed, root), /Embedded artwork inventory disagrees/);
    }
    const missing = inventory();
    delete missing.embeddedArtwork[path];
    assert.throws(() => checkProvenance(missing, root), /Embedded artwork inventory disagrees/);
    const unlicensed = inventory();
    const origin = unlicensed.embeddedArtwork[path][0].origin;
    unlicensed.files[path].origins = unlicensed.files[path].origins.filter(value => value !== origin);
    assert.throws(() => checkProvenance(unlicensed, root), /Missing artwork origin/);
  }
  const extra = inventory();
  extra.embeddedArtwork['ui/generated/unreviewed.slint'] = extra.embeddedArtwork['ui/generated/artwork.slint'];
  assert.throws(() => checkProvenance(extra, root), /Embedded artwork inventory disagrees/);
  const undeclared = inventory();
  undeclared.files['ui/generated/unreviewed.slint'] = {
    kind: 'derived-artwork', origins: ['chrovelleaf'], textSha256: '0'.repeat(64),
  };
  assert.throws(() => checkProvenance(undeclared, root), /Missing reviewed artwork sources/);
});

const setupGuides = ['README.md', 'docs/build.md', 'docs/windows-host.md'];
const checkoutVersion = readPackageIdentity(root).version;
const checkoutVersionPattern = new RegExp(String.raw`${RegExp.escape(checkoutVersion)}(?=$|[^\w.+-]|\.crate\b|-v1\.tar\.gz\b)`, 'gm');
const olderPackage = version => packageIdentity({
  '0.1.0-rc.2': '0.1.0-rc.1',
  '0.1.0': '0.1.0-rc.2',
}[version] ?? '0.1.0');

function stageInstallGuides(t, version) {
  const stage = mkdtempSync(join(tmpdir(), 'chrovelleaf-install-guide-'));
  t.after(() => rmSync(stage, {recursive: true, force: true}));
  mkdirSync(join(stage, 'docs'));
  for (const path of setupGuides) {
    const guides = readFileSync(join(root, path), 'utf8').split(/(?=^## )/m);
    writeFileSync(join(stage, path), guides.map(section => section.startsWith('## Published release documentation\n')
      ? section : section.replace(checkoutVersionPattern, version)).join(''));
  }
  return stage;
}

for (const version of new Set([checkoutVersion, '0.1.0-rc.2', '0.1.0'])) {
  const previousPackage = olderPackage(version);
  test(`the local installation guide for ${version} rejects stale Cargo pins, archive names and checksums`, t => {
    const stage = stageInstallGuides(t, version);
    const identity = packageIdentity(version);
    const validate = () => checkLocalSetup(stage, identity);
    assert.doesNotThrow(validate);

    const host = join(stage, 'docs/windows-host.md');
    const runtime = readFileSync(host, 'utf8');
    writeFileSync(host, runtime.replace(`version = "=${version}"`, `version = "=${previousPackage.version}"`));
    assert.throws(validate, /Windows runtime/);
    writeFileSync(host, runtime);

    const guide = join(stage, 'docs/build.md');
    const source = readFileSync(guide, 'utf8');
    for (const [stale, error] of [
      [source.replace(`path = "../${identity.directory}", version = "=${version}"`,
        `path = "../${identity.directory}", version = "=${previousPackage.version}"`), /First-window setup/],
      [source.replace(`path = "../${identity.directory}"`, `path = "../${previousPackage.directory}"`), /local chrovelleaf/],
      [source.replace(`$archive = '${identity.archive}'`, `$archive = '${previousPackage.archive}'`), /Archive setup must name/],
      [source.replace(`tar -xf ${identity.archive}`, `tar -xf ${previousPackage.archive}`), /Archive setup must name/],
      [source.replace(identity.bundle, previousPackage.bundle), /Archive setup must name/],
      [source.replace('## Use the release archive', '$&\n\nSHA-256 `' + 'a'.repeat(64) + '`'), /separate SHA256SUMS/],
    ]) {
      assert.notEqual(stale, source, 'The negative case must change the current guide');
      writeFileSync(guide, stale);
      assert.throws(validate, error);
    }
  });

  test(`the shipped instructions for ${version} keep the published release separate from the local package`, t => {
    const stage = stageInstallGuides(t, version);
    const identity = packageIdentity(version);
    const validate = () => checkLocalSetup(stage, identity);
    assert.doesNotThrow(validate);

    const previous = 'https://github.com/recelilious/chrovelleaf/releases/';
    for (const [path, link, error] of [
      ['README.md', `[Previous download](${previous}tag/v${previousPackage.version})`, /Stale release link.*README/],
      ['docs/build.md', `[Download checksums](${previous}download/v${previousPackage.version}/SHA256SUMS)`, /Stale release link.*build/],
      ['docs/build.md', `[Download current archive](${previous}latest/download/${identity.archive})`, /Unversioned release link.*build/],
      ['docs/build.md', `Unpack \`${previousPackage.archive}\` first.`, /Stale archive.*build/],
      ['docs/windows-host.md', '[Tutorial](https://recelilious.github.io/chrovelleaf/guides/first-window/)', /Published website link.*windows-host/],
      ['docs/build.md', '[Example](https://github.com/recelilious/chrovelleaf/tree/85367d700b3e9ea3094392738245a1bcdb1060a7/examples/consumer)', /External checkout example.*build/],
    ]) {
      const target = join(stage, path);
      const guide = readFileSync(target, 'utf8');
      writeFileSync(target, link + '\n\n' + guide);
      assert.throws(validate, error);
      writeFileSync(target, guide);
    }

    const readme = join(stage, 'README.md');
    const guide = readFileSync(readme, 'utf8');
    writeFileSync(readme, guide.replace(`version = "=${version}"`, `version = "=${previousPackage.version}"`));
    assert.throws(validate, /Archive setup in README.md/);
    const archive = `\`${identity.archive}\``;
    writeFileSync(readme, guide.replace(archive, 'the local archive')
      .replace('## Published release documentation', '## Published release documentation\n\n' + archive));
    assert.throws(validate, /README must link to the local first-window setup and name/);
  });
}

test('registry preparation requires matching exact pins in both guides', t => {
  const stage = stageInstallGuides(t, checkoutVersion);
  const identity = packageIdentity(checkoutVersion);
  const validate = () => checkLocalSetup(stage, identity);
  const guide = join(stage, 'docs/build.md');
  const readme = join(stage, 'README.md');
  const registry = `chrovelleaf = { version = "=${checkoutVersion}", default-features = false }`;
  const setup = readFileSync(guide, 'utf8').replace('## Use a registry dependency', '$&\n\n' + registry);
  const instructions = readFileSync(readme, 'utf8').replace(/^chrovelleaf = .*$/m, registry);
  writeFileSync(readme, instructions);
  assert.throws(validate, /Archive setup in README.md/);
  writeFileSync(guide, setup);
  assert.doesNotThrow(validate);
  for (const [path, text, error] of [[guide, setup, /Registry setup in docs\/build.md/],
    [readme, instructions, /Registry setup in README.md/]]) {
    writeFileSync(path, text.replace(registry, registry.replace(checkoutVersion, '0.0.0')));
    assert.throws(validate, error);
    writeFileSync(path, text);
  }
});

test('shipping guides reject stale fixture archive commands', t => {
  const stage = stageInstallGuides(t, checkoutVersion);
  const sample = join(stage, 'docs/fixture.md');
  writeFileSync(join(stage, 'distribution-inventory.json'), JSON.stringify({files: {'docs/build.md': {}, 'docs/fixture.md': {}}}));
  writeFileSync(join(stage, 'Cargo.toml'), readFileSync(join(root, 'Cargo.toml')));
  writeFileSync(sample, `node tools/check-consumer-package.mjs --archive ./${olderPackage(checkoutVersion).archive}`);
  writeFileSync(join(stage, 'docs/build.md'), 'Fixture reproduction');
  assert.throws(() => checkPackagedGuides(stage), /Stale archive in docs\/fixture.md/);
});

test('license declarations cannot remove required upstream texts or make them optional', () => {
  for (const [origin, source] of Object.entries(inventory().origins)) {
    for (const path of source.licenseFiles) {
      const removed = inventory();
      removed.origins[origin].licenseFiles = removed.origins[origin].licenseFiles.filter(file => file !== path);
      assert.throws(() => checkProvenance(removed, root), /Missing required license declaration/);
      const optional = inventory();
      optional.files[path].optional = true;
      assert.throws(() => checkProvenance(optional, root), /Missing mandatory license files/);
    }
  }
});

test('date picker translations retain their Adobe license and provenance in both consumers', () => {
  const origin = 'react-stately-datepicker-validation';
  const substitute = inventory();
  substitute.origins[origin].licenseFiles = ['LICENSE'];
  assert.throws(() => checkProvenance(substitute, root), /Missing required license declaration for react-stately-datepicker-validation/);
  for (const path of ['src/date_locale/clock_validation.rs', 'ui/dates/pickers.slint']) {
    for (const [field, value] of [['origins', origin], ['references', 'react-stately-datepicker-validation-messages']]) {
      const changed = inventory();
      changed.files[path][field] = changed.files[path][field].filter(record => record !== value);
      assert.throws(() => checkProvenance(changed, root), /Missing date picker validation message provenance/);
    }
  }
});

test('currency data keeps its reviewed ICU source, browser version and Unicode notice', () => {
  const origin = 'unicode-icu-numeric-currency';
  const wrongLicense = inventory();
  wrongLicense.origins[origin].licenseFiles = ['LICENSE'];
  assert.throws(() => checkProvenance(wrongLicense, root), /Missing required license declaration/);
  const revised = inventory();
  revised.origins[origin].commit = '0'.repeat(40);
  assert.throws(() => checkProvenance(revised, root), /Missing reviewed numeric currency/);
  const browser = inventory();
  browser.referenceInputs['numeric-intl-currency'].version = 'unreviewed';
  assert.throws(() => checkProvenance(browser, root), /Missing reviewed numeric currency/);
  const detached = inventory();
  detached.files['ui/generated/numeric-currency.slint'].origins = ['chrovelleaf'];
  assert.throws(() => checkProvenance(detached, root), /Missing reviewed numeric currency/);
  const notice = inventory();
  notice.files['ui/generated/licenses/numeric-currency.LICENSE'].textSha256 = notice.files.LICENSE.textSha256;
  assert.throws(() => checkProvenance(notice, root), /Missing reviewed numeric currency/);
});

test('numeric locale profiles require the pinned browser, their ICU origin and archive member', () => {
  const path = 'ui/generated/numeric-locales.slint';
  const browser = inventory();
  browser.referenceInputs['numeric-intl-locales'].version = 'unreviewed';
  assert.throws(() => checkProvenance(browser, root), /Missing reviewed numeric locale/);
  const ambient = inventory();
  ambient.referenceInputs['numeric-intl-locales'].ambientLocale = 'zh-CN';
  assert.throws(() => checkProvenance(ambient, root), /Missing reviewed numeric locale/);
  const detached = inventory();
  detached.files[path].origins = ['chrovelleaf'];
  assert.throws(() => checkProvenance(detached, root), /Missing reviewed numeric locale/);
  const unshipped = inventory();
  delete unshipped.files[path];
  assert.throws(() => checkProvenance(unshipped, root), /Missing reviewed numeric locale/);
});

test('date locale data must retain its pinned revision and CLDR origin', () => {
  const revised = inventory();
  revised.origins['unicode-cldr'].commit = '0'.repeat(40);
  assert.throws(() => checkProvenance(revised, root), /Inventory source disagrees.*unicode-cldr/);
  const detached = inventory();
  detached.files['src/date_locale/data.rs'].origins = ['chrovelleaf'];
  assert.throws(() => checkProvenance(detached, root), /Missing CLDR origin/);
});

test('menu search data requires the pinned releases, binary digest and archive member', () => {
  const path = 'data/menu-search-collation.postcard';
  const revised = inventory();
  revised.origins['unicode-icu-menu-search'].archive.sha256 = '0'.repeat(64);
  assert.throws(() => checkProvenance(revised, root), /Missing reviewed menu search data or source/);
  const unhashed = inventory();
  delete unhashed.files[path].binarySha256;
  assert.throws(() => checkProvenance(unhashed, root), /Missing or invalid reviewed binary digest/);
  const optional = inventory();
  optional.files[path].optional = true;
  assert.throws(() => checkProvenance(optional, root), /Missing reviewed menu search data or source/);
});

test('component artwork cannot silently follow a different source revision', () => {
  for (const reference of ['spectrum-2-list-view', 'notification-spectrum-2-styles', 'notification-spectrum-design-data']) {
    for (const field of ['commit', 'version', 'repository']) {
      const changed = inventory();
      changed.referenceInputs[reference][field] = 'unreviewed';
      assert.throws(() => checkProvenance(changed, root), /Reference source disagrees/);
    }
  }
  const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-provenance-'));
  try {
    mkdirSync(join(scratch, 'research'));
    for (const name of ['upstreams', 'preferences-system-colors', 'artwork-sources', 'component-artwork']) {
      writeFileSync(join(scratch, 'research', name + '.json'), readFileSync(join(root, 'research', name + '.json')));
    }
    const path = join(scratch, 'research/component-artwork.json');
    const changed = JSON.parse(readFileSync(path, 'utf8'));
    changed.commit = '0'.repeat(40);
    writeFileSync(path, JSON.stringify(changed));
    assert.throws(() => checkProvenance(inventory(), scratch), /Component artwork sources disagree/);
  } finally {
    rmSync(scratch, {recursive: true, force: true});
  }
});

test('existing switches still select the same fixture, launch mode and arguments', () => {
  assert.equal(parseConsumerOptions([]).fixture, 'consumer');
  assert.equal(parseConsumerOptions(['--artwork', '--run']).launch, true);
  const preferences = parseConsumerOptions(['--preferences']);
  assert.equal(preferences.fixture, 'consumer');
  assert.deepEqual(preferences.target, {kind: 'example', name: 'native-preferences'});
  assert.equal(preferences.features, 'native-preferences');
  assert.deepEqual(preferences.fixtureArgs, ['--smoke']);
  assert.equal(preferences.launch, true);
  assert.throws(() => parseConsumerOptions(['--preferences', '--run']), /Select one verification mode/);
  assert.equal(parseConsumerOptions(['--artwork', '--wslg'], 'linux').fixture, 'artwork');
  for (const mode of ['--button', '--button-trace', '--button-matrix']) {
    const options = parseConsumerOptions([mode]);
    assert.equal(options.launch, true);
    assert.equal(options.fixture, 'consumer');
    assert.deepEqual(options.fixtureArgs, [mode]);
  }
  assert.equal(parseConsumerOptions(['--wslg', '--button-wslg-output', 'captures'], 'linux').buttonOutput, 'captures');
  const servers = parseConsumerOptions(['--linux-servers', 'captures', '--divider-reference', 'reference'], 'linux');
  assert.equal(servers.fixture, 'consumer');
  assert.equal(servers.linuxServers, 'captures');
  assert.equal(servers.dividerReference, 'reference');
  assert.throws(() => parseConsumerOptions(['--linux-servers', 'captures'], 'linux'), /requires --divider-reference/);
  assert.throws(() => parseConsumerOptions(['--linux-servers', 'a', '--divider-reference', 'b', '--artwork'], 'linux'),
    /exercises the Divider consumer and matrix/);
  assert.throws(() => parseConsumerOptions(['--artwork', '--button-trace']), /Select one example/);
  assert.throws(() => parseConsumerOptions(['--button-wslg-output', 'captures']), /requires --wslg/);
});

test('the WSLg probe can require both a rendered window and successful exit', () => {
  const options = parseConsumerOptions(['--example', 'public-api', '--features', 'public-api',
    '--wslg', '--require-exit'], 'linux');
  assert.equal(options.requireExit, true);
  assert.equal(options.wslg, true);
  assert.deepEqual(options.target, {kind: 'example', name: 'public-api'});
  assert.throws(() => parseConsumerOptions(['--require-exit'], 'linux'), /requires the ordinary --wslg probe/);
  assert.throws(() => parseConsumerOptions(['--wslg', '--require-exit', '--button-wslg-output', 'logs'], 'linux'),
    /requires the ordinary --wslg probe/);
});

test('packaged WSLg runs can retain protocol records independently of client exit policy', () => {
  for (const flags of [[], ['--require-exit']]) {
    const options = parseConsumerOptions(['--wslg', '--wslg-logs', 'run logs', ...flags,
      '--example', 'public-api', '--features', 'public-api', '--', '--trace'], 'linux');
    assert.equal(options.wslgLogs, 'run logs');
    assert.equal(Boolean(options.requireExit), flags.length > 0);
    assert.deepEqual(options.fixtureArgs, ['--trace']);
  }
  for (const args of [[], ['--wslg', '--button-wslg-output', 'buttons'], ['--audit']]) {
    assert.throws(() => parseConsumerOptions([...args, '--wslg-logs', 'run'], 'linux'), /ordinary --wslg/);
  }
  assert.throws(() => parseConsumerOptions(['--wslg', '--wslg-logs='], 'linux'), /new directory/);
  assert.throws(() => parseConsumerOptions(['--linux-servers='], 'linux'), /new directory/);
});

test('the local CI plan exercises the archive offscreen without claiming a display protocol', () => {
  const plan = JSON.parse(readFileSync(join(root, 'project/local-ci.json'), 'utf8'));
  const cases = plan.filter(step => step.args.includes('public-api') && step.args.includes('--offscreen'));
  assert.equal(cases.length, 1);
  const [step] = cases;
  assert.equal(step.program, 'node');
  assert.equal(step.platform, undefined);
  assert.equal(step.args[0], 'tools/check-consumer-package.mjs');
  const options = parseConsumerOptions(step.args.slice(1));
  assert.deepEqual(options.target, {kind: 'example', name: 'public-api'});
  assert.equal(options.fixture, 'consumer');
  assert.equal(options.features, 'public-api');
  assert.equal(options.launch, true);
  assert.deepEqual(options.fixtureArgs, ['--offscreen']);
  for (const flags of [['--wslg'], ['--linux-servers', 'logs']]) {
    assert.throws(() => parseConsumerOptions(
      ['--example', 'public-api', ...flags, '--', '--offscreen'], 'linux'), /cannot verify a display protocol/);
  }
});

test('a full WSLg public-api run checks every page even without retained logs',
  {skip: process.platform !== 'linux'}, t => {
    const dir = mkdtempSync(join(tmpdir(), 'public-api-wslg-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    mkdirSync(join(dir, 'tools/linux'), {recursive: true});
    mkdirSync(join(dir, 'project'));
    writeFileSync(join(dir, 'project/schedule.json'), JSON.stringify({tasks: [{id: 'one', controls: ['A']}]}));
    writeFileSync(join(dir, 'tools/linux/smoke.py'), [
      'import pathlib, sys',
      'dest = pathlib.Path(sys.argv[sys.argv.index("--logs") + 1])',
      'dest.mkdir(parents=True)',
      '(dest / (dest.name + ".log")).write_text("fixture: all 1 component instances mounted and Collection data verified")',
    ].join('\n'));
    const options = parseConsumerOptions(['--example', 'public-api', '--wslg', '--require-exit']);
    assert.throws(() => runFixture(dir, dir, options, 'wayland', options.target, 'unused'), /ordered public-api/);
  });

test('a direct public-api run cannot exit successfully without completing the family sequence', () => {
  for (const code of ['', 'console.log("fixture: all 136 component instances mounted and Collection data verified")']) {
    const options = parseConsumerOptions(['--run', '--example', 'public-api', '--features', 'public-api', '--', '-e', code]);
    assert.throws(() => runFixture(root, root, options, null, options.target, process.execPath), /ordered public-api/);
  }
});

test('a completed public-api log covers each family once in order and checks the data model', () => {
  const tasks = [{id: 'build'}, {id: 'one', controls: ['A']}, {id: 'two', controls: ['B', 'Collection', 'C']}];
  const first = 'fixture: one page rendered with 1 component instances';
  const second = 'fixture: two page rendered with 2 component instances';
  const end = 'fixture: all 3 component instances mounted and Collection data verified';
  checkPublicPages(tasks, [first, 'frame diagnostics', second, end].join('\r\n'));
  for (const lines of [[], [first, end], [second, first, end], [first, first, second, end],
    [first, second], [first, second.replace('2', '3'), end], [first, second, end.replace('3', '4')]]) {
    assert.throws(() => checkPublicPages(tasks, lines.join('\n')), /ordered public-api/);
  }
});

test('isolated servers accept a selected archive example and preserve its arguments', () => {
  const options = parseConsumerOptions(['--archive', 'retained.crate',
    '--linux-servers', 'captures', '--example', 'public-api', '--features', 'public-api',
    '--', '--profile', 'fine dark'], 'linux');
  assert.equal(options.archive, 'retained.crate');
  assert.equal(options.linuxServers, 'captures');
  assert.equal(options.dividerReference, undefined);
  assert.deepEqual(options.target, {kind: 'example', name: 'public-api'});
  assert.equal(options.features, 'public-api');
  assert.deepEqual(options.fixtureArgs, ['--profile', 'fine dark']);

  assert.throws(() => parseConsumerOptions(['--divider-reference', 'reference'], 'linux'),
    /requires --linux-servers/);
  assert.throws(() => parseConsumerOptions(['--linux-servers', 'captures',
    '--divider-reference', 'reference', '--example', 'public-api'], 'linux'), /exercises the Divider/);
  assert.throws(() => parseConsumerOptions(['--linux-servers', 'captures',
    '--example', 'public-api', '--wslg'], 'linux'), /Select one verification mode/);
});

test('generic selection passes fixture arguments verbatim and identifies the saved archive', () => {
  const options = parseConsumerOptions(['--archive', 'retained.crate', '--fixture', 'other',
    '--example', 'probe', '--run', '--', '--profile', 'fine dark']);
  assert.equal(options.archive, 'retained.crate');
  assert.equal(options.fixture, 'other');
  assert.deepEqual(options.target, {kind: 'example', name: 'probe'});
  assert.deepEqual(options.fixtureArgs, ['--profile', 'fine dark']);
  assert.equal(parseConsumerOptions(['--indicators']).fixture, 'indicators');
  assert.equal(parseConsumerOptions(['--content']).fixture, 'content-consumer');
  assert.throws(() => parseConsumerOptions(['--bin', 'first', '--example', 'probe']), /one Cargo executable/);
  assert.throws(() => parseConsumerOptions(['--audit', '--run']), /one verification mode/);
  assert.throws(() => parseConsumerOptions(['--', '--profile', 'dark']), /build or run mode/);
});

const pkg = {
  name: 'custom-fixture', id: 'staged-custom-fixture', targets: [
    {name: 'first', kind: ['bin']}, {name: 'application', kind: ['bin']},
    {name: 'probe', kind: ['example']},
  ],
};

test('Cargo metadata selects sole or default binaries and explicit targets', () => {
  assert.throws(() => selectExecutable(pkg), /explicit --bin or --example/);
  assert.deepEqual(selectExecutable({...pkg, default_run: 'application'}), {kind: 'bin', name: 'application'});
  assert.deepEqual(selectExecutable({...pkg, targets: [pkg.targets[1], pkg.targets[2]]}),
    {kind: 'bin', name: 'application'});
  const example = {kind: 'example', name: 'probe'};
  assert.deepEqual(selectExecutable(pkg, example), example);
  assert.throws(() => selectExecutable(pkg, {kind: 'bin', name: 'probe'}), /no bin target/);
});

test('only the selected artifact in this invocation can be launched', () => {
  const target = resolve('run-a/client-target/default');
  const otherTarget = resolve('run-b/client-target/default');
  const executable = resolve(target, 'actual-dir', process.platform === 'win32' ? 'application.exe' : 'application');
  const selection = {kind: 'bin', name: 'application'};
  const artifact = {reason: 'compiler-artifact', package_id: pkg.id, executable, target: pkg.targets[1]};
  const lines = [artifact, {...artifact, package_id: 'dependency', executable: 'ignored'}]
    .map(entry => JSON.stringify(entry)).join('\n');
  assert.equal(cargoExecutable(lines, pkg, selection, target), executable);
  assert.throws(() => cargoExecutable(lines, pkg, selection, otherTarget), /isolated executable/);
  assert.throws(() => cargoExecutable(JSON.stringify({...artifact, target: pkg.targets[2]}),
    pkg, selection, target), /isolated executable/);
});

test('archive membership rejects missing license text and extra or duplicate files', () => {
  const entries = {'LICENSE': {}, 'ui/module.slint': {}, '.cargo_vcs_info.json': {optional: true}};
  assert.doesNotThrow(() => checkMembers(entries, ['LICENSE', 'ui/module.slint']));
  assert.throws(() => checkMembers(entries, ['ui/module.slint']), /Missing from crate archive: LICENSE/);
  assert.throws(() => checkMembers(entries, ['LICENSE', 'ui/module.slint', 'ui/unreviewed.slint']), /Unexpected/);
  assert.throws(() => checkMembers(entries, ['LICENSE', 'ui/module.slint', 'LICENSE']), /duplicate/);
});

test('relocation edits only matching dependency path literals across Cargo tables', () => {
  const source = [
    'build-dependencies.leaf.path = "../.."',
    '[dependencies]',
    '"leaf" = { features = ["theme"], path = "../../.", package = "chrovelleaf", default-features = false }',
    'other = { path = "../.." }',
    "leaf-local = { package = 'chrovelleaf', path = './local-copy' }",
    '[dev-dependencies.leaf]',
    "'path' = './../..' # local development",
    "[target.'cfg(unix)'.build-dependencies.leaf]",
    'path = "../.."',
    '[workspace.dependencies.leaf]',
    "path = '../..'",
    '[package.metadata.leaf]',
    'path = "../.."',
    'notes = """',
    '[dependencies.leaf]',
    'path = "../.."',
    '"""',
  ].join('\r\n') + '\r\n';
  const pointsToCheckout = path => ['../..', '../../.', './../..'].includes(path);
  const archive = '../chrovelleaf-0.1.0';
  const expected = source
    .replace('build-dependencies.leaf.path = "../.."', 'build-dependencies.leaf.path = "' + archive + '"')
    .replace('path = "../../."', 'path = "' + archive + '"')
    .replace("'path' = './../..'", "'path' = \"" + archive + '"')
    .replace("[target.'cfg(unix)'.build-dependencies.leaf]\r\npath = \"../..\"",
      "[target.'cfg(unix)'.build-dependencies.leaf]\r\npath = \"" + archive + '"')
    .replace("[workspace.dependencies.leaf]\r\npath = '../..'",
      '[workspace.dependencies.leaf]\r\npath = "' + archive + '"');
  assert.equal(relocateManifest(source, new Set(['leaf', 'leaf-local']), pointsToCheckout, archive), expected);
});
