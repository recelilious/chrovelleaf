// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, posix, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {parseNamedExports, readPublicExports} from './delivery-status.mjs';
import {relocateManifest} from './distribution/manifest.mjs';
import {isMain} from './is-main.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const beta2 = '8d7736d01afac08d92515330426a41ffcf0f0eb7';
const hostExample = 'examples/windows-host';
const named = '[a-zA-Z_][\\w-]*';
const declaration = new RegExp(`\\b(component|global|struct|enum)\\s+(${named})(?:\\s+inherits\\s+(${named}))?\\s*$`);
const sourceToken = /"(?:\\[\s\S]|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g;
const property = /\b(in-out|in|out)\s+property\s*<([^>]+)>\s+([\w-]+)\s*(?=[:;]|<=>)/g;
const callback = /\b(pure\s+)?callback\s+([\w-]+)\s*(\([^()]*\))?\s*(->\s*[^;{}]+)?\s*;/g;
const publicFunction = /\bpublic\s+(pure\s+)?function\s+([\w-]+)\s*(\([^()]*\))\s*(->\s*[^;{}]+)?\s*\{/g;
const compact = value => value.replace(/\s+/g, '');

// Separate outer declarations from nested bodies so a child item's public
// members cannot become part of its enclosing component's signature.
function splitBlocks(text) {
  const blocks = [];
  let depth = 0, start = 0, end = 0;
  for (const {0: brace, index} of text.matchAll(/[{}]/g)) {
    if (brace === '{') {
      if (depth++ === 0) start = index;
    } else if (--depth === 0) {
      blocks.push({before: text.slice(end, start), body: text.slice(start + 1, index)});
      end = index + 1;
    }
    assert(depth >= 0, 'Unexpected closing brace in Slint source');
  }
  assert.equal(depth, 0, 'Unclosed block in Slint source');
  return {blocks, tail: text.slice(end)};
}

function fields(body, kind) {
  const members = new Map();
  if (kind === 'struct') {
    for (const part of body.split(',').map(value => value.trim()).filter(Boolean)) {
      const field = /^([\w-]+)\s*:\s*(\S[\s\S]*)$/.exec(part);
      assert(field, 'Unrecognized Slint struct field: ' + part);
      members.set(field[1], 'field ' + compact(field[2]));
    }
    return members;
  }
  const {blocks, tail} = splitBlocks(body);
  const outer = blocks.map(block => block.before + '{}').join('') + tail;
  for (const [, direction, type, name] of outer.matchAll(property)) {
    members.set(name, `${direction} property <${compact(type)}>`);
  }
  for (const [pattern, kind] of [[callback, 'callback'], [publicFunction, 'function']]) {
    for (const [, pure, name, args = '()', result = ''] of outer.matchAll(pattern)) {
      members.set(name, `${pure ? 'pure ' : ''}${kind} ${compact(args + result)}`);
    }
  }
  return members;
}

function declarations(directory) {
  const files = new Map();
  function find(file, name, seen = new Set()) {
    const key = `${file}:${name}`;
    assert(!seen.has(key), 'Cyclic Slint declaration ' + key);
    seen.add(key);
    if (!files.has(file)) {
      const source = readFileSync(join(directory, file), 'utf8');
      const code = source.replace(sourceToken, token => token.startsWith('"') ? token : ' ');
      const imports = new Map();
      for (const [, names, path] of code.matchAll(/(?:import|export)\s*\{([^{}]+)\}\s*from\s*"([^"]+)"/g)) {
        for (const entry of parseNamedExports(names)) {
          imports.set(entry.name, {...entry, file: posix.join(posix.dirname(file), path)});
        }
      }
      const definitions = new Map();
      const {blocks} = splitBlocks(source.replace(sourceToken, ' '));
      for (const {before, body} of blocks) {
        const match = declaration.exec(before);
        if (match) definitions.set(match[2], {kind: match[1], parent: match[3], body});
      }
      files.set(file, {definitions, imports});
    }
    const {definitions, imports} = files.get(file);
    const local = definitions.get(name);
    if (!local) {
      const entry = imports.get(name);
      if (entry && !entry.file.includes('@')) return find(entry.file, entry.sourceName, seen);
      return null;
    }
    const {kind, parent, body} = local;
    if (kind === 'enum') return {kind, variants: body.split(',').map(compact).filter(Boolean)};
    const inherited = parent && find(file, parent, seen);
    return {kind, members: new Map([...(inherited?.members ?? []), ...fields(body, kind)])};
  }
  return find;
}

export function compareSlint(baseline, candidate) {
  const before = readPublicExports(baseline);
  const after = readPublicExports(candidate);
  const original = declarations(baseline);
  const current = declarations(candidate);
  assert(before.size > 0, 'Empty Slint baseline');
  let signatures = 0;
  for (const [name, oldEntry] of before) {
    const newEntry = after.get(name);
    assert(newEntry, 'Removed Slint export: ' + name);
    const oldType = original(oldEntry.file, oldEntry.sourceName);
    const newType = current(newEntry.file, newEntry.sourceName);
    assert(oldType && newType, 'Unresolved declaration for ' + name);
    assert.equal(newType.kind, oldType.kind, 'Changed declaration kind for ' + name);
    if (oldType.kind === 'enum') {
      assert.deepEqual(newType.variants, oldType.variants, 'Changed enum variants for ' + name);
      signatures += oldType.variants.length;
      continue;
    }
    for (const [key, signature] of oldType.members) {
      assert.equal(newType.members.get(key), signature, 'Changed or removed ' + name + '.' + key);
      signatures++;
    }
    if (oldType.kind === 'struct') {
      assert.equal(newType.members.size, oldType.members.size, 'Changed struct fields for ' + name);
    }
  }
  return {exports: before.size, signatures};
}

function readFeatures(directory) {
  const manifest = realpathSync(join(directory, 'Cargo.toml'));
  const output = execFileSync('cargo', ['metadata', '--no-deps', '--offline', '--format-version', '1', '--manifest-path', manifest],
    {encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']});
  const pkg = JSON.parse(output).packages.find(pkg => realpathSync(pkg.manifest_path) === manifest);
  assert.equal(pkg?.name, 'chrovelleaf', 'Expected the Chrovelleaf manifest');
  return pkg.features;
}

export function compareFeatures(before, after) {
  const names = Object.keys(before);
  assert(names.length > 0, 'Empty Cargo feature baseline');
  for (const name of names) assert(Object.hasOwn(after, name), 'Removed Cargo feature: ' + name);
  assert.deepEqual([...(after.default ?? [])].sort(), [...(before.default ?? [])].sort(),
    'Changed Cargo default features');
  return names.length;
}

function checkWindowsHost(baseline, candidate) {
  const fixture = join(baseline, hostExample);
  const manifest = join(fixture, 'Cargo.toml');
  const relocated = relocateManifest(readFileSync(manifest, 'utf8'), new Set(['chrovelleaf']),
    path => resolve(fixture, path) === baseline, candidate.replaceAll('\\', '/'));
  writeFileSync(manifest, relocated);
  copyFileSync(join(root, 'tools/release-api-host-smoke.rs'), join(fixture, 'src/low_level.rs'));
  const mainFile = join(fixture, 'src/main.rs');
  writeFileSync(mainFile, readFileSync(mainFile, 'utf8') + '\nmod low_level;\n');
  execFileSync('cargo', ['check', '--offline', '--manifest-path', manifest], {cwd: fixture, stdio: 'inherit'});
}

function main(args) {
  const {positionals, values} = parseArgs({args, allowPositionals: true,
    options: {baseline: {type: 'string', default: beta2}, 'windows-host': {type: 'boolean'}}});
  assert(positionals.length <= 1, 'Usage: node tools/check-release-api.mjs [CANDIDATE_DIRECTORY] [--baseline REVISION] [--windows-host]');
  assert(!values['windows-host'] || process.platform === 'win32', '--windows-host requires Windows');
  const candidate = realpathSync(positionals[0] ?? root);
  const revision = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', values.baseline + '^{commit}'],
    {cwd: root, encoding: 'utf8'}).trim();
  const baseline = realpathSync(mkdtempSync(join(tmpdir(), 'chrovelleaf-api-')));
  try {
    const files = ['ui', 'Cargo.toml', 'Cargo.lock', 'src/lib.rs'];
    if (values['windows-host']) files.push(hostExample);
    const archive = execFileSync('git', ['archive', revision, ...files], {cwd: root, maxBuffer: 32 * 1024 * 1024});
    execFileSync('tar', ['-xf', '-', '-C', baseline], {input: archive});
    const {exports, signatures} = compareSlint(baseline, candidate);
    const features = compareFeatures(readFeatures(baseline), readFeatures(candidate));
    console.log(`Retained ${exports} Slint exports, ${signatures} Slint signatures and ${features} Cargo feature entries from ${revision}.`);
    if (values['windows-host']) {
      checkWindowsHost(baseline, candidate);
      console.log('The baseline Windows host example and low-level Rust host smoke compiled against the candidate.');
    }
  } finally {
    rmSync(baseline, {recursive: true, force: true});
  }
}

if (isMain(import.meta)) main(process.argv.slice(2));
