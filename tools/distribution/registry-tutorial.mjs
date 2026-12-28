// SPDX-License-Identifier: Apache-2.0
// Serve one accepted crate on loopback using Cargo's sparse registry protocol.
// Cargo resolves third-party dependencies from the normal crates.io index.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync, mkdirSync, realpathSync} from 'node:fs';
import {createServer} from 'node:http';
import {join, resolve, basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {unpackConsumerArchive} from './consumer.mjs';
import {readPackageIdentity} from './package-identity.mjs';

const [path, dest, ...extra] = process.argv.slice(2);
assert(path && dest && !extra.length, 'Usage: node tools/distribution/registry-tutorial.mjs ARCHIVE NEW_DIRECTORY');
const root = fileURLToPath(new URL('../../', import.meta.url));
const archive = realpathSync(path);
const {version, directory} = readPackageIdentity(root);
const scratch = resolve(dest);
mkdirSync(scratch);
const {archiveRoot, report} = unpackConsumerArchive(root, archive, scratch);
assert.equal(archiveRoot, directory);
const source = join(scratch, directory);
const read = path => readFileSync(path, 'utf8').replaceAll('\r\n','\n');
const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--offline','--no-deps','--locked','--format-version','1'],
  {cwd:source, encoding:'utf8'})).packages[0];
const crate = readFileSync(archive);
const cksum = createHash('sha256').update(crate).digest('hex');
assert.equal(cksum, report.sha256);
assert.equal(metadata.version, version);
const deps = metadata.dependencies.map(dep => {
  assert(!dep.path && !dep.registry && dep.source === 'registry+https://github.com/rust-lang/crates.io-index');
  return {name:dep.rename ?? dep.name, ...(dep.rename ? {package:dep.name} : {}),
    req:dep.req, features:dep.features, optional:dep.optional, default_features:dep.uses_default_features,
    target:dep.target, kind:dep.kind ?? 'normal', registry:'https://github.com/rust-lang/crates.io-index'};
});
const entry = {name:metadata.name,vers:version,deps,cksum,features:{},features2:metadata.features,
  v:2,yanked:false,rust_version:metadata.rust_version};
const lesson = read(join(source, 'docs/build.md')).split(/^## Build the first window$/m)[1].split(/^## /m)[0];
const code = language => Array.from(lesson.matchAll(new RegExp('^```'+language+'\\n([\\s\\S]*?)^```$', 'gm')), m => m[1]);
const [build, main] = code('rust');
const [ui] = code('slint');
const pin = read(join(source,'README.md')).match(/^chrovelleaf = .*$/m)?.[0];
assert.equal(pin, `chrovelleaf = { version = "=${version}", default-features = false }`);
const app = join(scratch,'spectrum-example');
const tc = '+' + metadata.rust_version + '.0';
execFileSync('cargo', [tc,'new','--vcs','none','--bin','spectrum-example'],{cwd:scratch});
mkdirSync(join(app,'ui'));
writeFileSync(join(app,'ui/main.slint'),ui);
writeFileSync(join(app,'src/main.rs'),main);
writeFileSync(join(app,'build.rs'),build);
const manifest = join(app,'Cargo.toml');
const toml = read(manifest).split('[dependencies]')[0] + code('toml')[0].replace(/^chrovelleaf = .*$/m,pin);
assert(toml.includes(pin) && !toml.includes('path = '));
writeFileSync(manifest,toml);
let base;
let fetched = 0;
const server = createServer((req,res)=>{
  if (req.method === 'GET' && req.url === '/config.json') {
    return res.end(JSON.stringify({dl:base+'/{crate}-{version}.crate'}));
  }
  if (req.method === 'GET' && req.url === '/ch/ro/chrovelleaf') return res.end(JSON.stringify(entry)+'\n');
  if (req.method === 'GET' && req.url === '/'+basename(archive)) { fetched++; return res.end(crate); }
  res.writeHead(404).end();
});
await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
try {
  base = 'http://127.0.0.1:'+server.address().port;
  // Keep the tutorial intact. Only this process substitutes the registry.
  const index = 'sparse+'+base+'/';
  const opts = [tc,'build','--config',`registries.candidate.index="${index}"`,
    '--config',`patch.crates-io.chrovelleaf.registry="candidate"`,
    '--config',`patch.crates-io.chrovelleaf.version="=${version}"`];
  await new Promise((ok,fail)=>{
    const proc = spawn('cargo',opts,{cwd:app,stdio:['ignore','inherit','inherit']});
    proc.on('error',fail).on('exit', c=>c===0?ok():fail(Error('Cargo exit '+c)));
  });
  const lock = read(join(app,'Cargo.lock'));
  const record = lock.split('[[package]]').find(s=>s.includes('name = "chrovelleaf"'));
  assert(fetched>0 && record.includes(index) && record.includes(cksum));
  const fieldOffset = lock.match(/name = "field-offset"\nversion = "([^"]+)"/)?.[1];
  console.log(JSON.stringify({version,cksum,toolchain:tc.slice(1),registry:'loopback',fetched,fieldOffset}));
} finally {
  server.close();
}
