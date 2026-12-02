import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../distribution/inventory.mjs';

const [build, destination, ...extra] = process.argv.slice(2);
assert(build && destination && !extra.length,
  'Usage: node tools/release-licenses/wayland-drop-evidence.mjs BUILD_EVIDENCE NEW_DIRECTORY');
assert.equal(process.platform, 'linux', 'Collect the loader evidence on its Fedora build host.');
const evidence = JSON.parse(readFileSync(join(build, 'build-evidence.json'), 'utf8'));
assert.equal(evidence.profile, 'wayland-file-drop');
assert.equal(evidence.backend, 'wayland');
const binary = resolve(build, evidence.application.binary);
assert.equal(sha256(readFileSync(binary)), evidence.application.sha256, 'The audited executable changed');

const out = resolve(destination);
mkdirSync(out);
const launcher = join(out, 'trace-transfer');
writeFileSync(launcher, '#!/bin/sh\nexec env LD_DEBUG=libs,files "$CHROVELLEAF_WAYLAND_AUDIT_BINARY" "$@"\n', {mode: 0o700});
const logs = join(out, 'private-display');
const harness = fileURLToPath(new URL('../linux/check-wayland-file-drop.py', import.meta.url));
execFileSync('python3', ['-B', harness, launcher, logs], {
  env: {...process.env, CHROVELLEAF_WAYLAND_AUDIT_BINARY: binary}, stdio: 'inherit',
});

const trace = readFileSync(join(logs, 'recipient.log'), 'utf8');
const library = 'libwayland-client.so.0';
const loaded = trace.match(/^\s*\d+:\s+calling init:\s+(\/\S+\/libwayland-client\.so\.0(?:\.\d+)*)\s*$/m)?.[1];
assert(loaded, 'The packaged Transfer process did not record libwayland-client loader initialization.');
const path = realpathSync(loaded);
const rpm = args => execFileSync('rpm', args, {encoding: 'utf8'}).trim();
const [name, version, license] = rpm(['-qf', '--qf', '%{NAME}\n%{VERSION}-%{RELEASE}\n%{LICENSE}\n', path]).split('\n');
const files = rpm(['-q', '--licensefiles', name]).split('\n').filter(line => line.startsWith('/')).map(file => {
  const bytes = readFileSync(file);
  const copy = join(out, 'system-notices', file.slice(1));
  mkdirSync(dirname(copy), {recursive: true});
  writeFileSync(copy, bytes);
  return {path: file, sha256: sha256(bytes)};
});
const receipt = {
  archive: evidence.archive, application: evidence.application, target: evidence.target,
  library, resolvedFilename: basename(path), sha256: sha256(readFileSync(path)),
  directNeeded: evidence.dynamicImports.names.includes(library),
  dynamicallyLoaded: /^\s*\d+:\s+file=libwayland-client\.so\.0[^\r\n]*dynamically loaded by\b/m.test(trace),
  rpm: {name, version, license, files},
};
writeFileSync(join(out, 'native-library.json'), JSON.stringify(receipt, null, 2) + '\n');
console.log(`Observed ${library} from ${name}-${version}.`);
