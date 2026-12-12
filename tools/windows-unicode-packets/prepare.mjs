// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';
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
mkdirSync(destination);
const fd = openSync(archive, 'r');
try {
  execFileSync('tar', ['-xzf', '-'], {cwd: destination, stdio: [fd, 'inherit', 'inherit']});
} finally {
  closeSync(fd);
}
const source = join(destination, stem);
const patchSha256 = applyWindowsUnicodePackets(source);
console.log(JSON.stringify({source, revision, archiveSha256: checksum, patchSha256}));
