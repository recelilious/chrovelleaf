// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {applyPointerGate} from '../overlay-pointer-gate/apply.mjs';
import {actionBarWidgets} from './action-bar-patches.mjs';
import {accessKitLicenses, applyChanges, upstream, widgets} from './patches.mjs';

export const chrovelleafDirectory = 'chrovelleaf-0.1.0';
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const sources = Object.entries(upstream).map(([name, {version, commit, sha256}]) => {
  const stem = `${name}-${version}`;
  return {name, version, commit, sha256, stem, file: `${stem}.crate`,
    url: `https://static.crates.io/crates/${name}/${stem}.crate`};
});

export function verifyRegistryArchive(input) {
  assert.equal(sha256(readFileSync(input.archive)), input.sha256, `Archive checksum mismatch for ${input.stem}`);
}

export function cachedRegistryArchives(lockfile) {
  const cache = join(process.env.CARGO_HOME || join(homedir(), '.cargo'), 'registry', 'cache');
  const registries = readdirSync(cache, {withFileTypes: true}).filter(entry => entry.isDirectory());
  const locked = readFileSync(lockfile, 'utf8').replaceAll('\r\n', '\n').split('[[package]]\n');
  return sources.map(input => {
    assert(locked.some(entry => entry.startsWith(`name = "${input.name}"\nversion = "${input.version}"\n`)
      && entry.includes(`checksum = "${input.sha256}"\n`)), 'Consumer lock no longer matches ' + input.stem);
    const archive = registries.map(entry => join(cache, entry.name, input.file)).find(existsSync);
    assert(archive, `Cargo cache is missing ${input.file}. Run cargo fetch --locked for examples/consumer first.`);
    verifyRegistryArchive({...input, archive});
    return {...input, archive};
  });
}

function extract(archive, dir) {
  execFileSync('tar', ['-xf', archive, '-C', dir], {stdio: 'inherit'});
}

function writeNotice(path, revision, changes) {
  writeFileSync(join(path, 'CHROVELLEAF-PATCH.md'),
    'Chrovelleaf modified this source for the optional native semantics overlay, updated on 2026-12-06.\n'
    + 'Original Git revision: ' + revision + '\n'
    + 'Modified files: ' + [...new Set(changes.map(([file]) => file))].join(', ') + '\n');
}

export function prepareSources({archive, destination, registry, requirePointer = false, requireActionBar = false}) {
  for (const input of registry ?? []) verifyRegistryArchive(input);
  extract(archive, destination);
  const chrovelleaf = join(destination, chrovelleafDirectory);
  assert(existsSync(join(chrovelleaf, 'ui', 'chrovelleaf.slint')), 'Expected the Chrovelleaf 0.1.0 Cargo archive');
  if (!registry) return;

  const vendor = join(destination, 'vendor');
  mkdirSync(vendor);
  for (const input of registry) {
    extract(input.archive, vendor);
    const directory = join(vendor, input.stem);
    const vcs = JSON.parse(readFileSync(join(directory, '.cargo_vcs_info.json'), 'utf8'));
    assert.equal(vcs.git.sha1, input.commit, 'Source revision mismatch for ' + input.stem);
    const {changes} = upstream[input.name];
    applyChanges(directory, changes);
    writeNotice(directory, input.commit, changes);
    if (input.name.startsWith('accesskit_')) {
      for (const {file, bytes} of accessKitLicenses()) writeFileSync(join(directory, file), bytes);
    }
  }

  const actionBar = readFileSync(join(chrovelleaf, 'ui/controls/action-bar.slint'), 'utf8');
  const supportsActionBarExit = actionBar.includes('out property <bool> presented:')
    && actionBar.includes('            actions := ActionButtonGroup {');
  assert(supportsActionBarExit || !requireActionBar, 'The actions archive must include collection exit clipping.');
  const controlChanges = supportsActionBarExit ? [...widgets, ...actionBarWidgets] : widgets;
  applyChanges(chrovelleaf, controlChanges);
  const vcs = join(chrovelleaf, '.cargo_vcs_info.json');
  const revision = existsSync(vcs) ? JSON.parse(readFileSync(vcs, 'utf8')).git.sha1 : 'Unavailable';
  writeNotice(chrovelleaf, revision, controlChanges);
  const layer = readFileSync(join(chrovelleaf, 'ui/overlays/layer.slint'), 'utf8');
  const pointer = layer.includes('out property <bool> pointer-interactive:');
  assert(pointer || !requirePointer, 'This Chrovelleaf source does not support the composed Popover overlay');
  if (pointer) {
    applyPointerGate(destination, {
      core: `vendor/i-slint-core-${upstream['i-slint-core'].version}`,
      compiler: `vendor/i-slint-compiler-${upstream['i-slint-compiler'].version}`,
      chrovelleaf: chrovelleafDirectory,
    });
  }
}
