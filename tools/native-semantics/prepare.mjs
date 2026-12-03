// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, appendFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {relocateManifest} from '../distribution/manifest.mjs';
import {applyPointerGate} from '../overlay-pointer-gate/apply.mjs';
import {actionBarWidgets} from './action-bar-patches.mjs';
import {accessKitLicenses, applyChanges, upstream, widgets} from './patches.mjs';

const {values: {menus, tables, overlays, actions}, positionals: [mode, input, output, checkout, ...extra]} = parseArgs({
  allowPositionals: true,
  options: {menus: {type: 'boolean'}, tables: {type: 'boolean'}, overlays: {type: 'boolean'}, actions: {type: 'boolean'}},
});
assert(['stock', 'extended'].includes(mode) && input && output && extra.length === 0
  && [menus, tables, overlays, actions].filter(Boolean).length <= 1,
  'Usage: node tools/native-semantics/prepare.mjs <stock|extended> <chrovelleaf-0.1.0.crate> <new directory> [candidate checkout] [--menus | --tables | --overlays | --actions]');
const source = resolve(input);
const destination = resolve(output);
const project = resolve(checkout ?? fileURLToPath(new URL('../../', import.meta.url)));
const example = menus ? 'menus-consumer' : tables ? 'tables' : overlays ? 'consumer' : actions ? 'actions' : null;
const fixture = example ? join(project, 'examples', example)
  : join(project, 'tools', 'native-semantics', 'consumer');
const lockfile = join(project, 'examples', 'consumer', 'Cargo.lock');

function extract(archive, dir) {
  execFileSync('tar', ['-xf', archive, '-C', dir], {stdio: 'inherit'});
}

const archives = [];
if (mode === 'extended') {
  const cache = join(process.env.CARGO_HOME || join(homedir(), '.cargo'), 'registry', 'cache');
  const registries = readdirSync(cache, {withFileTypes: true}).filter(entry => entry.isDirectory());
  const locked = readFileSync(lockfile, 'utf8').replaceAll('\r\n', '\n').split('[[package]]\n');
  for (const [name, pin] of Object.entries(upstream)) {
    const stem = name + '-' + pin.version;
    assert(locked.some(entry => entry.startsWith(`name = "${name}"\nversion = "${pin.version}"\n`)
      && entry.includes(`checksum = "${pin.sha256}"\n`)), 'Consumer lock no longer matches ' + stem);
    const archive = registries.map(entry => join(cache, entry.name, stem + '.crate')).find(existsSync);
    assert(archive, 'Cargo cache is missing ' + stem + '.crate. Run cargo fetch --locked for examples/consumer first.');
    const actual = createHash('sha256').update(readFileSync(archive)).digest('hex');
    assert.equal(actual, pin.sha256, 'Archive checksum mismatch for ' + stem);
    archives.push({name, stem, archive, pin});
  }
}

mkdirSync(destination);
extract(source, destination);
const chrovelleaf = join(destination, 'chrovelleaf-0.1.0');
assert(existsSync(join(chrovelleaf, 'ui', 'chrovelleaf.slint')), 'Expected the Chrovelleaf 0.1.0 Cargo archive');
const consumer = join(destination, 'consumer');
if (!example) {
  cpSync(fixture, consumer, {recursive: true});
} else {
  mkdirSync(consumer);
  for (const entry of ['Cargo.toml', 'build.rs', 'src', 'ui']) {
    cpSync(join(fixture, entry), join(consumer, entry), {recursive: true});
  }
  const examples = join(fixture, 'examples');
  if (existsSync(examples)) cpSync(examples, join(consumer, 'examples'), {recursive: true});
  const manifest = join(consumer, 'Cargo.toml');
  const sourceManifest = readFileSync(manifest, 'utf8');
  const relocated = relocateManifest(sourceManifest, new Set(['chrovelleaf']),
    path => resolve(fixture, path) === project, '../chrovelleaf-0.1.0');
  assert.notEqual(relocated, sourceManifest, 'Expected a Chrovelleaf path dependency in ' + fixture);
  writeFileSync(manifest, relocated);
}
cpSync(example ? join(fixture, 'Cargo.lock') : lockfile, join(consumer, 'Cargo.lock'));
if (mode === 'extended') {
  const vendor = join(destination, 'vendor');
  mkdirSync(vendor);
  for (const {name, stem, archive, pin} of archives) {
    extract(archive, vendor);
    const dir = join(vendor, stem);
    const vcs = JSON.parse(readFileSync(join(dir, '.cargo_vcs_info.json'), 'utf8'));
    assert.equal(vcs.git.sha1, pin.commit, 'Source revision mismatch for ' + stem);
    applyChanges(dir, pin.changes);
    writeFileSync(join(dir, 'CHROVELLEAF-PATCH.md'),
      'Chrovelleaf modified this source for the optional native semantics overlay on 2026-12-02.\n'
      + 'Original Git revision: ' + pin.commit + '\n'
      + 'Modified files: ' + [...new Set(pin.changes.map(([file]) => file))].join(', ') + '\n');
    if (name.startsWith('accesskit_')) {
      for (const {file, bytes} of accessKitLicenses()) {
        writeFileSync(join(dir, file), bytes);
      }
    }
  }
  const overrides = archives.map(({name, stem}) => name + ' = { path = "../vendor/' + stem + '" }');
  appendFileSync(join(consumer, 'Cargo.toml'), '\n[patch.crates-io]\n' + overrides.join('\n') + '\n');
  applyChanges(chrovelleaf, widgets);
  const actionBar = readFileSync(join(chrovelleaf, 'ui/controls/action-bar.slint'), 'utf8');
  const supportsActionBarExit = actionBar.includes('out property <bool> presented:')
    && actionBar.includes('            actions := ActionButtonGroup {');
  if (supportsActionBarExit) applyChanges(chrovelleaf, actionBarWidgets);
  else assert(!actions, 'The actions archive must include collection exit clipping.');
  // Earlier archives have no pointer-interactive contract for exiting surfaces.
  const layer = readFileSync(join(chrovelleaf, 'ui/overlays/layer.slint'), 'utf8');
  if (layer.includes('out property <bool> pointer-interactive:')) {
    applyPointerGate(destination, {
      core: 'vendor/i-slint-core-' + upstream['i-slint-core'].version,
      compiler: 'vendor/i-slint-compiler-' + upstream['i-slint-compiler'].version,
      chrovelleaf: 'chrovelleaf-0.1.0',
    });
  }
}
writeFileSync(join(destination, 'mode.txt'), mode + '\n');
console.log('Prepared ' + mode + ' consumer at ' + consumer);
