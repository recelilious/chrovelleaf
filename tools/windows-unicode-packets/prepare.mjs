// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {closeSync, existsSync, lstatSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {applyWindowsUnicodePackets, verifyRegistryArchive, windowsPacketWinit} from '../native-semantics/sources.mjs';

const {version, stem, commit: revision, sha256: checksum} = windowsPacketWinit;
const [lockfile, output, ...extra] = process.argv.slice(2);
assert(lockfile && output && !extra.length, 'Usage: node prepare.mjs <stock Cargo.lock> <new directory>');

const lock = readFileSync(lockfile, 'utf8').replaceAll('\r\n', '\n').split('[[package]]\n');
assert(lock.some(entry => entry.startsWith(`name = "winit"\nversion = "${version}"\n`)
  && entry.includes('source = "registry+https://github.com/rust-lang/crates.io-index"')
  && entry.includes(`checksum = "${checksum}"`)), `The workspace lock must pin the upstream ${stem} archive`);
const cache = join(process.env.CARGO_HOME || join(homedir(), '.cargo'), 'registry', 'cache');
const archive = readdirSync(cache, {withFileTypes: true}).filter(entry => entry.isDirectory())
  .map(entry => join(cache, entry.name, `${stem}.crate`)).find(existsSync);
assert(archive, `Fetch the workspace's locked ${stem} package first`);
verifyRegistryArchive({...windowsPacketWinit, archive});

const destination = resolve(output);
const outputAvailable = () => !lstatSync(destination, {throwIfNoEntry: false});
assert(outputAvailable(), 'Use a new destination for the prepared winit source');
const staging = mkdtempSync(join(dirname(destination), '.winit-packets-'));
try {
  const fd = openSync(archive, 'r');
  try {
    execFileSync('tar', ['-xzf', '-'], {cwd: staging, stdio: [fd, 'inherit', 'inherit']});
  } finally {
    closeSync(fd);
  }
  const patchSha256 = applyWindowsUnicodePackets(join(staging, stem));
  // A concurrent publisher leaves a nonempty directory that rename cannot replace.
  assert(outputAvailable(), 'Use a new destination for the prepared winit source');
  renameSync(staging, destination);
  console.log(JSON.stringify({source: join(destination, stem), revision, archiveSha256: checksum, patchSha256}));
} finally {
  rmSync(staging, {recursive: true, force: true});
}
