import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../distribution/inventory.mjs';
import { isNotice } from './inventory.mjs';

const [build, destination, ...extra] = process.argv.slice(2);
assert(build && destination && !extra.length,
  'Usage: node tools/release-licenses/x11-drag-evidence.mjs BUILD_EVIDENCE NEW_DIRECTORY');
assert.equal(process.platform, 'linux', 'Collect the loader evidence on its Fedora build host.');
const evidence = JSON.parse(readFileSync(join(build, 'build-evidence.json'), 'utf8'));
assert.equal(evidence.profile, 'x11-drag-source');
assert.equal(evidence.backend, 'x11');
const binary = resolve(build, evidence.application.binary);
assert.equal(sha256(readFileSync(binary)), evidence.application.sha256, 'The audited executable changed');

const out = resolve(destination);
mkdirSync(out);
const logs = join(out, 'private-display');
const harness = fileURLToPath(new URL('../linux/isolated.py', import.meta.url));
execFileSync('python3', ['-B', harness, '--logs', logs, '--record-receipt', 'x11', '--', 'env',
  'LD_DEBUG=libs,files', binary, '--x11-drag-source'], {stdio: 'inherit'});

const smoke = JSON.parse(readFileSync(join(logs, 'x11.receipt.json'), 'utf8'));
assert.equal(smoke.executable.sha256, evidence.application.sha256, 'The traced process used a different executable');
const tracePrefix = /^\s*(\d+):\s+/;
const trace = readFileSync(join(logs, smoke.logs.client), 'utf8').split('\n')
  .filter(line => tracePrefix.exec(line)?.[1] === String(smoke.client_pid))
  .map(line => line.replace(tracePrefix, ''));
const x11Library = /^lib(?:X[a-zA-Z0-9-]+|xcb(?:-[a-z0-9-]+)?|xkbcommon(?:-x11)?)\.so\.\d+$/;
const versionedName = path => basename(path).replace(/(\.so\.\d+)\..*$/, '$1');
const initialized = new Map();
const runtimeLoads = new Set();
for (const line of trace) {
  const requested = /^file=(\S+) \[\d+\];\s+dynamically loaded by\b/.exec(line)?.[1];
  if (requested) runtimeLoads.add(versionedName(requested));
  const loaded = /^calling init:\s+(\/\S+)\s*$/.exec(line)?.[1];
  if (!loaded) continue;
  const library = versionedName(loaded);
  if (x11Library.test(library)) initialized.set(library, realpathSync(loaded));
}
assert(initialized.has('libX11.so.6'), 'The audited executable did not record Xlib loader initialization.');

const rpm = args => execFileSync('rpm', args, {encoding: 'utf8'}).trim();
const installedBySource = new Map();
const packageId = '%{NAME}-%{VERSION}-%{RELEASE}.%{ARCH}';
for (const line of rpm(['-qa', '--qf', `${packageId}\t%{SOURCERPM}\n`]).split('\n')) {
  const [provider, sourceRpm] = line.split('\t');
  const siblings = installedBySource.get(sourceRpm) ?? [];
  siblings.push(provider);
  installedBySource.set(sourceRpm, siblings);
}

const installedFile = file => file.startsWith('/') && statSync(file, {throwIfNoEntry: false})?.isFile();
function packageNoticeFiles(provider) {
  const files = new Map();
  for (const file of rpm(['-q', '--licensefiles', provider]).split('\n')) {
    if (installedFile(file)) files.set(file, 'license');
  }
  for (const file of rpm(['-qd', provider]).split('\n')) {
    if (isNotice(basename(file)) && installedFile(file) && !files.has(file)) {
      files.set(file, 'documentation');
    }
  }
  return [...files].map(([path, kind]) => ({path, kind, provider}));
}

const libraries = [...initialized.keys()].sort().map(library => {
  const path = initialized.get(library);
  const [name, version, license, provider, sourceRpm] = rpm(['-qf', '--qf',
    `%{NAME}\n%{VERSION}-%{RELEASE}\n%{LICENSE}\n${packageId}\n%{SOURCERPM}\n`, path]).split('\n');
  const ownNotices = packageNoticeFiles(provider);
  const notices = ownNotices.length ? ownNotices : (installedBySource.get(sourceRpm) ?? [])
    .filter(sibling => sibling !== provider).sort().flatMap(packageNoticeFiles);
  const files = notices.map(notice => {
    const file = notice.path;
    const bytes = readFileSync(file);
    const copy = join(out, 'system-notices', file.slice(1));
    mkdirSync(dirname(copy), {recursive: true});
    writeFileSync(copy, bytes);
    return {...notice, sha256: sha256(bytes)};
  });
  return {library, resolvedFilename: basename(path), sha256: sha256(readFileSync(path)),
    directNeeded: evidence.dynamicImports.names.includes(library), dynamicallyLoaded: runtimeLoads.has(library),
    rpm: {name, version, license, sourceRpm, files}};
});
const display = {server: smoke.server, connectedSocket: smoke.display.connected_socket,
  renderer: smoke.evidence.renderer, frame: smoke.evidence.frame};
const receipt = {archive: evidence.archive, application: evidence.application, target: evidence.target, display, libraries};
writeFileSync(join(out, 'native-libraries.json'), JSON.stringify(receipt, null, 2) + '\n');
console.log(`Recorded ${libraries.length} initialized X11-related libraries and their Fedora package notices.`);
